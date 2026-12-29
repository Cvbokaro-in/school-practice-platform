import "server-only";
import { getSupabaseAdmin, HttpError } from "../config/supabaseAdmin";

/*
 * Each student gets MAX_QOTD_TRIES tries at a question, and only the best one counts as XP. Both live in xp_log:
 * one "qotd_try" row (0 XP) per try, and one "qotd" row per question holding the best XP so far.
 */
export const MAX_QOTD_TRIES = 5;
export const MAX_QOTD_XP = 10;
export const qotdXp = (accuracyPercent: number) => Math.round(Math.max(0, Math.min(100, accuracyPercent)) / 10);

type Db = ReturnType<typeof getSupabaseAdmin>;
const ON = { onConflict: "student_id,kind,item_key", ignoreDuplicates: true };

function check<T extends { error: { message: string } | null }>(res: T): T {
  if (res.error) throw new HttpError(503, "Your attempt could not be saved. Please try again.");
  return res;
}

/** Takes the next free try before the answer is graded, so parallel requests cannot get more than the limit. */
export async function claimQotdTry(studentId: string, qotdId: string, db: Db = getSupabaseAdmin()): Promise<number> {
  for (let n = 1; n <= MAX_QOTD_TRIES; n++) {
    const row = { student_id: studentId, kind: "qotd_try", item_key: `${qotdId}:${n}`, xp: 0 };
    const { data } = check(await db.from("xp_log").upsert(row, ON).select("id"));
    if (data?.length) return n;
  }
  throw new HttpError(429, `You have used all ${MAX_QOTD_TRIES} attempts for this question.`);
}

/** Opening the explanation ends the attempts: every unused try is taken. Refused before the first try. */
export async function closeQotdTries(studentId: string, qotdId: string, db: Db = getSupabaseAdmin()): Promise<number> {
  const rows = Array.from({ length: MAX_QOTD_TRIES }, (_, i) => ({ student_id: studentId, kind: "qotd_try", item_key: `${qotdId}:${i + 1}`, xp: 0 }));
  const first = db.from("xp_log").select("xp").eq("student_id", studentId).eq("kind", "qotd_try").eq("item_key", rows[0].item_key);
  if (!check(await first.maybeSingle()).data) throw new HttpError(403, "Try the question once before opening the explanation.");
  check(await db.from("xp_log").upsert(rows, ON).select("id"));
  const best = db.from("xp_log").select("xp").eq("student_id", studentId).eq("kind", "qotd").eq("item_key", qotdId);
  return check(await best.maybeSingle()).data?.xp ?? 0;
}

/** Keeps the best try. xpGained is what this answer added on top of the earlier best. */
export async function saveQotdBest(
  studentId: string,
  qotdId: string,
  result: { accuracyPercent: number; isCorrect: boolean },
  db: Db = getSupabaseAdmin()
): Promise<{ bestXp: number; xpGained: number }> {
  const xp = qotdXp(result.accuracyPercent);
  const detail = { correct: result.isCorrect, score: result.accuracyPercent };
  const mine = () => db.from("xp_log").select("xp").eq("student_id", studentId).eq("kind", "qotd").eq("item_key", qotdId);
  const before: number = check(await mine().maybeSingle()).data?.xp ?? 0;

  const row = { student_id: studentId, kind: "qotd", item_key: qotdId, xp, detail };
  const { data } = check(await db.from("xp_log").upsert(row, ON).select("id"));
  if (!data?.length) {
    // Only ever raises the score, so a slower, worse answer cannot overwrite a better one.
    check(await db.from("xp_log").update({ xp, detail }).eq("student_id", studentId).eq("kind", "qotd").eq("item_key", qotdId).lt("xp", xp));
  }
  return { bestXp: Math.max(before, xp), xpGained: Math.max(0, xp - before) };
}
