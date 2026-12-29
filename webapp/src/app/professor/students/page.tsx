"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiCall, ApiError, SAVE_UNCONFIRMED } from "@/lib/apiAuth";
import SkeletonList from "@/components/SkeletonList";

/* Opened rarely, so its code is fetched the first time it is needed. */
const SuspendDialog = dynamic(() => import("@/components/SuspendDialog"), { ssr: false });

type Student = {
  id: string;
  name: string;
  regNo: string;
  classLevel: number | null;
  section: string;
  suspended: boolean;
  reason: string | null;
  by: string | null;
  at: string | null;
};

/* The teacher's student list. Suspending needs a written reason, which the student reads when they try to sign in. */
export default function StudentsPage() {
  const [students, setStudents] = useState<Student[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [onlySuspended, setOnlySuspended] = useState(false);
  const [target, setTarget] = useState<Student | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await apiCall<{ students: Student[] }>("/api/teacher/students", undefined, { forceNetwork: true });
      if (!res) throw new Error(); // no answer is not an empty class
      setStudents(res.students ?? []);
      setError("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load students. Please try again.");
      setStudents((s) => s ?? []);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (students ?? []).filter(
      (s) => (!onlySuspended || s.suspended) && (!q || s.name.toLowerCase().includes(q) || s.regNo.toLowerCase().includes(q))
    );
  }, [students, query, onlySuspended]);

  async function change(student: Student, reason: string | null) {
    const patch = (p: Partial<Student>) =>
      setStudents((list) => list?.map((s) => (s.id === student.id ? { ...s, ...p } : s)) ?? null);
    setDialogError("");
    setSaving((ids) => [...ids, student.id]);
    if (reason) setBusy(true);
    else {
      // Restoring has no typed text to lose, so it shows at once. Suspending waits for the server.
      setTarget(null);
      patch({ suspended: false });
    }
    try {
      const res = await apiCall("/api/suspension", undefined, {
        method: "POST",
        body: { studentId: student.id, action: reason ? "suspend" : "restore", reason: reason ?? undefined },
      });
      if (!res) throw new ApiError(0, SAVE_UNCONFIRMED); // apiCall answers null when the save failed
      if (reason) {
        setTarget(null);
        patch({ suspended: true, reason, by: null, at: null });
      }
      setNotice(reason ? `${student.name} is suspended. They will see your reason when they sign in.` : `${student.name} can sign in again.`);
      void load();
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not save. Please try again.";
      if (reason) setDialogError(message);
      else {
        patch({ suspended: true });
        setError(`${student.name} was not restored. ${message}`);
      }
    } finally {
      if (reason) setBusy(false);
      setSaving((ids) => ids.filter((x) => x !== student.id));
    }
  }

  return (
    <div className="tch-content">
      <h1 style={{ marginBottom: "0.25rem" }}>Students</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Suspend a student if needed. You must write the reason: they will read it when they try to sign in. A student is also
        suspended automatically after 3 full-screen warnings in a mock test.
      </p>

      {error && <p className="notice" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}

      <div className="row" style={{ gap: "0.75rem", flexWrap: "wrap", margin: "0.75rem 0" }}>
        <input
          className="input"
          type="search"
          placeholder="Search by name or registration number"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: "1 1 14rem", maxWidth: "26rem" }}
          aria-label="Search students"
        />
        <label className="row" style={{ gap: "0.4rem" }}>
          <input type="checkbox" checked={onlySuspended} onChange={(e) => setOnlySuspended(e.target.checked)} />
          <span>Suspended only</span>
        </label>
      </div>

      {students === null ? (
        <SkeletonList rows={6} height={48} label="Loading students" />
      ) : shown.length === 0 ? (
        <p className="muted">{students.length === 0 ? (error ? "" : "No students found.") : "No student matches that."}</p>
      ) : (
        <div className="tch-table-wrap">
          <table className="tch-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Class</th>
                <th>Status</th>
                <th aria-label="Action" />
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{s.name}</strong>
                    <br />
                    <span className="muted">{s.regNo}</span>
                  </td>
                  <td>{s.classLevel ? `${s.classLevel}-${s.section}` : "-"}</td>
                  <td>
                    <span className={`tch-tag ${s.suspended ? "mid" : "ok"}`} title={s.reason ?? undefined}>
                      {s.suspended ? "Suspended" : "Active"}
                    </span>
                    {s.suspended && s.reason && <div className="muted" style={{ fontSize: "0.8rem", maxWidth: "22rem", overflowWrap: "anywhere" }}>{s.reason}</div>}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={saving.includes(s.id)}
                      onClick={() => {
                        setDialogError("");
                        setNotice("");
                        setTarget(s);
                      }}
                    >
                      {s.suspended ? "Restore" : "Suspend"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {target && (
        <SuspendDialog
          name={target.name}
          suspended={target.suspended}
          reason={target.reason}
          by={target.by}
          busy={busy}
          error={dialogError}
          onSuspend={(reason) => void change(target, reason)}
          onRestore={() => void change(target, null)}
          onCancel={() => setTarget(null)}
        />
      )}
    </div>
  );
}
