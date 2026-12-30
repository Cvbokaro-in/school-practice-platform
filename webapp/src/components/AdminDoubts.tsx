"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "@/components/session";
import { useAdminClass } from "@/components/admin/AdminShell";
import { getAccessToken } from "@/lib/apiAuth";
import { getCached, invalidateClientCache, swrFetch } from "@/lib/clientCache";
import { subjectById } from "@/data/contentMeta";
import Icon from "@/components/Icon";
import StatValue from "@/components/StatValue";
import SkeletonList from "@/components/SkeletonList";
import ConfirmDialog from "@/components/ui/ConfirmDialog";

type DoubtStatus =
  | "open"
  | "pending"
  | "answered"
  | "closed"
  | "resolved"
  | "discarded";

type DoubtRow = {
  id: string;
  classLevel: 10 | 12;
  subjectId: string;
  text: string;
  status: DoubtStatus;
  answer: string | null;
  createdAt: number;
  answeredAt?: number | null;
  is_overdue?: boolean;
  isOverdue?: boolean;
  ageHours?: number;
  student: { id?: string | null; name: string | null; email: string | null };
};

type TutorDailyUsage = {
  date: string;
  studentQueries: number;
  tutorReplies: number;
  totalMessages: number;
  matchedCount: number;
};

type TutorTopStudent = {
  studentId: string;
  name: string;
  email: string;
  classLevel: 10 | 12;
  queryCount: number;
  lastActiveAt: string;
};

type TutorAuditLogItem = {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  classLevel: 10 | 12;
  role: "student" | "tutor";
  text: string;
  matched: boolean;
  createdAt: number;
  createdAtIso: string;
};

type TutorTelemetry = {
  summary: {
    totalQueriesToday: number;
    totalQueriesAllTime: number;
    activeStudentsCount: number;
    syllabusMatchRate: number;
    rateLimitPerWindow: number;
  };
  dailyUsage: TutorDailyUsage[];
  topStudents: TutorTopStudent[];
  recentLogs: TutorAuditLogItem[];
};

const OVERDUE_MS = 48 * 60 * 60 * 1000;

/*
 * Upgraded 2-Tab Command Center for /CVBKadmin/doubts:
 * - Doubts Escalation & Moderation (Overdue >48h Pending, Pending, Resolved, Class 10/12 filters, admin reply, moderation editor, status toggles, and permanent delete)
 * - AI Tutor Audit & Quota Monitor (Daily AI chat usage stats, per-student query counts, and read-only conversation viewer for tutor_messages)
 */
