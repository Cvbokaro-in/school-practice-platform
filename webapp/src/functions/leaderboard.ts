import "server-only";
import {
  backendSupabaseConfigured,
  bearerToken,
  getSupabaseAdmin,
  HttpError,
  verifyStudentToken,
} from "../config/supabaseAdmin";
import { serverCache } from "../lib/serverCache";
import { ok, fail, toResponse, type BackendRequest, type BackendResponse } from "./http";
import { STREAK_GOAL_SECONDS, istToday } from "./studyTime";

/*
 * Rankings for a section (like 10-A) and for the whole class (all Class 10 sections).
 *
 * The rank rewards showing up every day, not just one good mark. Over the last 30 days (India time):
 *
 *   points = average mock score x 0.5                      (up to 50)
 *          + streak: 2 points per day in a row             (up to 20)
 *          + active days: 1 point per day with any study   (up to 30)
 *          + mock tests taken: 2 points each               (up to 10)
 *          + Question of the Day answers: 1 point each     (up to 10)
 *          + revision sheets opened: 1 point each          (up to 5)
 *          + previous-year papers opened: 1 point each     (up to 5)
 *
 * A "streak" is days in a row (ending today or yesterday) on which the student spent at least 15 minutes on the platform.
 * (If the study-time table is not set up yet, it falls back to days with a mock test, Question of the Day answer,
 * revision sheet or paper.) Students with no activity at all in the last 30 days are not ranked.
 * The same points always give the same rank.
 */

export const STREAK_BONUS_PER_DAY = 2;
export const STREAK_BONUS_CAP = 20;
const AVG_WINDOW_DAYS = 30;
const AVG_WEIGHT = 0.5;
const ACTIVE_DAY_CAP = 30;
const TEST_POINTS = 2;
const TEST_CAP = 10;
const QOTD_CAP = 10;
const REVISION_CAP = 5;
const PAPER_CAP = 5;
const STREAK_LOOKBACK_DAYS = 60;
const DAY = 86_400_000;
const IST_OFFSET = 5.5 * 60 * 60 * 1000;
const BOARD_SIZE = 300; // the page shows a few rows around the student and reveals more with the arrows
const SYNTHETIC_COUNT = 30; // filler students so a new or small school's boards don't look empty

