import { NextResponse } from "next/server";
import { getSupabaseAdmin, HttpError } from "@/config/supabaseAdmin";
import { requireAdminAccess } from "@/functions/adminUsers";
import { toBackendRequest } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/admin/activity-log?days=30&studentId=: time per area and the XP events, per student. Admins and teachers only. */
export const GET = guard("read", async (req: Request) => {
  try {
    await requireAdminAccess(await toBackendRequest(req));
    const url = new URL(req.url);
    const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 120);
    const studentId = url.searchParams.get("studentId") ?? "";
    if (studentId && !UUID.test(studentId)) throw new HttpError(400, "Unknown student.");
    const since = new Date(Date.now() - days * 86_400_000);
    const sinceDay = since.toISOString().slice(0, 10);
    const db = getSupabaseAdmin();

    let timeQ = db.from("study_time_by_area").select("student_id, area, seconds").gte("activity_date", sinceDay).limit(20000);
    let xpQ = db.from("xp_log").select("id, student_id, kind, item_key, xp, seconds, detail, created_at").neq("kind", "qotd_try").gte("created_at", since.toISOString()).order("created_at", { ascending: false }).limit(1500);
    if (studentId) {
      timeQ = timeQ.eq("student_id", studentId);
      xpQ = xpQ.eq("student_id", studentId);
    }
    const [time, xp] = await Promise.all([timeQ, xpQ]);
    if (time.error && xp.error) throw new HttpError(503, "The activity tables are not set up yet. Apply the xp_log and study_time_by_area migrations.");

    const minutes = new Map<string, Record<string, number>>();
    for (const r of time.data ?? []) {
      const m = minutes.get(r.student_id) ?? {};
      m[r.area] = (m[r.area] ?? 0) + r.seconds;
      minutes.set(r.student_id, m);
    }
    const xpTotal = new Map<string, number>();
    for (const e of xp.data ?? []) xpTotal.set(e.student_id, (xpTotal.get(e.student_id) ?? 0) + e.xp);

    const ids = [...new Set([...minutes.keys(), ...xpTotal.keys()])];
    const names = new Map<string, { name: string; email: string; classLevel: number; section: string }>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await db.from("profiles").select("id, full_name, email, class_level, section").in("id", ids.slice(i, i + 200));
      for (const p of data ?? []) names.set(p.id, { name: p.full_name ?? "Student", email: p.email ?? "", classLevel: p.class_level ?? 10, section: p.section ?? "A" });
    }
    const who = (id: string) => names.get(id) ?? { name: "Unknown", email: "", classLevel: 10, section: "" };

    const students = ids
      .map((id) => ({ id, ...who(id), seconds: minutes.get(id) ?? {}, totalXp: xpTotal.get(id) ?? 0 }))
      .sort((a, b) => b.totalXp - a.totalXp);
    const events = (xp.data ?? []).map((e) => ({ ...e, name: who(e.student_id).name }));

    return NextResponse.json({ days, students, events }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error("Activity log read failed:", error);
    return NextResponse.json(
      { error: error instanceof HttpError ? error.message : "Could not load the activity log." },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
});
