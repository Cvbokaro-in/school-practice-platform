import "server-only";
import { backendSupabaseConfigured, getSupabaseAdmin } from "../config/supabaseAdmin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ActivityKind = "revision" | "paper";

/**
 * Notes that a student opened a revision sheet or a paper today (once per item per day).
 * Best effort: a failure here must never stop the student from opening their file, so errors are swallowed.
 */
export async function recordStudyActivity(userId: string, kind: ActivityKind, itemKey: string): Promise<void> {
  try {
    if (!backendSupabaseConfigured || !UUID.test(userId)) return;
    const key = itemKey.trim().slice(0, 200);
    if (!key) return;
    await getSupabaseAdmin()
      .from("study_activity")
      .upsert(
        { student_id: userId, kind, item_key: key },
        { onConflict: "student_id,kind,item_key,activity_date", ignoreDuplicates: true }
      );
  } catch {
    /* the table may not exist yet on an older database; ranking just ignores it */
  }
}

const VISIT_GAP_MS = 30 * 60 * 1000;

/** The visit this stretch of time belongs to: the last one, or a new one after 30 minutes away. */
export function visitStartFor(last: { visit_start: string; updated_at: string } | null, seconds: number, now = Date.now()): string {
  const started = now - seconds * 1000;
  return last && started - Date.parse(last.updated_at) < VISIT_GAP_MS ? last.visit_start : new Date(started).toISOString();
}

/** Adds time to the screen a person is on, for the admin's activity view (student_id is any profile). Best effort, like the above. */
export async function recordScreenTime(userId: string, screen: unknown, seconds: number): Promise<void> {
  try {
    const name = typeof screen === "string" ? screen.trim().slice(0, 200) : "";
    if (!name || seconds <= 0) return;
    const table = () => getSupabaseAdmin().from("activity_log");
    const { data: last } = await table()
      .select("visit_start, updated_at, screen, seconds")
      .eq("student_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    // Never more than the time that really passed since their last report (with a little slack).
    if (last) seconds = Math.min(seconds, Math.floor((Date.now() - Date.parse(last.updated_at)) / 1000) + 5);
    const visit_start = visitStartFor(last, seconds);
    // Usually the last report was for this same screen of this visit, so the row is already in hand.
    const row =
      last && last.visit_start === visit_start && last.screen === name
        ? last
        : (await table().select("seconds").eq("student_id", userId).eq("visit_start", visit_start).eq("screen", name).maybeSingle()).data;
    await table().upsert(
      { student_id: userId, visit_start, screen: name, seconds: (row?.seconds ?? 0) + seconds, updated_at: new Date().toISOString() },
      { onConflict: "student_id,visit_start,screen" }
    );
  } catch {
    /* the table may not exist yet on an older database */
  }
}

/** Keeps a flagged tutor question for the admin, apart from the chat so that clearing the chat does not remove it. */
export async function recordFlag(userId: string, classLevel: 10 | 12, reason: string, message: string): Promise<void> {
  try {
    if (!backendSupabaseConfigured || !UUID.test(userId)) return;
    const { error } = await getSupabaseAdmin().from("ai_flags").insert({ student_id: userId, class_level: classLevel, reason, message });
    if (error) console.warn("Could not save the AI flag:", error.message);
  } catch (err) {
    console.warn("Could not save the AI flag:", err);
  }
}
