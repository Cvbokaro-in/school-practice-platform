"use client";

import { useEffect, useState } from "react";
import { SUBJECTS_BY_CLASS } from "@/lib/subjects";
import { deletePractice, fetchPracticePapers, uploadPractice, type PracticePaper } from "@/lib/practicePyq";

/** Teacher and admin screen: upload a question PDF and an answer PDF; the AI pairs each question with its answer by number. */
export default function PracticePyqManager() {
  const [papers, setPapers] = useState<PracticePaper[] | null>(null);
  const [title, setTitle] = useState("");
  const [classLevel, setClassLevel] = useState<10 | 12>(10);
  const [subjectId, setSubjectId] = useState(SUBJECTS_BY_CLASS[10][0].slug);
  const [year, setYear] = useState(new Date().getFullYear() - 1);
  const [question, setQuestion] = useState<File | null>(null);
  const [answer, setAnswer] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const reload = () => fetchPracticePapers().then(setPapers, () => setPapers([]));
  useEffect(() => { reload(); }, []);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!question || !answer) return setError("Choose both PDFs: the question paper and the answer key.");
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await uploadPractice({ title, classLevel, subjectId, year, question, answer });
      setMsg(`Added. The AI found ${r?.paper.questionCount ?? 0} questions and paired each with its answer.`);
      setTitle(""); setQuestion(null); setAnswer(null);
      (e.target as HTMLFormElement).reset();
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: PracticePaper) {
    if (!confirm(`Delete "${p.title}"? Students will no longer see it.`)) return;
    try { await deletePractice(p.id); reload(); } catch (err) { setError(err instanceof Error ? err.message : "Could not delete."); }
  }

  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <form className="card stack" style={{ gap: "0.8rem" }} onSubmit={upload}>
        <h2 style={{ margin: 0 }}>Add a practice paper</h2>
        <p className="muted" style={{ margin: 0 }}>Upload the question paper and its answer key as PDFs (up to 4 MB each). The AI matches every question to its answer by number.</p>
        <input required placeholder="Title, e.g. Maths Class 10 2024 Set 1" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        <div className="row" style={{ gap: "0.6rem", flexWrap: "wrap" }}>
          <select aria-label="Class" value={classLevel} onChange={(e) => { const c = Number(e.target.value) as 10 | 12; setClassLevel(c); setSubjectId(SUBJECTS_BY_CLASS[c][0].slug); }}>
            <option value={10}>Class 10</option>
            <option value={12}>Class 12</option>
          </select>
          <select aria-label="Subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            {SUBJECTS_BY_CLASS[classLevel].map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
          </select>
          <input aria-label="Year" type="number" min={2000} max={new Date().getFullYear() + 1} value={year} onChange={(e) => setYear(Number(e.target.value))} style={{ width: 110 }} />
        </div>
        <label>Question paper (PDF)<input type="file" accept="application/pdf" onChange={(e) => setQuestion(e.target.files?.[0] ?? null)} /></label>
        <label>Answer key (PDF)<input type="file" accept="application/pdf" onChange={(e) => setAnswer(e.target.files?.[0] ?? null)} /></label>
        {error && <p className="notice" role="alert">{error}</p>}
        {msg && <p className="notice" role="status">{msg}</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? "Reading the PDFs, this can take a minute..." : "Upload and read with AI"}</button>
      </form>

      <section className="stack" style={{ gap: "0.6rem" }}>
        <h2 style={{ margin: 0 }}>Added papers</h2>
        {papers === null ? <div className="skeleton" style={{ height: 80 }} /> : papers.length === 0 ? <p className="muted">None yet.</p> : (
          <ul className="stack" style={{ gap: "0.6rem", listStyle: "none", padding: 0 }}>
            {papers.map((p) => (
              <li key={p.id} className="card row-between" style={{ alignItems: "center" }}>
                <div>
                  <strong>{p.title}</strong>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>Class {p.classLevel} • {p.subject} • {p.year} • {p.questionCount} questions</div>
                </div>
                <button type="button" className="btn btn-ghost" onClick={() => remove(p)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
