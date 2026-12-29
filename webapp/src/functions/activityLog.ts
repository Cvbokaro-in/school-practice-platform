import "server-only";
import { backendSupabaseConfigured, bearerToken, getSupabaseAdmin, HttpError, verifyStudentToken } from "../config/supabaseAdmin";
import { ok, fail, toResponse, type BackendRequest, type BackendResponse } from "./http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/activity/log: the XP log. A student sees their own actions (mock tests with score and time, Question of the Day,
 * revision sheets, papers, tutor questions, daily goals), newest first. Teachers and admins add ?studentId= to read one student's.
 */
export async function handleActivityLog(req: BackendRequest): Promise<BackendResponse> {
  try {
    if (req.method.toUpperCase() !== "GET") return fail(405, "Method not allowed.");
    const user = await verifyStudentToken(bearerToken(req.headers["authorization"]));
    if (!backendSupabaseConfigured) throw new HttpError(503, "Backend database is not configured.");
    const staff = user.role === "teacher" || user.role === "admin";
    const asked = (req.query?.studentId ?? "").trim();
    const studentId = staff && asked ? asked : user.userId;
    if (!UUID.test(studentId)) return fail(400, "Unknown student.");
    const limit = Math.min(Math.max(Number(req.query?.limit) || 100, 1), 500);
    const { data, error } = await getSupabaseAdmin()
      .from("xp_log")
      .select("kind, item_key, xp, seconds, detail, created_at")
      .eq("student_id", studentId)
      .neq("kind", "qotd_try")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new HttpError(503, "The activity log is not set up yet.");
    return ok({ entries: data ?? [], totalXp: (data ?? []).reduce((t, e) => t + (e.xp ?? 0), 0) });
  } catch (err) {
    return toResponse(err);
  }
}
