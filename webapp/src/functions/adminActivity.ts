import "server-only";
import { backendSupabaseConfigured, getSupabaseAdmin, HttpError } from "../config/supabaseAdmin";
import { requireAdminAccess } from "./adminUsers";
import { asObject, fail, ok, requireId, toResponse, type BackendRequest, type BackendResponse } from "./http";

export type Visit = { start: string; seconds: number; screens: { screen: string; seconds: number }[] };
export type RecentVisit = Visit & {
  studentId: string;
  name: string;
  role: string;
  classLevel: number | null;
};
export type AiFlag = {
  id: string;
  name: string;
  classLevel: number;
  reason: "off_study" | "unsafe" | "other_language";
  message: string;
  createdAt: string;
};

type LogRow = { visit_start: string; screen: string; seconds: number };
type RecentLogRow = LogRow & { student_id: string };
type ProfileRow = { id: string; full_name: string | null; role: string; class_level: number | null };

/** Groups rows (already in the order they happened) into visits, newest visit first. */
export function toVisits(rows: LogRow[]): Visit[] {
  const visits = new Map<string, Visit>();
  for (const r of rows) {
    const v = visits.get(r.visit_start) ?? { start: r.visit_start, seconds: 0, screens: [] };
    v.seconds += r.seconds;
    v.screens.push({ screen: r.screen, seconds: r.seconds });
    visits.set(r.visit_start, v);
  }
  return [...visits.values()].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
}

export function toRecentVisits(rows: RecentLogRow[], profiles: ProfileRow[]): RecentVisit[] {
  const people = new Map(profiles.map((profile) => [profile.id, profile]));
  const visits = new Map<string, RecentVisit>();
  for (const row of rows) {
    const key = `${row.student_id}\0${row.visit_start}`;
    const visit = visits.get(key);
    if (visit) {
      visit.seconds += row.seconds;
      visit.screens.push({ screen: row.screen, seconds: row.seconds });
      continue;
    }

    const profile = people.get(row.student_id);
    visits.set(key, {
      studentId: row.student_id,
      name: profile?.full_name || "Student",
      role: profile?.role || "student",
      classLevel: profile?.class_level ?? null,
      start: row.visit_start,
      seconds: row.seconds,
      screens: [{ screen: row.screen, seconds: row.seconds }],
    });
  }
  return [...visits.values()].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
}

const notSetUp = () => new HttpError(503, "Run the database migration activity_and_flags.sql first.");

/**
 * /api/admin/activity (admins only).
 * GET ?studentId= returns that student's recent visits. GET returns the flags not yet reviewed.
 * PATCH { id } marks one flag reviewed.
 */
export async function handleAdminActivity(req: BackendRequest): Promise<BackendResponse> {
  try {
    await requireAdminAccess(req);
    const studentId = req.query?.studentId;

    if (req.method === "PATCH") {
      const id = requireId(asObject(req.body).id);
      if (backendSupabaseConfigured) {
        const { error } = await getSupabaseAdmin().from("ai_flags").update({ reviewed_at: new Date().toISOString() }).eq("id", id);
        if (error) throw notSetUp();
      }
      return ok({ ok: true });
    }
    if (req.method !== "GET") return fail(405, "Method not allowed.");

    if (studentId) {
      if (!backendSupabaseConfigured) return ok({ visits: [] });
      // shortcut: the newest 500 screen rows (a few weeks for a busy student); add paging if older visits are needed.
      const { data, error } = await getSupabaseAdmin()
        .from("activity_log")
        .select("visit_start, screen, seconds")
        .eq("student_id", requireId(studentId, "studentId"))
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw notSetUp();
      return ok({ visits: toVisits((data ?? []).reverse()) });
    }

    if (req.query?.recent === "1") {
      if (!backendSupabaseConfigured) return ok({ visits: [] });
      const db = getSupabaseAdmin();
      const { data, error } = await db
        .from("activity_log")
        .select("student_id, visit_start, screen, seconds")
        .order("visit_start", { ascending: false })
        .limit(500);
      if (error) throw notSetUp();

      const rows = data ?? [];
      const ids = [...new Set(rows.map((row) => row.student_id))];
      if (ids.length === 0) return ok({ visits: [] });
      const { data: profiles, error: profileError } = await db
        .from("profiles")
        .select("id, full_name, role, class_level")
        .in("id", ids);
      if (profileError) throw new HttpError(500, "Could not load activity profiles.");
      return ok({ visits: toRecentVisits(rows, profiles ?? []) });
    }

    if (!backendSupabaseConfigured) return ok({ flags: [], total: 0 });
    const db = getSupabaseAdmin();
    const { data, error, count } = await db
      .from("ai_flags")
      .select("id, student_id, class_level, reason, message, created_at", { count: "exact" })
      .is("reviewed_at", null)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw notSetUp();
    const ids = [...new Set((data ?? []).map((r) => r.student_id as string))];
    const { data: people } = ids.length ? await db.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
    const names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string | null]));
    const flags: AiFlag[] = (data ?? []).map((r) => ({
      id: r.id,
      name: names.get(r.student_id) || "Student",
      classLevel: r.class_level,
      reason: r.reason,
      message: r.message,
      createdAt: r.created_at,
    }));
    return ok({ flags, total: count ?? flags.length });
  } catch (err) {
    return toResponse(err);
  }
}
