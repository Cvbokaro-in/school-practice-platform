"use client";

import { useCallback, useEffect, useState } from "react";
import { apiCall } from "@/lib/apiAuth";
import SkeletonList from "@/components/SkeletonList";
import type { AiFlag } from "@/functions/adminActivity";

const REASONS: Record<AiFlag["reason"], string> = { off_study: "Off study", unsafe: "Unsafe", other_language: "Other language" };

/* AI tutor messages the AI flagged, waiting for an admin to look at them. */
export default function FlagsCard() {
  const [flags, setFlags] = useState<AiFlag[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      apiCall<{ flags: AiFlag[]; total: number }>("/api/admin/activity", undefined, { ttlMs: 0, forceNetwork: true })
        .then((data) => {
          if (!data) throw new Error("Could not load flags. Check that the activity_and_flags.sql migration has been run.");
          setFlags(data.flags);
          setTotal(data.total);
          setError("");
        })
        .catch((err) => setError(err instanceof Error ? err.message : "Could not load flags.")),
    []
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  // The flag leaves the list at once and comes back if the save fails.
  async function review(flag: AiFlag) {
    setFlags((list) => list && list.filter((f) => f.id !== flag.id));
    setTotal((n) => n - 1);
    setError("");
    try {
      const done = await apiCall("/api/admin/activity", undefined, { method: "PATCH", body: { id: flag.id } });
      if (!done) throw new Error("Try again.");
      void load();
    } catch (err) {
      // Newest first, as the server sends them.
      setFlags((list) => list && [...list.filter((f) => f.id !== flag.id), flag].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setTotal((n) => n + 1);
      setError(`The flag for ${flag.name} was not marked as reviewed. ${err instanceof Error ? err.message : ""}`.trim());
    }
  }

  return (
    <section className="tch-sec" aria-labelledby="admin-flags">
      <div className="card">
        <div className="row-between" style={{ gap: "1rem", flexWrap: "wrap", marginBottom: "0.8rem" }}>
          <h2 id="admin-flags" style={{ margin: 0 }}>Flags{total > 0 && ` (${total})`}</h2>
          <button type="button" className="btn btn-ghost" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? "Refreshing..." : "Refresh"}</button>
        </div>
        {error && <p className="notice" role="alert">{error}</p>}
        {!flags && !error && <SkeletonList label="Loading flags" />}
        {flags?.length === 0 && <p className="muted">No new flags.</p>}
        <ul className="tch-list">
          {flags?.map((f) => (
            <li key={f.id} className="tch-item">
              <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                <strong>{f.name}</strong> <span className="tch-class">Class {f.classLevel}</span>{" "}
                <span className="tch-tag mid">{REASONS[f.reason]}</span>
                <small>{new Date(f.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</small>
                <p style={{ margin: "0.4rem 0 0", wordBreak: "break-word" }}>{f.message}</p>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => void review(f)}>
                Mark reviewed
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
