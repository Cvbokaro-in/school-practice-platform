"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import MathText from "@/components/MathText";
import {
  clearDraft, fetchPracticeDetail, loadDraft, saveDraft, submitPractice,
  type PracticeDetail, type PracticeResult,
} from "@/lib/practicePyq";

const MAX_CHARS = 3000;

export default function PracticeAttempt() {
  const { id } = useParams<{ id: string }>();
  const [paper, setPaper] = useState<PracticeDetail | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draftFull, setDraftFull] = useState(false);
  const loaded = useRef(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setAnswers(loadDraft(id));
    loaded.current = true;
    fetchPracticeDetail(id).then((p) => setPaper(p), (e: unknown) => setError(e instanceof Error ? e.message : "Could not open this paper."));
  }, [id, reload]);

  // Every change goes to the cookie, so a refresh or a closed tab keeps the unsaved answers.
  useEffect(() => {
    if (!loaded.current || result) return;
    const t = setTimeout(() => setDraftFull(!saveDraft(id, answers)), 400);
    return () => clearTimeout(t);
  }, [answers, id, result]);

  async function handIn() {
    if (!paper) return;
    const blank = paper.questions.filter((q) => !answers[q.number]?.trim()).length;
    if (blank && !confirm(`${blank} ${blank === 1 ? "question is" : "questions are"} blank and will score 0. Hand in anyway?`)) return;
    setBusy(true);
    setError("");
    try {
      const r = await submitPractice(id, answers);
      if (!r) throw new Error("The server did not answer. Your answers are still saved here, so try again.");
      clearDraft(id);
      setResult(r);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mark the paper. Your answers are still saved here.");
    } finally {
      setBusy(false);
    }
  }

  if (!paper) {
    return error ? (
      <p className="notice" role="alert">
        {error}{" "}
        <button type="button" className="btn btn-ghost small" onClick={() => { setError(""); setReload((n) => n + 1); }}>Try again</button>
      </p>
    ) : (
      <div className="skeleton" style={{ height: 260 }} aria-busy="true" />
    );
  }

  return (
    <div className="stack" style={{ gap: "1.25rem" }}>
      <div>
        <p style={{ margin: 0 }}><Link href="/student/pyqs/practice">← Practice papers</Link></p>
        <h1 style={{ fontSize: "1.6rem" }}>{paper.title}</h1>
        <p className="muted" style={{ margin: 0 }}>{paper.subject} • {paper.year} • Class {paper.classLevel}</p>
        {paper.questionUrl && <p><a href={paper.questionUrl} target="_blank" rel="noreferrer" className="btn btn-ghost">Open the question paper PDF</a></p>}
      </div>

      {error && <p className="notice" role="alert">{error}</p>}

      {result && (
        <section className="card" aria-live="polite">
          <h2 style={{ margin: 0 }}>Your score: {result.score} / {result.total}</h2>
          <p className="muted">{Math.round((result.score / Math.max(1, result.total)) * 100)}%. Read the tip under each question to know what to revise.</p>
        </section>
      )}

      <ol className="stack" style={{ gap: "0.9rem", listStyle: "none", padding: 0 }}>
        {paper.questions.map((q) => {
          const r = result?.results.find((x) => x.number === q.number);
          return (
            <li key={q.number} className="card stack" style={{ gap: "0.6rem" }}>
              <div className="row-between">
                <strong>Q{q.number}</strong>
                <span className="tag">{r ? `${r.awarded} / ${r.marks}` : `${q.marks} ${q.marks === 1 ? "mark" : "marks"}`}</span>
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}><MathText text={q.text} /></div>
              <textarea
                rows={4}
                maxLength={MAX_CHARS}
                value={answers[q.number] ?? ""}
                disabled={!!result}
                aria-label={`Your answer to question ${q.number}`}
                placeholder="Write your answer here"
                onChange={(e) => setAnswers((a) => ({ ...a, [q.number]: e.target.value }))}
              />
              {r && (
                <div className="notice">
                  <p style={{ margin: 0 }}>{r.feedback}</p>
                  {r.recommendation && <p style={{ margin: "0.3rem 0 0" }}><strong>Revise:</strong> {r.recommendation}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {!result && (
        <div className="stack" style={{ gap: "0.5rem" }}>
          {draftFull && <p className="notice" role="status">Your answers are getting long. The last part may not survive a refresh, so hand in soon.</p>}
          <p className="muted" role="status" style={{ margin: 0 }}>Unsaved answers are kept in your browser, so a refresh will not lose them.</p>
          <button type="button" className="btn btn-primary" onClick={handIn} disabled={busy}>{busy ? "Marking your paper..." : "Hand in the whole paper"}</button>
        </div>
      )}
    </div>
  );
}
