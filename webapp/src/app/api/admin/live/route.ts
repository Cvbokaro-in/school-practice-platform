import { NextResponse } from "next/server";
import { getSupabaseAdmin, HttpError } from "@/config/supabaseAdmin";
import { requireAdminAccess } from "@/functions/adminUsers";
import { istToday } from "@/functions/studyTime";
import { toBackendRequest } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ONLINE_MS = 2 * 60_000;
const NO_STORE = { "Cache-Control": "no-store" };
const fail = (error: unknown, what: string) => {
  const status = error instanceof HttpError ? error.status : 500;
  if (status >= 500) console.error(what, error);
  return NextResponse.json({ error: error instanceof HttpError ? error.message : what }, { status, headers: NO_STORE });
};

/** GET /api/admin/live: who is online, today's visits (login/exit, time per area, XP) and the open flags. */
export const GET = guard("read", async (req: Request) => {
  try {
    await requireAdminAccess(await toBackendRequest(req));
    const db = getSupabaseAdmin();
    const day = istToday();
    const dayStart = new Date(`${day}T00:00:00+05:30`).toISOString();

    const [sessions, flags, time, xp] = await Promise.all([
      db.from("student_sessions").select("id, student_id, started_at, last_seen_at").gte("last_seen_at", dayStart).order("started_at", { ascending: false }).limit(500),
      db.from("admin_flags").select("id, student_id, kind, detail, created_at").eq("resolved", false).order("created_at", { ascending: false }).limit(200),
      db.from("study_time_by_area").select("student_id, area, seconds").eq("activity_date", day).limit(20000),
      db.from("xp_log").select("student_id, xp").gte("created_at", dayStart).limit(20000),
    ]);
    if (sessions.error || flags.error) throw new HttpError(503, "The live monitor tables are not set up yet. Apply the live_monitor migration.");

    const seconds = new Map<string, Record<string, number>>();
    for (const r of time.data ?? []) seconds.set(r.student_id, { ...seconds.get(r.student_id), [r.area]: r.seconds });
    const xpToday = new Map<string, number>();
    for (const r of xp.data ?? []) xpToday.set(r.student_id, (xpToday.get(r.student_id) ?? 0) + r.xp);

    const ids = [...new Set([...(sessions.data ?? []).map((s) => s.student_id), ...(flags.data ?? []).map((f) => f.student_id)])];
    const names = new Map<string, { name: string; cls: string }>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await db.from("profiles").select("id, full_name, class_level, section").in("id", ids.slice(i, i + 200));
      for (const p of data ?? []) names.set(p.id, { name: p.full_name ?? "Student", cls: `${p.class_level ?? ""}-${p.section ?? ""}` });
    }
    const who = (id: string) => names.get(id) ?? { name: "Unknown", cls: "" };
    const now = Date.now();
    const rows = (sessions.data ?? []).map((s) => ({
      id: s.id, studentId: s.student_id, ...who(s.student_id), loginAt: s.started_at, exitAt: s.last_seen_at,
      online: now - Date.parse(s.last_seen_at) < ONLINE_MS, seconds: seconds.get(s.student_id) ?? {}, xp: xpToday.get(s.student_id) ?? 0,
    }));
    const online = new Set(rows.filter((r) => r.online).map((r) => r.studentId)).size;
    const activeToday = new Set(rows.map((r) => r.studentId)).size;
    const flagRows = (flags.data ?? []).map((f) => ({ ...f, ...who(f.student_id) }));
    return NextResponse.json({ online, activeToday, rows, flags: flagRows }, { headers: NO_STORE });
  } catch (error) {
    return fail(error, "Could not load the live monitor.");
  }
});

/** POST /api/admin/live  { flagId }: mark a flag as reviewed. */
export const POST = guard("autosave", async (req: Request) => {
  try {
    const backend = await toBackendRequest(req);
    await requireAdminAccess(backend);
    const flagId = Number((backend.body as { flagId?: unknown } | undefined)?.flagId);
    if (!Number.isInteger(flagId) || flagId <= 0) throw new HttpError(400, "Choose a flag.");
    const { error } = await getSupabaseAdmin().from("admin_flags").update({ resolved: true }).eq("id", flagId);
    if (error) throw new HttpError(500, "Could not update the flag.");
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    return fail(error, "Could not update the flag.");
  }
});
