"use client";

import { useCallback, useState } from "react";
import { apiCall } from "@/lib/apiAuth";
import ActivityDialog, { duration } from "@/components/admin/ActivityDialog";
import FlagsCard from "@/components/admin/FlagsCard";
import SkeletonList from "@/components/SkeletonList";
import { useLive } from "@/components/admin/useLive";
import type { RecentVisit } from "@/functions/adminActivity";

const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default function AdminLoggingPage() {
  const [visits, setVisits] = useState<RecentVisit[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<RecentVisit | null>(null);
  const closeDialog = useCallback(() => setPicked(null), []);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      apiCall<{ visits: RecentVisit[] }>("/api/admin/activity?recent=1", undefined, { ttlMs: 0, forceNetwork: true })
        .then((data) => {
          if (!data) throw new Error("Could not load activity. Check that the activity_and_flags.sql migration has been run.");
          setVisits(data.visits);
          setError("");
        })
        .catch((err) => setError(err instanceof Error ? err.message : "Could not load activity.")),
    []
  );

  useLive(load);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const shown = visits?.filter((v) => v.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <FlagsCard />

      <section className="tch-sec" aria-labelledby="logging-visits">
        <div className="card">
          <div className="row-between" style={{ gap: "1rem", flexWrap: "wrap" }}>
            <h2 id="logging-visits" style={{ margin: 0 }}>Logins and activity</h2>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <input type="search" className="tch-input adm-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" aria-label="Search by name" style={{ width: 220 }} />
              <button type="button" className="btn btn-ghost" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? "Refreshing..." : "Refresh"}</button>
            </div>
          </div>
          {error && <p className="notice" role="alert">{error}</p>}

          <div className="tch-table-wrap" style={{ marginTop: "1rem" }}>
            <table className="tch-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Role</th>
                  <th scope="col">Class</th>
                  <th scope="col">Login</th>
                  <th scope="col">Time spent</th>
                  <th scope="col">What they did</th>
                </tr>
              </thead>
              <tbody>
                {!shown?.length ? (
                  <tr><td colSpan={6}>{error ? "Activity is unavailable." : !shown ? <SkeletonList height={32} label="Loading activity" /> : "No activity found."}</td></tr>
                ) : shown.map((v) => (
                  <tr key={`${v.studentId} ${v.start}`}>
                    <td>
                      <button type="button" className="tch-mini-link" onClick={() => setPicked(v)} title="See their history">{v.name}</button>
                    </td>
                    <td style={{ textTransform: "capitalize" }}>{v.role}</td>
                    <td>{v.classLevel ?? "-"}</td>
                    <td><time dateTime={v.start}>{dateTime.format(new Date(v.start))}</time></td>
                    <td>{duration(v.seconds)}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 220 }}>
                      {v.screens.map((s) => (
                        <div key={s.screen}>{s.screen} · {duration(s.seconds)}</div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {picked && <ActivityDialog studentId={picked.studentId} name={picked.name} onClose={closeDialog} />}
    </>
  );
}
