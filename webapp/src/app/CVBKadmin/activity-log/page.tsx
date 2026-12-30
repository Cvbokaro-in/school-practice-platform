"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getAccessToken } from "@/lib/apiAuth";
import SkeletonList from "@/components/SkeletonList";

type Student = { id: string; name: string; email: string; classLevel: number; section: string; seconds: Record<string, number>; totalXp: number };
type Evt = { id: number; student_id: string; name: string; kind: string; item_key: string; xp: number; seconds: number; detail: Record<string, unknown>; created_at: string };

const AREAS: [string, string][] = [
  ["mock_test", "Mock tests"],
  ["revision", "Revision"],
  ["books", "Digital books"],
  ["pyqs", "Papers"],
  ["doubts", "Doubts"],
  ["ai_chat", "AI chat"],
  ["dashboard", "Home"],
  ["results", "Results"],
  ["other", "Other"],
];
const KIND: Record<string, string> = { mock: "Mock test", qotd: "Question of the day", revision: "Revision sheet", paper: "Paper opened", tutor: "Asked the tutor", streak: "15-minute goal" };
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const mins = (s?: number) => (s ? `${Math.round(s / 60)} min` : "–");

function describe(e: Evt): string {
  const d = e.detail ?? {};
  if (e.kind === "mock") return `${String(d.title ?? "Test")}: ${String(d.percentage ?? "?")}%${e.seconds ? ` in ${Math.round(e.seconds / 60)} min` : ""}`;
  if (e.kind === "qotd") return d.correct ? "Answered correctly" : "Answered";
  if (e.kind === "revision") return String(d.chapterSlug ?? d.sheet ?? "");
  return "";
}

export default function AdminActivityLogPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [events, setEvents] = useState<Evt[]>([]);
  const [days, setDays] = useState(30);
  const [pick, setPick] = useState("");
  const [find, setFind] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/admin/activity-log?days=${days}${pick ? `&studentId=${pick}` : ""}`, {
        cache: "no-store",
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const body = (await res.json().catch(() => ({}))) as { students?: Student[]; events?: Evt[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Could not load the activity log.");
      setStudents(body.students ?? []);
      setEvents(body.events ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the activity log.");
    } finally {
      setLoading(false);
    }
  }, [days, pick]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? students.filter((s) => `${s.name} ${s.email}`.toLowerCase().includes(q)) : students;
  }, [students, find]);

  return (
    <section className="card tch-block" style={{ maxWidth: "1200px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h2 style={{ marginTop: 0, marginBottom: "0.35rem" }}>Activity log</h2>
          <p className="muted" style={{ margin: 0 }}>Time each student spent in each part of the app, and every XP they earned (the XP is what the leaderboard adds up).</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input className="tch-input" placeholder="Find a student" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a student" />
          <select className="tch-input" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <button className="btn btn-secondary" type="button" onClick={() => void load()} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <h3 style={{ marginBottom: "0.4rem" }}>Time spent{pick ? " (one student)" : ""}</h3>
      <div className="tch-table-wrap">
        <table className="tch-table">
          <thead>
            <tr>
              <th scope="col">Student</th>
              {AREAS.map(([k, label]) => <th key={k} scope="col">{label}</th>)}
              <th scope="col">Total</th>
              <th scope="col">XP</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={AREAS.length + 3}>{loading ? <SkeletonList height={32} label="Loading activity" /> : "No activity recorded yet."}</td></tr>
            ) : shown.map((s) => (
              <tr key={s.id}>
                <td>
                  <button type="button" className="tch-mini-link" onClick={() => setPick(pick === s.id ? "" : s.id)} title="Show only this student">
                    {s.name}
                  </button>
                  <br /><small className="muted">{s.classLevel}-{s.section}</small>
                </td>
                {AREAS.map(([k]) => <td key={k}>{mins(s.seconds[k])}</td>)}
                <td><b>{mins(Object.values(s.seconds).reduce((t, v) => t + v, 0))}</b></td>
                <td><b>{s.totalXp}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pick && <p><button type="button" className="btn btn-secondary" onClick={() => setPick("")}>Show all students</button></p>}

      <h3 style={{ marginBottom: "0.4rem" }}>XP events</h3>
      <div className="tch-table-wrap">
        <table className="tch-table">
          <thead>
            <tr><th scope="col">When</th><th scope="col">Student</th><th scope="col">Event</th><th scope="col">Details</th><th scope="col">XP</th></tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr><td colSpan={5}>{loading ? <SkeletonList height={32} label="Loading XP events" /> : "No XP events yet."}</td></tr>
            ) : events.slice(0, 300).map((e) => (
              <tr key={e.id}>
                <td><time dateTime={e.created_at}>{dateTime.format(new Date(e.created_at))}</time></td>
                <td>{e.name}</td>
                <td>{KIND[e.kind] ?? e.kind}</td>
                <td>{describe(e)}</td>
                <td><b>+{e.xp}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
