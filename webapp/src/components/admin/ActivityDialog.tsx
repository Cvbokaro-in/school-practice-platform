"use client";

import { useEffect, useRef, useState } from "react";
import { apiCall } from "@/lib/apiAuth";
import SkeletonList from "@/components/SkeletonList";
import type { Visit } from "@/functions/adminActivity";

export const duration = (s: number) => (s < 60 ? `${s} sec` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);

/* One student's visits: when they came online and how long they spent on each thing. */
export default function ActivityDialog({ studentId, name, onClose }: { studentId: string; name: string; onClose: () => void }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    apiCall<{ visits: Visit[] }>(`/api/admin/activity?studentId=${studentId}`, undefined, { ttlMs: 0, forceNetwork: true })
      .then((data) => {
        if (!data) throw new Error("Could not load activity. Check that the activity_and_flags.sql migration has been run.");
        if (alive) setVisits(data.visits);
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : "Could not load activity."));
    return () => {
      alive = false;
    };
  }, [studentId]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-wrap cdlg-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card modal cdlg" role="dialog" aria-modal="true" aria-labelledby="activity-title" style={{ maxHeight: "85vh", overflowY: "auto" }}>
        <h2 id="activity-title" className="cdlg-title">Activity: {name}</h2>
        <div className="cdlg-body">
          {error && <p className="cdlg-error" role="alert">{error}</p>}
          {!visits && !error && <SkeletonList height={48} label="Loading activity" />}
          {visits?.length === 0 && <p>No activity recorded yet.</p>}
          {visits?.map((v) => (
            <section key={v.start} style={{ marginTop: "0.9rem" }}>
              <p>
                <strong>Login {new Date(v.start).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</strong> · {duration(v.seconds)}
              </p>
              <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
                {v.screens.map((s) => (
                  <li key={s.screen} style={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
                    <span style={{ minWidth: 0, wordBreak: "break-word" }}>{s.screen}</span>
                    <span style={{ whiteSpace: "nowrap" }}>{duration(s.seconds)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="cdlg-actions">
          <button ref={closeRef} type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
