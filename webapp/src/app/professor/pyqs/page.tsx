"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import CardDoodle from "@/components/CardDoodle";
import { useClassChoice, useTeacherSubject } from "@/components/teacher/teacher";
import { SUBJECTS_BY_CLASS } from "@/lib/subjects";
import {
  deletePaper,
  fetchPapers,
  getCachedPapers,
  uploadPaper,
  type Paper,
} from "@/lib/papers";
import Select from "@/components/ui/Select";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import SkeletonList from "@/components/SkeletonList";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 15 }, (_, idx) => CURRENT_YEAR - idx);

export default function TeacherPyqUploadPage() {
  const { sel } = useClassChoice();
  const teacherSubject = useTeacherSubject();
  const basePrefix = "/professor";

  const [classLevel, setClassLevel] = useState<10 | 12>(() =>
    sel.startsWith("12") ? 12 : 10
  );

  const classSubjects = useMemo(
    () => SUBJECTS_BY_CLASS[classLevel],
    [classLevel]
  );

  const defaultSubject = useMemo(() => {
    const t = teacherSubject.toLowerCase();
    const matched = classSubjects.find(
      (s) =>
        s.name.toLowerCase().includes(t) ||
        t.includes(s.name.toLowerCase()) ||
        s.slug === t
    );
    return matched ?? classSubjects[0];
  }, [classSubjects, teacherSubject]);

  const [subjectSlug, setSubjectSlug] = useState<string>(
    () => defaultSubject?.slug ?? "maths"
  );
  const [year, setYear] = useState<number>(CURRENT_YEAR);
  const [title, setTitle] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [papers, setPapers] = useState<Paper[]>(() => getCachedPapers() ?? []);
  const [loadingList, setLoadingList] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [deleteCandidate, setDeleteCandidate] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentSubject = useMemo(
    () => classSubjects.find((s) => s.slug === subjectSlug) ?? classSubjects[0],
    [classSubjects, subjectSlug]
  );

  useEffect(() => {
    const valid = classSubjects.find((s) => s.slug === subjectSlug);
    const next = valid ?? defaultSubject ?? classSubjects[0];
    if (next && next.slug !== subjectSlug) {
      setSubjectSlug(next.slug);
    }
  }, [classLevel, classSubjects, defaultSubject, subjectSlug]);

  const loadPapersList = useCallback(async (forceNetwork = false) => {
    setLoadingList(true);
    try {
      const list = await fetchPapers(
        (synced) => setPapers(synced),
        { forceNetwork }
      );
      setPapers(list);
      setListFailed(false);
    } catch {
      setListFailed(true); // cached papers stay visible
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadPapersList(false);
  }, [loadPapersList]);

  async function handleUploadPyq(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!pdfFile) {
      setError("Please select a PDF file (.pdf) to upload.");
      return;
    }

    const subj = currentSubject ?? classSubjects[0];
    const finalTitle =
      title.trim() || `CBSE Class ${classLevel} ${subj?.name ?? "Subject"} (${year})`;

    setSubmitting(true);
    try {
      const created = await uploadPaper({
        title: finalTitle,
        classLevel,
        subjectSlug: subj?.slug ?? subjectSlug,
        subjectName: subj?.name,
        year,
        file: pdfFile,
      });

      setSuccess(`Uploaded "${created.title}" — now live for Class ${classLevel} and visible in Storage Audit.`);
      setTitle("");
      setPdfFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await loadPapersList(true);
    } catch (err: any) {
      setError(err?.message || "Could not upload PYQ paper PDF.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeletePyq(id: string) {
    await deletePaper(id);
    setPapers((prev) => prev.filter((p) => p.id !== id));
  }

  const q = search.trim().toLowerCase();
  const classPapers = useMemo(
    () =>
      papers.filter(
        (p) =>
          p.classLevel === classLevel &&
          (!q || `${p.title} ${p.subject} ${p.year}`.toLowerCase().includes(q))
      ),
    [papers, classLevel, q]
  );

  return (
    <div className="tch-sub-stack">
      {/* Switcher Bar between Mock Upload, Revision Sheet Upload, and PYQ Upload */}
      <div className="row" style={{ gap: "0.5rem", marginBottom: "0.25rem", flexWrap: "wrap" }}>
        <Link href={`${basePrefix}/mock`} className="tch-chip" aria-pressed="false">
          <Icon name="upload" size={16} />
          <span>Mock Test Upload</span>
        </Link>
        <Link href={`${basePrefix}/revision`} className="tch-chip" aria-pressed="false">
          <Icon name="revision" size={16} />
          <span>Revision Sheet Upload</span>
        </Link>
        <span
          className="tch-chip"
          aria-pressed="true"
          style={{ cursor: "default", pointerEvents: "none" }}
        >
          <Icon name="questions" size={16} />
          <span>PYQ Paper Upload</span>
        </span>
      </div>

      {/* Upload PYQ PDF to Supabase Bucket PYQS */}
      <section className="card tinted a-sand has-doodle tch-block">
        <CardDoodle name="book" />
        <div className="tch-block-head">
          <span className="offer-ico">
            <Icon name="questions" size={22} />
          </span>
          <div>
            <h2>Add PYQ Paper (PDF)</h2>
            <p className="muted tch-lead">
              Upload a previous-year board question paper PDF that{" "}
              <strong>every student in Class {classLevel}</strong> can open. It is also tracked in Admin Storage Audit.
            </p>
          </div>
        </div>

        <form onSubmit={handleUploadPyq} className="stack" style={{ gap: "1rem" }}>
          <div className="tch-slot">
            <label className="tch-label" style={{ marginTop: 0 }}>
              1. Class
            </label>
            <div
              className="row"
              role="radiogroup"
              aria-label="PYQ Target Class"
              style={{ gap: "0.65rem", flexWrap: "wrap", marginTop: "0.4rem" }}
            >
              {([10, 12] as const).map((cls) => (
                <button
                  key={cls}
                  type="button"
                  className="tch-chip"
                  aria-pressed={classLevel === cls}
                  onClick={() => setClassLevel(cls)}
                >
                  <span>Class {cls}</span>
                  <small className="tch-chip-count">All students</small>
                </button>
              ))}
            </div>
          </div>

          <div className="tch-slot">
            <label className="tch-label" style={{ marginTop: 0 }}>
              2. Paper details
            </label>

            <div className="tch-up" style={{ marginTop: "0.4rem" }}>
              <div>
                <label className="tch-label" htmlFor="pyq-subject">
                  Subject
                </label>
                <Select
                  id="pyq-subject"
                  className="tch-input"
                  value={currentSubject?.slug ?? subjectSlug}
                  onChange={(e) => setSubjectSlug(e.target.value)}
                >
                  {classSubjects.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name} ({s.group})
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="tch-label" htmlFor="pyq-year">
                  Exam Year
                </label>
                <Select
                  id="pyq-year"
                  className="tch-input"
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value) || CURRENT_YEAR)}
                >
                  {YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div style={{ marginTop: "0.5rem" }}>
              <label className="tch-label" htmlFor="pyq-title">
                Paper Title <span className="muted">(optional, auto-fills from subject and year)</span>
              </label>
              <input
                id="pyq-title"
                type="text"
                className="tch-input"
                maxLength={180}
                placeholder={`e.g., CBSE Class ${classLevel} ${currentSubject?.name ?? "Subject"} ${year} (Set 1)`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <div className="tch-upload-box">
            <label className="tch-label" htmlFor="up-pyq-pdf" style={{ marginTop: 0 }}>
              3. Question Paper PDF
            </label>
            <input
              ref={fileInputRef}
              id="up-pyq-pdf"
              className="tch-file"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => {
                setPdfFile(e.target.files?.[0] ?? null);
                setError(null);
              }}
            />
            {pdfFile && (
              <small className="tch-tag ok">
                Selected PDF: {pdfFile.name} ({Math.max(1, Math.round(pdfFile.size / 1024))} KB)
              </small>
            )}
          </div>

          {error && (
            <div
              className="card"
              role="alert"
              style={{
                borderColor: "var(--copper)",
                background: "color-mix(in srgb, var(--copper) 10%, var(--surface))",
                padding: "0.85rem 1rem",
              }}
            >
              <strong style={{ color: "var(--copper)" }}>{error}</strong>
            </div>
          )}

          {success && (
            <div className="tch-answer" role="status">
              <strong>{success}</strong>
            </div>
          )}

          <div className="row-between" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
            <span className="muted" style={{ fontSize: "0.9rem" }}>
              Target: <strong>Class {classLevel}</strong> ·{" "}
              <strong>{currentSubject?.name ?? "Subject"}</strong> · <strong>{year}</strong>
            </span>
            <button
              type="submit"
              className="btn btn-primary tch-send"
              style={{ marginTop: 0 }}
              disabled={submitting}
            >
              {submitting ? "Uploading PYQ Paper..." : `Upload PYQ Paper for Class ${classLevel}`}
            </button>
          </div>
        </form>

        {/* List of PYQ Papers for Selected Class */}
        <div style={{ marginTop: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--line)" }}>
          <div className="row-between" style={{ gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.65rem" }}>
            <h3 style={{ margin: 0, fontSize: "1.05rem" }}>
              PYQ Papers for Class {classLevel} ({classPapers.length})
            </h3>
            <button
              type="button"
              className="btn btn-ghost small"
              disabled={loadingList}
              onClick={() => void loadPapersList(true)}
            >
              {loadingList ? "Refreshing..." : "Refresh list"}
            </button>
          </div>

          <input
            type="search"
            className="tch-input"
            placeholder="Filter papers by title, subject, or year..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ marginBottom: "0.75rem" }}
          />

          {loadingList && classPapers.length === 0 ? (
            <SkeletonList label="Loading PYQ papers" />
          ) : classPapers.length === 0 ? (
            <p className="muted" style={{ margin: "0.5rem 0" }} role={listFailed ? "alert" : undefined}>
              {listFailed
                ? "Could not load the papers. Press Refresh list to try again."
                : `No PYQ papers found for Class ${classLevel}. Upload one above to get started.`}
            </p>
          ) : (
            <ul className="tch-list">
              {classPapers.map((p) => (
                <li key={p.id} className="tch-item">
                  <div>
                    <strong>{p.title}</strong>
                    <span className="tch-class">
                      Class {p.classLevel} · {p.subject} · {p.year}
                    </span>
                  </div>
                  <div className="tch-actions">
                    <Link
                      href={`/student/pyqs/view?id=${encodeURIComponent(p.id)}`}
                      className="btn btn-ghost"
                      style={{ textDecoration: "none" }}
                    >
                      View PDF
                    </Link>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ color: "var(--copper)" }}
                      onClick={() => setDeleteCandidate({ id: p.id, title: p.title })}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {deleteCandidate && (
        <ConfirmDialog
          tone="danger"
          title="Delete this PYQ paper?"
          confirmLabel="Delete"
          busyLabel="Deleting..."
          busy={deleting}
          onCancel={() => {
            setDeleteCandidate(null);
            setDeleteError("");
          }}
          onConfirm={async () => {
            setDeleting(true);
            try {
              await handleDeletePyq(deleteCandidate.id);
              setDeleteCandidate(null);
              setDeleteError("");
            } catch (err) {
              setDeleteError(
                err instanceof Error
                  ? err.message
                  : "It could not be deleted. Please try again."
              );
            } finally {
              setDeleting(false);
            }
          }}
        >
          <p>
            <strong>{deleteCandidate.title}</strong> will be removed from storage and for all students. This cannot be undone.
          </p>
          {deleteError && (
            <p className="error" role="alert">
              {deleteError}
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