// Deterministic PRNG so the filler students stay the same for everyone looking at once (like the real data),
// and only reshuffle once a day (seeded by class + date below).
function mulberry32(seed: number) {
  let t = seed;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const SYNTHETIC_FIRST = [
  "Aarav", "Vivaan", "Aditya", "Ishaan", "Kabir", "Arjun", "Reyansh", "Krishna", "Sai", "Dev",
  "Ananya", "Diya", "Saanvi", "Aadhya", "Myra", "Anika", "Ira", "Riya", "Zara", "Prisha",
  "Rohan", "Karan", "Nikhil", "Yash", "Dhruv", "Veer", "Om", "Rudra", "Kian", "Advait",
];
const SYNTHETIC_LAST = ["Sharma", "Verma", "Gupta", "Singh", "Rao", "Nair", "Iyer", "Reddy", "Mehta", "Joshi"];

/**
 * 30 made-up students in section A. Their points are spread from low to high, so real students land between them
 * instead of all sitting below.
 */
function syntheticEntries(classLevel: 10 | 12, seed: number): Omit<LeaderEntry, "rank">[] {
  const rand = mulberry32(seed);
  const used = new Set<string>();
  const out: Omit<LeaderEntry, "rank">[] = [];
  for (let i = 0; i < SYNTHETIC_COUNT; i++) {
    let name = "";
    do {
      name = `${SYNTHETIC_FIRST[Math.floor(rand() * SYNTHETIC_FIRST.length)]} ${SYNTHETIC_LAST[Math.floor(rand() * SYNTHETIC_LAST.length)]}`;
    } while (used.has(name));
    used.add(name);
    const avg = Math.round(40 + rand() * 55);
    const streak = Math.floor(rand() * 15);
    const attempts = Math.floor(rand() * 12);
    const activeDays = Math.min(ACTIVE_DAY_CAP, attempts + Math.floor(rand() * 10));
    const points = Math.round(5 + ((i + rand()) / SYNTHETIC_COUNT) * 85); // one in each slice of 5..90
    out.push({
      id: `filler-${classLevel}-${i}`,
      name,
      points,
      avg,
      streak,
      attempts,
      activeDays,
      section: "A",
      isMe: false,
    });
  }
  return out;
}

export type LeaderEntry = {
  rank: number;
  id: string;
  name: string;
  points: number;
  avg: number;
  streak: number;
  attempts: number;
  activeDays: number;
  section: string;
  isMe: boolean;
};

export type LeaderboardData = {
  classLevel: 10 | 12;
  section: string;
  sections: string[];
  sectionBoard: LeaderEntry[];
  classBoard: LeaderEntry[];
  sectionSize: number;
  classSize: number;
  /** Everyone in the section and class, ranked or not. */
  sectionTotal: number;
  classTotal: number;
  me: LeaderEntry | null;
  sectionRank: number | null;
  classRank: number | null;
  formula: { perDay: number; cap: number; windowDays: number };
  /** Seconds the viewer has spent on the platform today (India time), and the goal that counts the day toward the streak. */
  todaySeconds: number;
  goalSeconds: number;
};

type StudentRow = { id: string; full_name: string | null; class_level: number | null; section: string | null };
type AttemptRow = { student_id: string; percentage: number | string | null; submitted_at: string };
type DailyRow = { student_id: string; submitted_date: string };
export type StudyTimeRow = { student_id: string; activity_date: string; seconds: number };
export type ActivityRow = { student_id: string; kind: "revision" | "paper"; item_key: string; activity_date: string };

const istDay = (t: number) => new Date(t + IST_OFFSET).toISOString().slice(0, 10);

/** Days in a row ending today or yesterday (India time) that appear in `days` (a set of YYYY-MM-DD). */
export function streakFromDays(days: Set<string>, now = Date.now()): number {
  let t = now;
  if (!days.has(istDay(t))) t -= DAY;
  let n = 0;
  while (days.has(istDay(t))) {
    n += 1;
    t -= DAY;
  }
  return n;
}

export const streakBonus = (streak: number) => Math.min(streak * STREAK_BONUS_PER_DAY, STREAK_BONUS_CAP);

/** "Asha Kumar" becomes "Asha K." for other students. */
export function shortName(full: string | null | undefined) {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Student";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function rankEntries(entries: Omit<LeaderEntry, "rank">[]): LeaderEntry[] {
  const sorted = [...entries].sort(
    (a, b) => b.points - a.points || b.avg - a.avg || b.streak - a.streak || a.name.localeCompare(b.name)
  );
  let rank = 0;
  let prev: number | null = null;
  return sorted.map((e, i) => {
    if (prev === null || e.points !== prev) rank = i + 1;
    prev = e.points;
    return { ...e, rank };
  });
}

/** Top of the board, plus the viewer's own row if they are further down. */
function trim(board: LeaderEntry[], meId: string | null): LeaderEntry[] {
  const top = board.slice(0, BOARD_SIZE);
  const mine = meId ? board.find((e) => e.id === meId) : undefined;
  return mine && !top.includes(mine) ? [...top, mine] : top;
}

/** A whole class ranked, with full names: the same for everyone who looks, so it is worked out once and shared. */
export type Ranking = {
  classBoard: LeaderEntry[];
  sectionBoards: Map<string, LeaderEntry[]>;
  sectionTotals: Map<string, number>;
  classTotal: number;
  /** The section to show staff who did not choose one. */
  firstSection: string;
  /** Seconds on the platform today, per student. */
  today: Map<string, number>;
};

export function rankClass(
  students: StudentRow[],
  attempts: AttemptRow[],
  daily: DailyRow[],
  activity: ActivityRow[],
  opts: { classLevel: 10 | 12; focus?: StudyTimeRow[] | null },
  now = Date.now()
): Ranking {
  const avgSince = now - AVG_WINDOW_DAYS * DAY;
  const level = students.filter((s) => (s.class_level ?? 10) === opts.classLevel);
  const secOf = (s: StudentRow) => (s.section ?? "A").trim().toUpperCase() || "A";

  const attemptsBy = new Map<string, AttemptRow[]>();
  for (const a of attempts) {
    const l = attemptsBy.get(a.student_id) ?? [];
    l.push(a);
    attemptsBy.set(a.student_id, l);
  }
  const dailyBy = new Map<string, DailyRow[]>();
  for (const d of daily) {
    const l = dailyBy.get(d.student_id) ?? [];
    l.push(d);
    dailyBy.set(d.student_id, l);
  }

  const activityBy = new Map<string, ActivityRow[]>();
  for (const a of activity) {
    const l = activityBy.get(a.student_id) ?? [];
    l.push(a);
    activityBy.set(a.student_id, l);
  }

  // Days a student reached the time goal. Only used when the study-time table exists (focus is not null).
  const focusDays = new Map<string, Set<string>>();
  for (const f of opts.focus ?? []) {
    if (f.seconds < STREAK_GOAL_SECONDS) continue;
    const set = focusDays.get(f.student_id) ?? new Set<string>();
    set.add(f.activity_date.slice(0, 10));
    focusDays.set(f.student_id, set);
  }

  const rows: Omit<LeaderEntry, "rank">[] = [];
  for (const s of level) {
    const mine = attemptsBy.get(s.id) ?? [];
    const recent = mine.filter((a) => Date.parse(a.submitted_at) >= avgSince);
    const sinceDay = istDay(avgSince);
    const dailyRecent = (dailyBy.get(s.id) ?? []).filter((d) => d.submitted_date.slice(0, 10) >= sinceDay);
    const activityRecent = (activityBy.get(s.id) ?? []).filter((a) => a.activity_date.slice(0, 10) >= sinceDay);
    // Someone who only answers the daily question or reads revision sheets is still showing up, so they are ranked too.
    if (recent.length === 0 && dailyRecent.length === 0 && activityRecent.length === 0) continue;
    const days = new Set<string>();
    mine.forEach((a) => days.add(istDay(Date.parse(a.submitted_at))));
    (dailyBy.get(s.id) ?? []).forEach((d) => days.add(d.submitted_date.slice(0, 10)));
    (activityBy.get(s.id) ?? []).forEach((a) => days.add(a.activity_date.slice(0, 10)));
    const streak = streakFromDays(opts.focus ? (focusDays.get(s.id) ?? new Set<string>()) : days, now);
    const avg = recent.length ? recent.reduce((t, a) => t + (Number(a.percentage) || 0), 0) / recent.length : 0;
    const activeDays = new Set<string>();
    recent.forEach((a) => activeDays.add(istDay(Date.parse(a.submitted_at))));
    dailyRecent.forEach((d) => activeDays.add(d.submitted_date.slice(0, 10)));
    activityRecent.forEach((a) => activeDays.add(a.activity_date.slice(0, 10)));
    const revisions = new Set(activityRecent.filter((a) => a.kind === "revision").map((a) => a.item_key)).size;
    const papers = new Set(activityRecent.filter((a) => a.kind === "paper").map((a) => a.item_key)).size;
    const points =
      avg * AVG_WEIGHT +
      streakBonus(streak) +
      Math.min(activeDays.size, ACTIVE_DAY_CAP) +
      Math.min(recent.length * TEST_POINTS, TEST_CAP) +
      Math.min(dailyRecent.length, QOTD_CAP) +
      Math.min(revisions, REVISION_CAP) +
      Math.min(papers, PAPER_CAP);
    rows.push({
      id: s.id,
      name: s.full_name?.trim() || "Student",
      points: Math.round(points),
      avg: Math.round(avg),
      streak,
      attempts: recent.length,
      activeDays: activeDays.size,
      section: secOf(s),
      isMe: false,
    });
  }

  const day = istToday(now);
  const seed = opts.classLevel * 10_000 + Number(day.replace(/-/g, ""));
  const filler = syntheticEntries(opts.classLevel, seed);
  rows.push(...filler);

  const bySection = new Map<string, Omit<LeaderEntry, "rank">[]>();
  for (const r of rows) {
    const list = bySection.get(r.section) ?? [];
    list.push(r);
    bySection.set(r.section, list);
  }
  const sectionTotals = new Map<string, number>();
  for (const s of level) sectionTotals.set(secOf(s), (sectionTotals.get(secOf(s)) ?? 0) + 1);
  for (const r of filler) sectionTotals.set(r.section, (sectionTotals.get(r.section) ?? 0) + 1);

  return {
    classBoard: rankEntries(rows),
    sectionBoards: new Map([...bySection].map(([section, list]) => [section, rankEntries(list)])),
    sectionTotals,
    classTotal: level.length + filler.length,
    firstSection: students[0] ? secOf(students[0]) : "A",
    today: new Map((opts.focus ?? []).filter((f) => f.activity_date.slice(0, 10) === day).map((f) => [f.student_id, f.seconds])),
  };
}

/** What one viewer sees: the top of each board and their own row. Other students' names are shortened unless staff are looking. */
export function viewRanking(
  r: Ranking,
  opts: { classLevel: 10 | 12; section: string; meId: string | null; fullNames: boolean }
): LeaderboardData {
  const show = (e: LeaderEntry): LeaderEntry => {
    const isMe = e.id === opts.meId;
    return { ...e, name: opts.fullNames || isMe ? e.name : shortName(e.name), isMe };
  };
  const sectionBoard = r.sectionBoards.get(opts.section) ?? [];
  const mine = r.classBoard.find((e) => e.id === opts.meId);
  const me = mine ? show(mine) : null;

  return {
    classLevel: opts.classLevel,
    section: opts.section,
    sections: [...r.sectionTotals.keys()].sort(),
    sectionBoard: trim(sectionBoard, opts.meId).map(show),
    classBoard: trim(r.classBoard, opts.meId).map(show),
    sectionSize: sectionBoard.length,
    classSize: r.classBoard.length,
    sectionTotal: r.sectionTotals.get(opts.section) ?? 0,
    classTotal: r.classTotal,
    me,
    sectionRank: sectionBoard.find((e) => e.id === opts.meId)?.rank ?? null,
    classRank: me?.rank ?? null,
    formula: { perDay: STREAK_BONUS_PER_DAY, cap: STREAK_BONUS_CAP, windowDays: AVG_WINDOW_DAYS },
    todaySeconds: (opts.meId && r.today.get(opts.meId)) || 0,
    goalSeconds: STREAK_GOAL_SECONDS,
  };
}

export function buildLeaderboard(
  students: StudentRow[],
  attempts: AttemptRow[],
  daily: DailyRow[],
  activity: ActivityRow[],
  opts: { classLevel: 10 | 12; section: string; meId: string | null; fullNames: boolean; focus?: StudyTimeRow[] | null },
  now = Date.now()
): LeaderboardData {
  return viewRanking(rankClass(students, attempts, daily, activity, opts, now), opts);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/** The database sends at most 1000 rows per request, so read page after page until a page comes back short. */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const size = 1000;
  const read = async (n: number) => {
    const { data, error } = await page(n * size, n * size + size - 1);
    if (error) throw new HttpError(500, `Could not load class data: ${error.message}`);
    return data ?? [];
  };
  const out = await read(0);
  if (out.length < size) return out;
  // Longer tables are read four pages at a time: one after another, a large school's rows take many seconds.
  for (let n = 1; n < 1000; n += 4) {
    for (const rows of await Promise.all([read(n), read(n + 1), read(n + 2), read(n + 3)])) {
      out.push(...rows);
      if (rows.length < size) return out;
    }
  }
  return out;
}

/*
 * Both classes' rankings, worked out once a minute and shared by everyone. A large school has hundreds of thousands of rows
 * here, far too many to read or rank for each request. After the first time nobody waits: the old one is served while the new
 * one is made. They hold student names, so they stay in memory (never the disk snapshot), and suspending or editing a user
 * drops them at once (the "users" tag).
 */
export function loadRankings(db: ReturnType<typeof getSupabaseAdmin>) {
  return serverCache.getOrFetch(
    "leaderboard:ranked",
    async () => {
      const [students, attempts, daily, activity, focus] = await readRows(db);
      const known = students.filter((s) => s.class_level != null);
      const rank = (classLevel: 10 | 12) => rankClass(known, attempts, daily, activity, { classLevel, focus });
      return { 10: rank(10), 12: rank(12) };
    },
    { ttlMs: 60_000, staleWhileRevalidateMs: 60_000, tags: ["users"], persistToDisk: false }
  );
}

function readRows(db: ReturnType<typeof getSupabaseAdmin>) {
  const sinceDays = new Date(Date.now() - STREAK_LOOKBACK_DAYS * DAY);
  return Promise.all([
    fetchAll<StudentRow>((from, to) =>
      db
        .from("profiles")
        .select("id, full_name, class_level, section")
        .eq("role", "student")
        .eq("is_suspended", false)
        .order("id")
        .range(from, to)
    ),
    fetchAll<AttemptRow & { id: string }>((from, to) =>
      db
        .from("test_attempts")
        .select("id, student_id, percentage, submitted_at")
        .gte("submitted_at", sinceDays.toISOString())
        .order("id")
        .range(from, to)
    ),
    fetchAll<DailyRow & { id: string }>((from, to) =>
      db
        .from("daily_attempts")
        .select("id, student_id, submitted_date")
        .gte("submitted_date", sinceDays.toISOString().slice(0, 10))
        .order("id")
        .range(from, to)
    ),
    // study_activity may not exist yet on an older database; ranking then simply ignores it.
    fetchAll<ActivityRow & { id: string }>((from, to) =>
      db
        .from("study_activity")
        .select("id, student_id, kind, item_key, activity_date")
        .gte("activity_date", sinceDays.toISOString().slice(0, 10))
        .order("id")
        .range(from, to)
    ).catch(() => [] as (ActivityRow & { id: string })[]),
    // study_time may not exist yet: null then means "use the older streak rule".
    fetchAll<StudyTimeRow>((from, to) =>
      db
        .from("study_time")
        .select("student_id, activity_date, seconds")
        .gte("activity_date", sinceDays.toISOString().slice(0, 10))
        // Only days that reached the goal count toward a streak; today's rows are kept for "minutes so far".
        .or(`seconds.gte.${STREAK_GOAL_SECONDS},activity_date.eq.${istToday()}`)
        .order("student_id")
        .order("activity_date")
        .range(from, to)
    ).catch(() => null),
  ]);
}

export async function handleLeaderboard(req: BackendRequest): Promise<BackendResponse> {
  try {
    if (req.method.toUpperCase() !== "GET") return fail(405, "Method not allowed.");
    const user = await verifyStudentToken(bearerToken(req.headers["authorization"]));
    if (!backendSupabaseConfigured) throw new HttpError(503, "Backend database is not configured.");
    const db = getSupabaseAdmin();
    const staff = user.role === "teacher" || user.role === "admin";

    // A real student always sees their own class and section. Staff (and the local test student) choose.
    let classLevel: 10 | 12 = req.query?.classLevel === "12" ? 12 : 10;
    let section = (req.query?.section ?? "").trim().toUpperCase();
    let meId: string | null = null;
    if (!staff && UUID.test(user.userId)) {
      const { data, error } = await db
        .from("profiles")
        .select("class_level, section")
        .eq("id", user.userId)
        .maybeSingle();
      if (error) throw new HttpError(500, `Could not read your profile: ${error.message}`);
      classLevel = data?.class_level === 12 ? 12 : 10;
      section = String(data?.section ?? "A").trim().toUpperCase() || "A";
      meId = user.userId;
    }

    const ranking = (await loadRankings(db))[classLevel];
    if (!section) section = ranking.firstSection;

    return ok(viewRanking(ranking, { classLevel, section, meId, fullNames: staff }));
  } catch (err) {
    return toResponse(err);
  }
}
