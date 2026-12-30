"use client";

import { useCallback, useEffect, useState } from "react";
import { getAccessToken } from "@/lib/apiAuth";
import SkeletonList from "@/components/SkeletonList";

type LoginEntry = {
  id: number;
  email: string;
  role: "student" | "teacher" | "admin";
  ip_address: string;
  auth_method: "email_otp" | "admin_key" | "demo_admin";
  logged_at: string;
};

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function csvCell(value: string) {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function AdminLoginLogPage() {
  const [entries, setEntries] = useState<LoginEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadEntries = useCallback(async (): Promise<LoginEntry[]> => {
    const token = await getAccessToken();
    const response = await fetch("/api/admin/login-audit", {
      cache: "no-store",
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const body = (await response.json().catch(() => ({}))) as {
      entries?: LoginEntry[];
      error?: string;
    };
    if (!response.ok) throw new Error(body.error ?? "Could not load the login log.");
    return body.entries ?? [];
  }, []);

  useEffect(() => {
    let active = true;
    void loadEntries()
      .then((list) => {
        if (active) {
          setEntries(list);
          setError("");
        }
      })
      .catch((error) => {
        if (active) setError(error instanceof Error ? error.message : "Could not load the login log.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadEntries]);

  function refreshEntries() {
    setLoading(true);
    setError("");
    void loadEntries()
      .then(setEntries)
      .catch((error) => setError(error instanceof Error ? error.message : "Could not load the login log."))
      .finally(() => setLoading(false));
  }

  function downloadCsv() {
    const rows = [
      ["Time (UTC)", "Email / account", "Role", "IP address", "Login method"],
      ...entries.map((entry) => [
        new Date(entry.logged_at).toISOString(),
        entry.email,
        entry.role,
        entry.ip_address,
        entry.auth_method,
      ]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `boardprep-login-log-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="card tch-block" style={{ maxWidth: "1100px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h2 style={{ marginTop: 0, marginBottom: "0.35rem" }}>Successful sign-ins</h2>
          <p className="muted" style={{ margin: 0 }}>
            Latest 500 sign-ins. Times are shown in your local timezone; CSV export uses UTC.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button className="btn btn-secondary" type="button" onClick={refreshEntries} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <button className="btn btn-primary" type="button" onClick={downloadCsv} disabled={entries.length === 0}>
            Download CSV
          </button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="tch-table-wrap" style={{ marginTop: "1rem" }}>
        <table className="tch-table">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Account</th>
              <th scope="col">Role</th>
              <th scope="col">IP address</th>
              <th scope="col">Method</th>
            </tr>
          </thead>
          <tbody>
            {loading && entries.length === 0 ? (
              <tr><td colSpan={5}><SkeletonList height={32} label="Loading login history" /></td></tr>
            ) : entries.length === 0 ? (
              <tr><td colSpan={5}>{error ? "Login history is unavailable." : "No sign-ins have been recorded yet."}</td></tr>
            ) : entries.map((entry) => (
              <tr key={entry.id}>
                <td><time dateTime={entry.logged_at}>{dateTime.format(new Date(entry.logged_at))}</time></td>
                <td>{entry.email}</td>
                <td>{entry.role}</td>
                <td>{entry.ip_address}</td>
                <td>{entry.auth_method.replace("_", " ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
