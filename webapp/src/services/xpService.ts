import "server-only";
import { backendSupabaseConfigured, getSupabaseAdmin } from "../config/supabaseAdmin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type XpKind = "mock" | "qotd" | "revision" | "paper" | "tutor" | "streak" | "time";

/** XP for a finished mock test: 10 for finishing, up to 20 more for the score. */
export const mockXp = (percentage: number) => 10 + Math.round(Math.max(0, Math.min(100, percentage)) / 5);

/**
 * Records one XP-earning action. Returns the XP actually added: 0 if this exact item already earned XP, or if the table
 * is not set up. Best effort: it must never stop the student's own action, so errors are swallowed.
 */
export async function awardXp(
  userId: string,
  kind: XpKind,
  itemKey: string,
  xp: number,
  extra: { seconds?: number; detail?: Record<string, unknown> } = {}
): Promise<number> {
  try {
    if (!backendSupabaseConfigured || !UUID.test(userId)) return 0;
    const key = itemKey.trim().slice(0, 200);
    if (!key) return 0;
    const { data } = await getSupabaseAdmin()
      .from("xp_log")
      .upsert(
        { student_id: userId, kind, item_key: key, xp, seconds: Math.max(0, Math.floor(extra.seconds ?? 0)), detail: extra.detail ?? {} },
        { onConflict: "student_id,kind,item_key", ignoreDuplicates: true }
      )
      .select("id");
    return data && data.length > 0 ? xp : 0;
  } catch {
    return 0; // xp_log may not exist yet on an older database
  }
}