export default function AdminDoubts() {
  const session = useSession();
  const { classFilter } = useAdminClass();

  const [activeCenterTab, setActiveCenterTab] = useState<"doubts" | "tutor">(
    "doubts"
  );
  const [statusFilter, setStatusFilter] = useState<
    "all" | "overdue" | "pending" | "resolved" | "discarded"
  >("all");
  const [rows, setRows] = useState<DoubtRow[] | null>(() => getCached<{ doubts: DoubtRow[]; tutorTelemetry?: TutorTelemetry }>("admin:doubts")?.doubts ?? null);
  const [telemetry, setTelemetry] = useState<TutorTelemetry>(() =>
    getCached<{ doubts: DoubtRow[]; tutorTelemetry?: TutorTelemetry }>("admin:doubts")?.tutorTelemetry ?? {
      summary: {
        totalQueriesToday: 0,
        totalQueriesAllTime: 0,
        activeStudentsCount: 0,
        syllabusMatchRate: 100,
        rateLimitPerWindow: 15,
      },
      dailyUsage: [],
      topStudents: [],
      recentLogs: [],
    }
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string>("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [modTextDraft, setModTextDraft] = useState<string>("");
  const [discardReason, setDiscardReason] = useState<Record<string, string>>({});
  const [discardingId, setDiscardingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [toDelete, setToDelete] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const waiting = rows === null && !error;

  const call = useCallback(
    async (init?: { method: string; body?: unknown; query?: string }) => {
      const token = await getAccessToken();
      const url = `/api/admin/doubts${init?.query ? `?${init.query}` : ""}`;
      const res = await fetch(url, {
        method: init?.method ?? "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init?.body !== undefined
            ? { "Content-Type": "application/json" }
            : {}),
        },
        body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
      } & Record<string, unknown>;
      if (!res.ok) throw new Error(json.error ?? "Request failed.");
      return json;
    },
    []
  );

  const load = useCallback(async (forceNetwork = false) => {
    const applyData = (json: { doubts?: DoubtRow[]; tutorTelemetry?: TutorTelemetry }) => {
      setRows(json.doubts ?? []);
      if (json.tutorTelemetry) {
        setTelemetry(json.tutorTelemetry);
      }
    };
    try {
      if (forceNetwork) {
        invalidateClientCache("admin:doubts", "doubts:");
      }
      const data = await swrFetch<{ doubts?: DoubtRow[]; tutorTelemetry?: TutorTelemetry }>(
        "admin:doubts",
        async () => (await call()) as { doubts?: DoubtRow[]; tutorTelemetry?: TutorTelemetry },
        {
          ttlMs: 120 * 1000,
          staleTtlMs: 30 * 60 * 1000,
          forceNetwork,
          onUpdate: applyData,
        }
      );
      applyData(data);
    } catch (e) {
      if (forceNetwork || !getCached("admin:doubts")) {
        setRows((prev) => prev ?? []);
        setError(e instanceof Error ? e.message : "Could not load doubts.");
      }
    }
  }, [call]);

  useEffect(() => {
    if (session.admin || session.role === "admin") void load();
  }, [session.admin, session.role, load]);

  async function refresh() {
    setRefreshing(true);
    setError("");
    setNotice("");
    await load(true);
    setRefreshing(false);
  }

  // Shows the change at once, and puts the row back if the server refuses it. A null patch removes the row.
  async function change(
    id: string,
    patch: Partial<DoubtRow> | null,
    request: { method: string; body: unknown; query?: string },
    done: string,
    failed: string
  ): Promise<boolean> {
    const index = rows?.findIndex((r) => r.id === id) ?? -1;
    const before = rows?.[index];
    if (!before) return false;
    setRows((prev) =>
      prev && (patch ? prev.map((r) => (r.id === id ? { ...r, ...patch } : r)) : prev.filter((r) => r.id !== id))
    );
    setBusy((b) => new Set(b).add(id));
    setError("");
    setNotice("");
    try {
      await call(request);
      setNotice(done);
      void load(true);
      return true;
    } catch (e) {
      setRows((prev) => {
        if (!prev) return prev;
        if (patch) return prev.map((r) => (r.id === id ? before : r));
        const restored = prev.filter((r) => r.id !== id);
        restored.splice(index, 0, before);
        return restored;
      });
      setError(`${failed} ${e instanceof Error ? e.message : ""}`.trim());
      return false;
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(id);
        return next;
      });
    }
  }

  async function sendResolution(id: string) {
    const answer = (draft[id] ?? "").trim();
    if (!answer) return;
    const ok = await change(
      id,
      { status: "resolved", answer, is_overdue: false, isOverdue: false },
      { method: "PATCH", body: { id, answer, action: "resolve", status: "resolved" } },
      "Posted official resolution and marked doubt as Resolved.",
      "The answer was not saved."
    );
    if (ok) setDraft((d) => ({ ...d, [id]: "" }));
  }

  async function handleSaveModeration(id: string) {
    const text = modTextDraft.trim();
    if (text.length < 5) {
      setError("Doubt text must be at least 5 characters.");
      return;
    }
    setModeratingId(null);
    const ok = await change(
      id,
      { text },
      { method: "PATCH", body: { id, action: "moderate", text } },
      "Moderated student doubt text.",
      "The doubt text was not updated."
    );
    if (!ok) {
      setModeratingId(id);
      setModTextDraft(text);
    }
  }

  async function handleToggleStatus(id: string, nextStatus: DoubtStatus) {
    await change(
      id,
      { status: nextStatus, is_overdue: undefined, isOverdue: undefined },
      { method: "PATCH", body: { id, action: "status", status: nextStatus } },
      `Updated doubt status to ${nextStatus.toUpperCase()}.`,
      "The doubt status was not changed."
    );
  }

  async function handleDiscard(id: string) {
    const reason =
      (discardReason[id] ?? "").trim() ||
      "Discarded as spam or invalid question";
    setDiscardingId(null);
    const ok = await change(
      id,
      { status: "discarded", answer: reason, is_overdue: false, isOverdue: false },
      { method: "PATCH", body: { id, action: "discard", status: "discarded", reason } },
      "Marked doubt as Discarded.",
      "The doubt was not discarded."
    );
    if (!ok) setDiscardingId(id);
  }

  async function handleDeletePermanent(id: string) {
    await change(
      id,
      null,
      {
        method: "DELETE",
        query: `id=${encodeURIComponent(id)}&action=delete&permanent=true`,
        body: { id, action: "delete", permanent: true },
      },
      "Permanently deleted inappropriate doubt post.",
      "The doubt was not deleted."
    );
  }

  const allDoubts = useMemo(() => rows ?? [], [rows]);
  const checkOverdue = (r: DoubtRow) =>
    Boolean(
      r.is_overdue ??
        r.isOverdue ??
        ((r.status === "open" || r.status === "pending") &&
          Date.now() - r.createdAt > OVERDUE_MS)
    );

  const overdueCount = allDoubts.filter(checkOverdue).length;
  const openCount = allDoubts.filter(
    (r) => r.status === "open" || r.status === "pending"
  ).length;
  const resolvedCount = allDoubts.filter(
    (r) => r.status === "resolved" || r.status === "answered"
  ).length;
  const discardedCount = allDoubts.filter(
    (r) => r.status === "discarded"
  ).length;

  const filteredDoubts = useMemo(() => {
    return allDoubts.filter((r) => {
      if (classFilter === "10" && r.classLevel !== 10) return false;
      if (classFilter === "12" && r.classLevel !== 12) return false;

      const isOverdue = checkOverdue(r);
      const isPending = r.status === "open" || r.status === "pending";
      const isResolved = r.status === "resolved" || r.status === "answered";
      const isDiscarded = r.status === "discarded";

      if (statusFilter === "overdue") return isOverdue;
      if (statusFilter === "pending") return isPending;
      if (statusFilter === "resolved") return isResolved;
      if (statusFilter === "discarded") return isDiscarded;
      return true;
    });
  }, [allDoubts, classFilter, statusFilter]);

  const filteredTutorLogs = useMemo(() => {
    return telemetry.recentLogs.filter((log) => {
      if (classFilter === "10" && log.classLevel !== 10) return false;
      if (classFilter === "12" && log.classLevel !== 12) return false;
      if (
        selectedStudentId !== "all" &&
        log.studentId !== selectedStudentId
      ) {
        return false;
      }
      return true;
    });
  }, [telemetry.recentLogs, classFilter, selectedStudentId]);

  const filteredTopStudents = useMemo(() => {
    return telemetry.topStudents.filter((s) => {
      if (classFilter === "10" && s.classLevel !== 10) return false;
      if (classFilter === "12" && s.classLevel !== 12) return false;
      return true;
    });
  }, [telemetry.topStudents, classFilter]);

  // This check must stay below every hook above: React needs the same hooks called on every render.
  if (!session.admin && session.role !== "admin") {
    return (
      <div className="card">
        <h2>Admin only</h2>
        <p className="muted">
          Sign in with an admin account or admin key to open this screen.
        </p>
        <div style={{ marginTop: "1rem" }}>
          <Link
            href="/student/dashboard"
            className="btn btn-primary"
            style={{ textDecoration: "none" }}
          >
            Go to Student Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="tch-content">
      <section className="tch-sec" aria-label="Doubts overview">
        <div className="tch-stats adm-stats-2">
          <div
            className="card tch-stat"
            style={{ ["--accent" as string]: "var(--orange)" }}
          >
            <span className="tch-stat-ico">
              <Icon name="doubt" size={20} />
            </span>
            <span className="tch-stat-num"><StatValue loading={waiting}>{openCount}</StatValue></span>
            <span className="tch-stat-label">Pending Doubts</span>
            <span className="tch-stat-sub">
              {waiting ? "Waiting for an answer" : `${overdueCount} overdue (>48h) · ${resolvedCount} resolved`}
            </span>
          </div>

          <div
            className="card tch-stat"
            style={{ ["--accent" as string]: "var(--yellow)" }}
          >
            <span className="tch-stat-ico">
              <Icon name="ai" size={20} />
            </span>
            <span className="tch-stat-num">
              <StatValue loading={waiting}>{telemetry.summary.totalQueriesToday}</StatValue>
            </span>
            <span className="tch-stat-label">AI Queries Today</span>
            <span className="tch-stat-sub">
              {waiting
                ? "Student tutor messages"
                : `${telemetry.summary.totalQueriesAllTime} total · ${telemetry.summary.syllabusMatchRate}% matched`}
            </span>
          </div>
        </div>
      </section>

      {/* 2-Tab Command Center Switcher */}
      <section className="card tch-block" style={{ maxWidth: "1000px" }}>
        <div className="adm-toolbar">
          <div className="tch-chips adm-filter-group">
            <button
              type="button"
              className="tch-chip adm-tab-chip"
              aria-pressed={activeCenterTab === "doubts"}
              onClick={() => setActiveCenterTab("doubts")}
            >
              <Icon name="doubt" size={17} />
              <span className="adm-label-long">
                Doubts Moderation
              </span>
              <span className="adm-label-short">Doubts Moderation</span>
              <small className="tch-chip-count">{allDoubts.length}</small>
            </button>

            <button
              type="button"
              className="tch-chip adm-tab-chip"
              aria-pressed={activeCenterTab === "tutor"}
              onClick={() => setActiveCenterTab("tutor")}
            >
              <Icon name="ai" size={17} />
              <span className="adm-label-long">
                AI Tutor Audit
              </span>
              <span className="adm-label-short">AI Tutor Audit</span>
              <small className="tch-chip-count">
                {telemetry.summary.totalQueriesAllTime}
              </small>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary small"
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {error && (
          <p className="notice" role="alert" style={{ borderColor: "var(--orange)" }}>
            {error}
          </p>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}

        {/* ================================================================= */}
        {/* TAB 1: DOUBTS ESCALATION & MODERATION                             */}
        {/* ================================================================= */}
        {activeCenterTab === "doubts" && (
          <div>
            {/* Filter Bar: Overdue (>48h Pending), Pending, Resolved, Discarded, Class 10/12 */}
            <div className="adm-filter-row" style={{ marginBottom: "1rem" }}>
              <div className="tch-chips adm-filter-group">
                {(
                  [
                    { id: "all", label: "All Doubts", count: allDoubts.length },
                    {
                      id: "overdue",
                      label: "Overdue (>48h Pending)",
                      count: overdueCount,
                    },
                    { id: "pending", label: "Pending", count: openCount },
                    { id: "resolved", label: "Resolved", count: resolvedCount },
                    { id: "discarded", label: "Discarded", count: discardedCount },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="tch-chip"
                    aria-pressed={statusFilter === f.id}
                    onClick={() => setStatusFilter(f.id)}
                    style={{ minHeight: "36px", padding: "0 0.85rem", fontSize: "0.84rem" }}
                  >
                    <span>{f.label}</span>
                    <small className="tch-chip-count">{f.count}</small>
                  </button>
                ))}
              </div>
            </div>

            {rows === null ? (
              <SkeletonList rows={3} height={140} label="Loading student doubts" />
            ) : filteredDoubts.length === 0 ? (
              <div
                className="card"
                style={{
                  textAlign: "center",
                  padding: "2rem",
                  background: "color-mix(in srgb, var(--bg) 40%, transparent)",
                }}
              >
                <p className="muted" style={{ margin: 0 }}>
                  No doubts match the active escalation and class filters.
                </p>
              </div>
            ) : (
              <ul className="tch-list">
                {filteredDoubts.map((r) => {
                  const isDone =
                    r.status === "resolved" || r.status === "answered";
                  const isDiscarded = r.status === "discarded";
                  const isOverdue = checkOverdue(r);
                  const ageHrs =
                    r.ageHours ??
                    Math.max(0, Math.round((Date.now() - r.createdAt) / 3600_000));

                  return (
                    <li
                      key={r.id}
                      className="tch-item tch-col"
                      style={{
                        borderLeft: isOverdue
                          ? "4px solid var(--orange)"
                          : isDone
                          ? "4px solid var(--sage)"
                          : isDiscarded
                          ? "4px solid var(--ink-muted)"
                          : "4px solid var(--yellow)",
                      }}
                    >
                      <div className="tch-item-top">
                        <div className="adm-item-copy">
                          <strong>
                            {r.student.name || r.student.email || "Student"}
                          </strong>
                          <span className="tch-class">Class {r.classLevel}</span>
                          <span className="tch-class">
                            {subjectById(r.subjectId)?.name ?? r.subjectId}
                          </span>
                          {isOverdue && (
                            <span
                              className="tch-tag mid"
                              style={{
                                marginLeft: "0.45rem",
                                background: "var(--orange)",
                                color: "#000",
                              }}
                            >
                              Overdue · {ageHrs}h Pending
                            </span>
                          )}
                          <small>
                            Submitted{" "}
                            {new Date(r.createdAt).toLocaleString(undefined, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </small>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.45rem",
                            flexWrap: "wrap",
                          }}
                        >
                          <span
                            className={`tch-tag ${
                              isDone ? "ok" : isDiscarded ? "mid" : "low"
                            }`}
                          >
                            {isDone
                              ? "Resolved"
                              : isDiscarded
                              ? "Discarded"
                              : "Pending"}
                          </span>

                          {/* Quick Status Toggle */}
                          {isDone ? (
                            <button
                              type="button"
                              className="btn btn-secondary small"
                              disabled={busy.has(r.id)}
                              onClick={() =>
                                void handleToggleStatus(r.id, "pending")
                              }
                              style={{ minHeight: "32px", fontSize: "0.78rem" }}
                            >
                              Reopen as Pending
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-secondary small"
                              disabled={busy.has(r.id)}
                              onClick={() => {
                                setModeratingId(
                                  moderatingId === r.id ? null : r.id
                                );
                                setModTextDraft(r.text);
                              }}
                              style={{ minHeight: "32px", fontSize: "0.78rem" }}
                            >
                              {moderatingId === r.id
                                ? "Close Edit"
                                : "Moderate Text"}
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-ghost small"
                            disabled={busy.has(r.id)}
                            onClick={() => setToDelete(r.id)}
                            style={{
                              minHeight: "32px",
                              fontSize: "0.78rem",
                              color: "var(--orange)",
                            }}
                          >
                            Delete Post
                          </button>
                        </div>
                      </div>

                      {/* Moderate Student Question Text Inline */}
                      {moderatingId === r.id ? (
                        <div
                          style={{
                            marginTop: "0.5rem",
                            padding: "0.75rem",
                            borderRadius: "12px",
                            border: "1px solid var(--line)",
                          }}
                        >
                          <label className="tch-label">
                            Moderate Student Doubt Text
                          </label>
                          <textarea
                            className="tch-input"
                            rows={2}
                            value={modTextDraft}
                            onChange={(e) => setModTextDraft(e.target.value)}
                          />
                          <div className="adm-doubt-actions adm-doubt-actions--end" style={{ marginTop: "0.5rem" }}>
                            <button
                              type="button"
                              className="btn btn-secondary small"
                              onClick={() => setModeratingId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary small"
                              disabled={busy.has(r.id)}
                              onClick={() => void handleSaveModeration(r.id)}
                            >
                              Save Moderated Text
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p
                          className="adm-item-copy"
                          style={{
                            whiteSpace: "pre-wrap",
                            fontSize: "0.98rem",
                            lineHeight: 1.5,
                            margin: "0.4rem 0",
                          }}
                        >
                          {r.text}
                        </p>
                      )}

                      {r.answer && (
                        <div className="tch-answer">
                          <strong>
                            {isDiscarded
                              ? "Discard Reason:"
                              : "Official Resolution:"}
                          </strong>{" "}
                          {r.answer}
                        </div>
                      )}

                      {!isDiscarded && (
                        <div style={{ marginTop: "0.5rem" }}>
                          <label className="sr-only" htmlFor={`a-${r.id}`}>
                            Official Resolution
                          </label>
                          <textarea
                            id={`a-${r.id}`}
                            className="tch-input"
                            rows={2}
                            maxLength={4000}
                            placeholder={
                              r.answer
                                ? "Edit or update official resolution..."
                                : "Write an official CBSE resolution for this student..."
                            }
                            value={draft[r.id] ?? ""}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, [r.id]: e.target.value }))
                            }
                          />

                          {discardingId === r.id ? (
                            <div
                              style={{
                                marginTop: "0.5rem",
                                padding: "0.65rem",
                                borderRadius: "10px",
                                border: "1px solid var(--line)",
                              }}
                            >
                              <input
                                type="text"
                                className="tch-input"
                                placeholder="Reason for discarding (e.g. Spam, Off-syllabus, Duplicate)..."
                                value={discardReason[r.id] ?? ""}
                                onChange={(e) =>
                                  setDiscardReason((dr) => ({
                                    ...dr,
                                    [r.id]: e.target.value,
                                  }))
                                }
                                style={{ marginBottom: "0.5rem" }}
                              />
                              <div className="adm-doubt-actions">
                                <button
                                  type="button"
                                  className="btn btn-secondary small"
                                  onClick={() => setDiscardingId(null)}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary small"
                                  disabled={busy.has(r.id)}
                                  onClick={() => void handleDiscard(r.id)}
                                  style={{ background: "var(--orange)" }}
                                >
                                  {busy.has(r.id)
                                    ? "Discarding..."
                                    : "Confirm Discard"}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="adm-doubt-actions adm-doubt-actions--spread" style={{ marginTop: "0.5rem" }}>
                              <button
                                type="button"
                                className="btn btn-primary small"
                                disabled={
                                  busy.has(r.id) || !(draft[r.id] ?? "").trim()
                                }
                                onClick={() => void sendResolution(r.id)}
                              >
                                {busy.has(r.id)
                                  ? "Saving..."
                                  : r.answer
                                  ? "Update Official Resolution"
                                  : "Post Official Resolution"}
                              </button>

                              <button
                                type="button"
                                className="btn btn-ghost small"
                                style={{ color: "var(--orange)" }}
                                disabled={busy.has(r.id)}
                                onClick={() => setDiscardingId(r.id)}
                              >
                                Discard / Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: AI TUTOR AUDIT & QUOTA MONITOR                             */}
        {/* ================================================================= */}
        {activeCenterTab === "tutor" && (
          <div style={{ display: "grid", gap: "1.25rem" }}>
            {/* Telemetry Summary Strip */}
            <div className="tch-stats">
              <div className="card tch-stat">
                <span className="tch-stat-num">
                  <StatValue loading={waiting}>{telemetry.summary.totalQueriesToday}</StatValue>
                </span>
                <span className="tch-stat-label">AI Questions Today</span>
                <span className="tch-stat-sub">
                  Rate limit: {telemetry.summary.rateLimitPerWindow} per 10 minutes
                </span>
              </div>
              <div className="card tch-stat">
                <span className="tch-stat-num">
                  <StatValue loading={waiting}>{telemetry.summary.totalQueriesAllTime}</StatValue>
                </span>
                <span className="tch-stat-label">Total Logged Prompts</span>
                <span className="tch-stat-sub">From recent AI tutor chats</span>
              </div>
              <div className="card tch-stat">
                <span className="tch-stat-num">
                  <StatValue loading={waiting}>{telemetry.summary.activeStudentsCount}</StatValue>
                </span>
                <span className="tch-stat-label">Active AI Learners</span>
                <span className="tch-stat-sub">Students using Ask AI</span>
              </div>
              <div className="card tch-stat">
                <span className="tch-stat-num">
                  <StatValue loading={waiting}>{telemetry.summary.syllabusMatchRate}%</StatValue>
                </span>
                <span className="tch-stat-label">Syllabus Compliance</span>
                <span className="tch-stat-sub">Matched CBSE responses</span>
              </div>
            </div>

            {/* Daily Usage Breakdown & Top Students by Message Volume */}
            <div className="tch-up">
              <div
                className="card"
                style={{
                  padding: "1rem",
                  background: "color-mix(in srgb, var(--bg) 45%, transparent)",
                }}
              >
                <h3 style={{ marginTop: 0, fontSize: "1.05rem" }}>
                  AI Tutor Messages per Day
                </h3>
                {telemetry.dailyUsage.length === 0 ? (
                  <p className="muted">No daily AI Tutor usage recorded yet.</p>
                ) : (
                  <div className="tch-table-wrap">
                    <table className="tch-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Student Queries</th>
                          <th>Tutor Replies</th>
                          <th>Matched</th>
                        </tr>
                      </thead>
                      <tbody>
                        {telemetry.dailyUsage.map((d) => (
                          <tr key={d.date}>
                            <td>
                              <strong>{d.date}</strong>
                            </td>
                            <td>{d.studentQueries}</td>
                            <td>{d.tutorReplies}</td>
                            <td>{d.matchedCount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div
                className="card"
                style={{
                  padding: "1rem",
                  background: "color-mix(in srgb, var(--bg) 45%, transparent)",
                }}
              >
                <div className="adm-card-head">
                  <h3 style={{ margin: 0, fontSize: "1.05rem" }}>
                    Top Active Students by Query Volume
                  </h3>
                  {selectedStudentId !== "all" && (
                    <button
                      type="button"
                      className="btn btn-secondary small"
                      onClick={() => setSelectedStudentId("all")}
                      style={{ minHeight: "30px", fontSize: "0.76rem" }}
                    >
                      Show All Students
                    </button>
                  )}
                </div>
                {filteredTopStudents.length === 0 ? (
                  <p className="muted">No student query records found.</p>
                ) : (
                  <div className="tch-table-wrap">
                    <table className="tch-table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Class</th>
                          <th>Queries</th>
                          <th>Audit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTopStudents.map((st) => (
                          <tr key={st.studentId}>
                            <td>
                              <strong>{st.name}</strong>
                              {st.email && (
                                <small style={{ display: "block" }}>
                                  {st.email}
                                </small>
                              )}
                            </td>
                            <td>Class {st.classLevel}</td>
                            <td>
                              <span className="tch-tag ok">
                                {st.queryCount} msgs
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-secondary small"
                                onClick={() =>
                                  setSelectedStudentId(
                                    selectedStudentId === st.studentId
                                      ? "all"
                                      : st.studentId
                                  )
                                }
                                style={{ minHeight: "30px", fontSize: "0.76rem" }}
                              >
                                {selectedStudentId === st.studentId
                                  ? "Viewing Logs"
                                  : "Filter Logs"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Read-Only Conversation Viewer for Recent tutor_messages */}
            <div>
              <div className="adm-card-head" style={{ marginBottom: "0.65rem" }}>
                <h3 style={{ margin: 0, fontSize: "1.1rem" }}>
                  AI Tutor Conversations (read only)
                </h3>
                <span className="muted" style={{ fontSize: "0.85rem" }}>
                  Showing {filteredTutorLogs.length} message(s)
                </span>
              </div>

              {filteredTutorLogs.length === 0 ? (
                <div
                  className="card"
                  style={{
                    textAlign: "center",
                    padding: "2rem",
                    background: "color-mix(in srgb, var(--bg) 40%, transparent)",
                  }}
                >
                  <p className="muted" style={{ margin: 0 }}>
                    No AI Tutor chat logs recorded yet for the selected filters.
                  </p>
                </div>
              ) : (
                <ul className="tch-list">
                  {filteredTutorLogs.map((msg) => (
                    <li
                      key={msg.id}
                      className="tch-item tch-col"
                      style={{
                        borderLeft:
                          msg.role === "student"
                            ? "4px solid var(--yellow)"
                            : "4px solid var(--sage)",
                      }}
                    >
                      <div className="tch-item-top">
                        <div className="adm-item-copy">
                          <span
                            className={`tch-tag ${
                              msg.role === "student" ? "low" : "ok"
                            }`}
                            style={{ marginRight: "0.5rem" }}
                          >
                            {msg.role === "student"
                              ? "Student Prompt"
                              : "AI Tutor Reply"}
                          </span>
                          <strong>{msg.studentName}</strong>
                          <span className="tch-class">
                            Class {msg.classLevel}
                          </span>
                        </div>
                        <small>
                          {new Date(msg.createdAt).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}{" "}
                          ·{" "}
                          {msg.matched
                            ? "Syllabus Matched"
                            : "Fallback Notice"}
                        </small>
                      </div>
                      <p
                        className="adm-item-copy"
                        style={{
                          whiteSpace: "pre-wrap",
                          margin: "0.35rem 0 0",
                          fontSize: "0.94rem",
                          lineHeight: 1.5,
                        }}
                      >
                        {msg.text}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      {toDelete && (
        <ConfirmDialog
          title="Delete this post?"
          confirmLabel="Delete permanently"
          tone="danger"
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            setToDelete(null);
            void handleDeletePermanent(toDelete);
          }}
        >
          The student&apos;s doubt and any answer to it are removed for good. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
