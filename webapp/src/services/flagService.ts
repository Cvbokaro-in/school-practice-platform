import "server-only";
import { backendSupabaseConfigured, getSupabaseAdmin } from "../config/supabaseAdmin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAME_VISIT_MS = 5 * 60_000;

/** Puts something in the admin's Flags list. Best effort: never breaks the student's own action. */
export async function raiseFlag(studentId: string, kind: "ai_off_study" | "ai_unsafe" | "mock_warning", detail: Record<string, unknown>): Promise<void> {
  try {
    if (!backendSupabaseConfigured || !UUID.test(studentId)) return;
    await getSupabaseAdmin().from("admin_flags").insert({ student_id: studentId, kind, detail });
  } catch {
    /* admin_flags may not exist yet */
  }
}

/** Extends the student's current visit, or starts a new one after 5 quiet minutes. Login = started_at, exit = last_seen_at. */
export async function touchSession(studentId: string): Promise<void> {
  try {
    if (!backendSupabaseConfigured || !UUID.test(studentId)) return;
    const db = getSupabaseAdmin();
    const now = new Date().toISOString();
    const { data } = await db.from("student_sessions").select("id, last_seen_at").eq("student_id", studentId).order("last_seen_at", { ascending: false }).limit(1).maybeSingle();
    if (data && Date.now() - Date.parse(data.last_seen_at) < SAME_VISIT_MS) await db.from("student_sessions").update({ last_seen_at: now }).eq("id", data.id);
    else await db.from("student_sessions").insert({ student_id: studentId });
  } catch {
    /* student_sessions may not exist yet */
  }
}
