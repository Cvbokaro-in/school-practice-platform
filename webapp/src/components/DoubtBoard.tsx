"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "@/components/session";
import ClassNote from "@/components/ClassNote";
import SyncNotice from "@/components/SyncNotice";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { ApiError, SAVE_UNCONFIRMED } from "@/lib/apiAuth";
import { useClassLevel } from "@/lib/useClassLevel";
import { subjectById } from "@/data/contentMeta";
import { fetchMocks } from "@/lib/mocks";
import type { Subject } from "@/lib/types";
import {
  addDoubt,
  DOUBT_MAX,
  DOUBT_MIN,
  loadCachedDoubts,
  loadDoubts,
  removeDoubt,
  type Doubt,
} from "@/lib/doubts";

// Module level, so reading the clock is not flagged as impure render code.
const now = () => Date.now();

export default function DoubtBoard() {
  const session = useSession();
  const [classLevel] = useClassLevel();
  const [subjectRows, setSubjectRows] = useState<Subject[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const availableSubjects = subjectRows.filter((s) => s.classLevel === classLevel);

  const [subjectId, setSubjectId] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [list, setList] = useState<Doubt[] | null>(() => loadCachedDoubts(session.userId));
  const [busy, setBusy] = useState(false);
  // Optimistic changes sit on top of `list`, so a failure only has to drop them and a background sync cannot undo them.
  const [pending, setPending] = useState<Doubt | null>(null);
  const [deleting, setDeleting] = useState<string[]>([]);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [listError, setListError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setSubjectsLoading(true);
    fetchMocks({ classLevel }, ({ subjects: synced }) => {
      if (!cancelled) setSubjectRows(synced);
    })
      .then(({ subjects: loaded }) => {
        if (!cancelled) setSubjectRows(loaded);
      })
      .finally(() => {
        if (!cancelled) setSubjectsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classLevel]);

  useEffect(() => {
    let cancelled = false;
    const cached = loadCachedDoubts(session.userId);
    if (cached) setList(cached);

    const fetchDoubts = (forceNetwork = false) => {
      loadDoubts(session.userId, {
        forceNetwork,
        onUpdate: (synced) => {
          if (!cancelled) setList(synced);
        },
      })
        .then((data) => {
          if (cancelled) return;
          setList(data);
          setLoadError("");
        })
        .catch((err) => {
          if (!cancelled) setLoadError(err instanceof Error ? err.message : "Could not load doubts.");
        });
    };

    fetchDoubts(false);

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") fetchDoubts(false);
    }, 120_000);
    const onFocus = () => {
      if (document.visibilityState === "visible") fetchDoubts(false);
    };
    window.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("visibilitychange", onFocus);
    };
  }, [session.userId, reload]);

  const activeSubjectId =
    availableSubjects.find((s) => s.id === subjectId)?.id ??
    availableSubjects[0]?.id ??
    "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaved(false);

    if (!activeSubjectId) {
      setError("Please select a subject for your class.");
      return;
    }

    const trimmed = text.trim();
    if (trimmed.length < DOUBT_MIN) {
      setError(`Please write at least ${DOUBT_MIN} characters so a teacher can understand your doubt.`);
      return;
    }

    if (trimmed.length > DOUBT_MAX) {
      setError(`Please keep your doubt under ${DOUBT_MAX} characters.`);
      return;
    }

    setBusy(true);
    setPending({ id: "pending", classLevel, subjectId: activeSubjectId, text: trimmed, createdAt: now(), status: "open" });
    setText("");
    try {
      const updated = await addDoubt(session.userId, {
        classLevel,
        subjectId: activeSubjectId,
        text: trimmed,
      });
      setList(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 4000);
    } catch (err) {
      setText(text);
      setError(`Your doubt was not posted. ${err instanceof ApiError ? err.message : SAVE_UNCONFIRMED}`);
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setConfirmId(null);
    setListError("");
    setDeleting((ids) => [...ids, id]);
    try {
      await removeDoubt(session.userId, id);
      // Drop only this one: the reply to an earlier delete can still list a later one.
      setList((current) => current && current.filter((d) => d.id !== id));
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Please try again.";
      setListError(err instanceof ApiError ? `Your doubt was not deleted. ${reason}` : reason);
    } finally {
      setDeleting((ids) => ids.filter((x) => x !== id));
    }
  }

  const shownDoubts =
    list || pending ? [...(pending ? [pending] : []), ...(list ?? []).filter((d) => !deleting.includes(d.id))] : null;
  const visibleDoubts = shownDoubts ? shownDoubts.filter((d) => !d.classLevel || d.classLevel === classLevel) : null;
  const doubtCount = visibleDoubts ? visibleDoubts.length : 0;

  return (
    <div className="stack" style={{ maxWidth: 760, margin: "0 auto", width: "100%" }}>
      {/* Page Header */}
      <div>
        <h1 style={{ fontSize: "1.9rem", margin: "0 0 0.4rem" }}>Ask a Doubt</h1>
        <p style={{ margin: 0, color: "var(--ink-muted)", lineHeight: 1.5 }}>
          Record academic doubts, review teacher responses, or discuss concepts with your AI Tutor.
        </p>
        <ClassNote classLevel={classLevel} />
        <SyncNotice what="doubts" />
      </div>

      {/* Post a Doubt Card */}
      <form className="card doubt-form" onSubmit={handleSubmit} noValidate>
        <header className="df-head">
          <span className="df-icon" aria-hidden="true">?</span>
          <div>
            <h2 className="df-title">What are you stuck on?</h2>
            <p className="df-sub">Write it once. Your teacher answers it here. Class {classLevel}.</p>
          </div>
        </header>

        <fieldset className="df-group" disabled={busy}>
          <legend>Subject</legend>
          <div className="df-pills" role="radiogroup" aria-label="Subject">
            {availableSubjects.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === activeSubjectId}
                className={`df-pill${s.id === activeSubjectId ? " on" : ""}`}
                onClick={() => {
                  setSubjectId(s.id);
                  setError("");
                }}
              >
                {s.name}
              </button>
            ))}
            {!subjectsLoading && availableSubjects.length === 0 && (
              <p className="muted" role="status">No subjects are configured for Class {classLevel}.</p>
            )}
          </div>
        </fieldset>

        <div className="df-group">
          <label htmlFor="doubt-text" className="df-label">Your doubt</label>
          <div className="df-box">
            <textarea
              id="doubt-text"
              className="df-text"
              rows={5}
              value={text}
              maxLength={DOUBT_MAX}
              placeholder="Write the question, then say where you got stuck."
              onChange={(e) => {
                setText(e.target.value);
                setError("");
                setSaved(false);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby="doubt-help"
              disabled={busy}
            />
            <div className="df-meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (text.trim().length / DOUBT_MIN) * 100)}%` }} className={text.trim().length >= DOUBT_MIN ? "ok" : ""} />
            </div>
          </div>
          <div className="df-under" id="doubt-help">
            <span>{text.trim().length >= DOUBT_MIN ? "Looks good." : `Write at least ${DOUBT_MIN} characters.`}</span>
            <span className="df-count" style={{ color: text.length > DOUBT_MAX - 30 ? "var(--orange)" : undefined }}>{text.length} / {DOUBT_MAX}</span>
          </div>
          <div className="df-starters" aria-label="Ways to start">
            {["I do not understand why ", "Please check my steps: ", "How do I solve: "].map((t) => (
              <button key={t} type="button" className="df-chip" onClick={() => setText((cur) => (cur ? cur : t).slice(0, DOUBT_MAX))} disabled={busy || text.length > 0}>
                {t.trim().replace(/:$/, "")}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="df-msg bad" role="alert">{error}</p>}
        {saved && <p className="df-msg good" role="status">Saved. Your doubt is in the list below.</p>}

        <div className="df-actions">
          <button type="submit" className="btn btn-primary df-post" disabled={busy || text.trim().length === 0}>
            {busy ? "Posting..." : "Post doubt"}
          </button>
          {text.trim().length >= DOUBT_MIN && (
            <Link href={`/student/ai-chat?q=${encodeURIComponent(text.trim())}`} className="btn btn-ghost df-ai">
              Ask AI first
            </Link>
          )}
        </div>
      </form>

      {/* Doubts List Section */}
      <section style={{ marginTop: "1rem" }} aria-label="Your Doubts">
        <div className="row-between" style={{ marginBottom: "0.75rem" }}>
          <h2 style={{ fontSize: "1.3rem", margin: 0 }}>
            Your Doubts{visibleDoubts ? ` (${doubtCount})` : ""}
          </h2>
          {doubtCount > 0 && (
            <span className="muted" style={{ fontSize: "0.85rem" }}>
              {visibleDoubts?.filter((d) => d.status === "answered" || d.status === "resolved").length} answered
            </span>
          )}
        </div>

        {listError && <p className="df-msg bad" role="alert">{listError}</p>}

        {visibleDoubts === null && loadError ? (
          <p className="notice" role="alert">
            {loadError}{" "}
            <button type="button" className="btn btn-ghost small" onClick={() => { setLoadError(""); setReload((n) => n + 1); }}>
              Try again
            </button>
          </p>
        ) : visibleDoubts === null ? (
          <div className="skeleton" style={{ height: 100 }} aria-busy="true" />
        ) : visibleDoubts.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: "2rem 1.5rem", color: "var(--ink-muted)" }}>
            <p style={{ margin: 0, fontSize: "0.95rem" }}>
              No doubts recorded yet. Post one whenever you get stuck!
            </p>
          </div>
        ) : (
          <ul className="doubt-list">
            {visibleDoubts.map((d) => {
              const subj = subjectById(d.subjectId);
              const isAnswered = (d.status === "answered" || d.status === "resolved") && Boolean(d.answer);
              const isDiscarded = d.status === "discarded";
              const formattedDate = new Date(d.createdAt).toLocaleDateString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <li key={d.id} className="card doubt-card">
                  {/* Doubt Header */}
                  <div className="doubt-header-row">
                    <div className="doubt-badges">
                      <span className="chip">{subj?.name ?? "Subject"}</span>
                      <span className={`badge ${isAnswered ? "badge-answered" : isDiscarded ? "badge-discarded" : "badge-open"}`}>
                        {d === pending ? "Posting..." : isAnswered ? "Answered" : isDiscarded ? "Discarded" : "Open"}
                      </span>
                    </div>
                    <span className="muted" style={{ fontSize: "0.82rem" }}>
                      {formattedDate}
                    </span>
                  </div>

                  {/* Doubt Content */}
                  <p className="doubt-body-text">
                    {d.text}
                  </p>

                  {/* Teacher's Answer Box */}
                  {isAnswered && (
                    <div className="teacher-response-box">
                      <div className="teacher-response-header">
                        <span>Teacher&apos;s Answer</span>
                        {d.answeredAt && (
                          <span className="muted" style={{ fontSize: "0.78rem" }}>
                            {new Date(d.answeredAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                          </span>
                        )}
                      </div>
                      <p className="teacher-response-text">{d.answer}</p>
                    </div>
                  )}

                  {/* Discarded Notice */}
                  {isDiscarded && (
                    <div className="teacher-response-box" style={{ background: "var(--surface-sunken)", opacity: 0.85 }}>
                      <div className="teacher-response-header">
                        <span style={{ color: "var(--ink-muted)" }}>Teacher Notice (Discarded)</span>
                      </div>
                      <p className="teacher-response-text" style={{ fontStyle: "italic", color: "var(--ink-muted)" }}>
                        {d.answer || "This doubt was discarded as invalid or spam."}
                      </p>
                    </div>
                  )}

                  {/* Action Bar */}
                  {d !== pending && (
                  <div className="doubt-footer-row">
                    <Link
                      href={`/student/ai-chat?q=${encodeURIComponent(d.text)}`}
                      className="doubt-link-btn"
                    >
                      Discuss with AI Tutor →
                    </Link>

                    <button
                      type="button"
                      className="btn btn-ghost small"
                      onClick={() => setConfirmId(d.id)}
                      disabled={busy}
                      title="Delete this doubt"
                    >
                      Delete
                    </button>
                  </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirmId && (
        <ConfirmDialog
          title="Delete this doubt?"
          confirmLabel="Delete"
          tone="danger"
          onConfirm={() => handleDelete(confirmId)}
          onCancel={() => setConfirmId(null)}
        >
          <p>The question and any answer to it are removed. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
