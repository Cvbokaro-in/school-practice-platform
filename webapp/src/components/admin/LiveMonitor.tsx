"use client";

import { useCallback, useEffect, useState } from "react";
import { getAccessToken } from "@/lib/apiAuth";
import SkeletonList from "@/components/SkeletonList";

type Row = { id: number; studentId: string; name: string; cls: string; loginAt: string; exitAt: string; online: boolean; seconds: Record<string, number>; xp: number };
type Flag = { id: number; student_id: string; name: string; cls: string; kind: string; detail: Record<string, unknown>; created_at: string };
type Live = { online: number; activeToday: number; rows: Row[]; flags: Flag[] };

const FLAG_TEXT: Record<string, string> = { ai_off_study: "AI chat: not about study", ai_unsafe: "AI chat: unsafe", mock_warning: "Mock test: full-screen warning" };
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });
const min = (s?: number) => (s ? `${Math.round(s / 60)}m` : "-");

async function call(init?: RequestInit): Promise<Response> {
  const token = await getAccessToken();
  return fetch("/api/admin/live", { cache: "no-store", credentials: "same-origin", ...init, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers ?? {}) } });
}

function detailText(f: Flag): string {
  const d = f.detail ?? {};
  if (f.kind === "mock_warning") return `${String(d.test ?? "Mock test")}: warning ${String(d.warnings ?? "")}`;
  return String(d.question ?? "");
}

export default function LiveMonitor() {
  const [data, setData] = useState<Live | null>(null);
  const [tab, setTab] = useState<"logs" | "flags">("logs");
  const [error, setError] = useState("");
  // Kept apart from `error`, which every successful poll clears.
  const [saveError, setSaveError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await call();
      const body = (await res.json().catch(() => ({}))) as Live & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Could not load the live monitor.");
      setData(body);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the live monitor.");
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [load]);

  // The flag leaves the list at once and comes back if the save fails.
  async function resolve(flag: Flag) {
    setData((d) => d && { ...d, flags: d.flags.filter((f) => f.id !== flag.id) });
    setSaveError("");
    try {
      const res = await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ flagId: flag.id }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Try again.");
      void load();
    } catch (e) {
      setData((d) => d && { ...d, flags: [...d.flags.filter((f) => f.id !== flag.id), flag].sort((a, b) => b.created_at.localeCompare(a.created_at)) });
      setSaveError(`The flag for ${flag.name} was not marked as reviewed. ${e instanceof Error ? e.message : ""}`.trim());
    }
  }

  const flags = data?.flags ?? [];
  return (
    <section className="tch-sec" aria-labelledby="live-title">
      <div className="row-between" style={{ gap: "1rem", flexWrap: "wrap", marginBottom: "0.8rem" }}>
        <h2 id="live-title">Live students</h2>
        <p className="muted" style={{ margin: 0 }}>
          <b>{data?.online ?? "-"}</b> online now · <b>{data?.activeToday ?? "-"}</b> visited today · refreshes every 15 s
        </p>
      </div>
      {error && <p className="notice" role="alert">{error}</p>}
      {saveError && <p className="notice" role="alert">{saveError}</p>}
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.8rem" }}>
        <button type="button" className={tab === "logs" ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setTab("logs")}>Logs</button>
        <button type="button" className={tab === "flags" ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setTab("flags")}>Flags{flags.length ? ` (${flags.length})` : ""}</button>
      </div>

      <div className="tch-table-wrap">
        {tab === "logs" ? (
          <table className="tch-table">
            <thead>
              <tr><th>Student</th><th>Class</th><th>Login</th><th>Exit / last seen</th><th>Mock</th><th>Papers</th><th>Revision</th><th>AI chat</th><th>Total</th><th>XP today</th></tr>
            </thead>
            <tbody>
              {!data || data.rows.length === 0 ? (
                <tr><td colSpan={10}>{data ? "No student has visited today." : <SkeletonList height={32} label="Loading students" />}</td></tr>
              ) : data.rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.online ? "🟢 " : ""}{r.name}</td>
                  <td>{r.cls}</td>
                  <td>{time.format(new Date(r.loginAt))}</td>
                  <td>{r.online ? "online" : time.format(new Date(r.exitAt))}</td>
                  <td>{min(r.seconds.mock_test)}</td>
                  <td>{min(r.seconds.pyqs)}</td>
                  <td>{min(r.seconds.revision)}</td>
                  <td>{min(r.seconds.ai_chat)}</td>
                  <td><b>{min(Object.values(r.seconds).reduce((t, v) => t + v, 0))}</b></td>
                  <td><b>{r.xp}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="tch-table">
            <thead><tr><th>When</th><th>Student</th><th>Class</th><th>Flag</th><th>Details</th><th /></tr></thead>
            <tbody>
              {flags.length === 0 ? (
                <tr><td colSpan={6}>{data ? "No open flags." : <SkeletonList height={32} label="Loading flags" />}</td></tr>
              ) : flags.map((f) => (
                <tr key={f.id}>
                  <td>{stamp.format(new Date(f.created_at))}</td>
                  <td>{f.name}</td>
                  <td>{f.cls}</td>
                  <td>{FLAG_TEXT[f.kind] ?? f.kind}</td>
                  <td>{detailText(f)}</td>
                  <td><button type="button" className="btn btn-secondary" onClick={() => void resolve(f)}>Mark reviewed</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
