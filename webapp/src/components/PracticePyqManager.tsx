"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";
import Select from "@/components/ui/Select";
import SkeletonList from "@/components/SkeletonList";
import { SAVE_UNCONFIRMED } from "@/lib/apiAuth";
import { SUBJECTS_BY_CLASS } from "@/lib/subjects";
import { deletePractice, fetchPracticePapers, uploadPractice, type PracticePaper, PAPER_ACCEPT, paperMime } from "@/lib/practicePyq";
import "@/styles/practice-upload.css";

const MAX_BYTES = 4 * 1024 * 1024; // the server's limit per file

/** One large target for a paper file: click it or drop a file on it. */
function FileDrop({ step, label, file, disabled, onFile, onError }: {
  step: number;
  label: string;
  file: File | null;
  disabled: boolean;
  onFile: (f: File | null) => void;
  onError: (message: string) => void;
}) {
  const [over, setOver] = useState(false);

  function take(f: File | undefined) {
    if (!f || disabled) return;
    if (!paperMime(f.name)) return onError(`${f.name} cannot be read. Use PDF, Word (.docx), text (.txt), PNG, JPG or WEBP.`);
    if (f.size > MAX_BYTES && !paperMime(f.name).startsWith("image/")) return onError(`${f.name} is ${(f.size / 1048576).toFixed(1)} MB. Each file must be under 4 MB.`);
    onError("");
    onFile(f);
  }

  return (
    <label
      className={`pu-drop${over ? " over" : ""}${file ? " done" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
    >
      <input
        className="sr-only"
        type="file"
        accept={PAPER_ACCEPT}
        disabled={disabled}
        onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }}
      />
      <span className="pu-step" aria-hidden="true">{file ? <Icon name="check" size={18} /> : step}</span>
      <b>{label}</b>
      <span className="pu-file">{file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB` : "Drop a PDF, Word, text or photo here, or click to choose"}</span>
      {file && <span className="muted pu-hint">Click or drop to replace</span>}
    </label>
  );
}

/** Teacher and admin screen: upload a question paper and an answer key; the AI pairs each question with its answer by number. */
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
  const [listError, setListError] = useState("");
  const [removing, setRemoving] = useState<string[]>([]); // hidden while the delete is on its way

  const reload = () =>
    fetchPracticePapers().then(
      (list) => { setPapers(list); setListError(""); },
      (err) => setListError(err instanceof Error ? err.message : "Could not load the papers."),
    );
  useEffect(() => { reload(); }, []);

  const subject = SUBJECTS_BY_CLASS[classLevel].find((s) => s.slug === subjectId)?.name ?? "";
  const autoTitle = `${subject} Class ${classLevel} ${year}`;

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!question || !answer) return;
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await uploadPractice({ title: title.trim() || autoTitle, classLevel, subjectId, year, question, answer });
      setMsg(`Added. The AI found ${r?.paper.questionCount ?? 0} questions and paired each with its answer.`);
      setTitle(""); setQuestion(null); setAnswer(null);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: PracticePaper) {
    if (!confirm(`Delete "${p.title}"? Students will no longer see it.`)) return;
    setListError("");
    setRemoving((ids) => [...ids, p.id]);
    try {
      if (!(await deletePractice(p.id))) throw new Error(SAVE_UNCONFIRMED);
      setPapers((list) => list?.filter((x) => x.id !== p.id) ?? null);
    } catch (err) {
      setListError(`"${p.title}" was not deleted. ${err instanceof Error ? err.message : "Please try again."}`);
    } finally {
      setRemoving((ids) => ids.filter((x) => x !== p.id));
    }
  }

  const shown = papers?.filter((p) => !removing.includes(p.id)) ?? null;

  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <form className="card stack" style={{ gap: "1rem" }} onSubmit={upload}>
        <h2 style={{ margin: 0 }}>Add a practice paper</h2>

        <div className="pu-drops">
          <FileDrop step={1} label="Question paper" file={question} disabled={busy} onFile={setQuestion} onError={setError} />
          <FileDrop step={2} label="Answer key" file={answer} disabled={busy} onFile={setAnswer} onError={setError} />
        </div>

        <div className="pu-fields">
          <label className="field">
            <span>Class</span>
            <Select className="input" aria-label="Class" value={classLevel} onChange={(e) => { const c = Number(e.target.value) as 10 | 12; setClassLevel(c); setSubjectId(SUBJECTS_BY_CLASS[c][0].slug); }}>
              <option value={10}>Class 10</option>
              <option value={12}>Class 12</option>
            </Select>
          </label>
          <label className="field">
            <span>Subject</span>
            <Select className="input" aria-label="Subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              {SUBJECTS_BY_CLASS[classLevel].map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
            </Select>
          </label>
          <label className="field">
            <span>Year</span>
            <input className="input" type="number" required min={2000} max={new Date().getFullYear() + 1} value={year} onChange={(e) => setYear(Number(e.target.value))} />
          </label>
          <label className="field pu-title">
            <span>Title (optional)</span>
            <input className="input" placeholder={autoTitle} value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} />
          </label>
        </div>

        {error && <p className="notice" role="alert">{error}</p>}
        {msg && <p className="notice" role="status">{msg}</p>}
        <button className="btn btn-primary" disabled={busy || !question || !answer}>
          {busy ? "Reading the files, this can take a minute..." : !question || !answer ? "Add both files to upload" : "Upload and read with AI"}
        </button>
      </form>

      <section className="stack" style={{ gap: "0.6rem" }}>
        <h2 style={{ margin: 0 }}>Added papers</h2>
        {listError && (
          <p className="notice" role="alert">
            {listError} <button type="button" className="btn btn-ghost small" onClick={() => { setListError(""); reload(); }}>Reload list</button>
          </p>
        )}
        {shown === null ? (!listError && <SkeletonList height={80} label="Loading papers" />) : shown.length === 0 ? <p className="muted">None yet.</p> : (
          <ul className="stack" style={{ gap: "0.6rem", listStyle: "none", padding: 0 }}>
            {shown.map((p) => (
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
