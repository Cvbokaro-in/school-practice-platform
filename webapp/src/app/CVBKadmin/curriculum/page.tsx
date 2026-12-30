"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getAccessToken } from "@/lib/apiAuth";
import { getCached, invalidateClientCache, swrFetch } from "@/lib/clientCache";
import { useAdminClass } from "@/components/admin/AdminShell";
import Icon from "@/components/Icon";
import Select from "@/components/ui/Select";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import SkeletonList from "@/components/SkeletonList";

type ChapterRecord = {
  id: string;
  subject_id: string;
  subject_code: string;
  subject_name: string;
  class_level: 10 | 12;
  chapter_number: number;
  chapter_title: string;
  keywords: string[];
  questionCount?: number;
};

type SubjectGroup = {
  id: string;
  subject_code: string;
  subject_name: string;
  class_level: 10 | 12;
  chapters: ChapterRecord[];
};

const SUBJECT_TABS = [
  { id: "maths", label: "Maths" },
  { id: "science", label: "Science" },
  { id: "social-science", label: "Social Science" },
  { id: "hindi", label: "Hindi" },
  { id: "english", label: "English" },
  { id: "ai", label: "AI" },
  { id: "history", label: "History" },
  { id: "geography", label: "Geography" },
  { id: "political-science", label: "Political Science" },
  { id: "economics", label: "Economics" },
  { id: "sanskrit", label: "Sanskrit" },
  { id: "computer-science", label: "Computer Science" },
  { id: "accountancy", label: "Accountancy" },
  { id: "business-studies", label: "Business Studies" },
  { id: "psychology", label: "Psychology" },
  { id: "sociology", label: "Sociology" },
  { id: "physical-education", label: "Physical Education" },
] as const;

type SubjectTabId = (typeof SUBJECT_TABS)[number]["id"];

/** Subjects CBSE teaches in only one of the two classes. */
const ONLY_IN: Partial<Record<SubjectTabId, 10 | 12>> = {
  "social-science": 10,
  ai: 10,
  "computer-science": 12,
  accountancy: 12,
  "business-studies": 12,
  psychology: 12,
  sociology: 12,
  "physical-education": 12,
};

function matchesSubjectTab(group: SubjectGroup, tab: SubjectTabId): boolean {
  const code = group.subject_code.toLowerCase();
  const name = group.subject_name.toLowerCase();
  if (tab === "maths") {
    return code === "maths" || name.includes("math");
  }
  if (tab === "science") {
    return (
      code === "science" ||
      code === "physics" ||
      code === "chemistry" ||
      code === "biology" ||
      name.includes("science") ||
      name.includes("physics") ||
      name.includes("chemistry")
    );
  }
  if (tab === "social-science") {
    return code === "social-science" || name.includes("social");
  }
  if (tab === "hindi") {
    return code === "hindi" || name.includes("hindi");
  }
  if (tab === "english") {
    return code === "english" || name.includes("english");
  }
  if (tab === "ai") {
    return code === "ai" || name.includes("artificial intelligence") || name === "ai";
  }
  const label = SUBJECT_TABS.find((t) => t.id === tab)?.label.toLowerCase() ?? tab;
  return code === tab || name.includes(label);
}

export default function AdminCurriculumPage() {
  const { classFilter, setClassFilter } = useAdminClass();
  const activeClass: 10 | 12 = classFilter === "12" ? 12 : 10;

  const [pickedTab, setActiveSubjectTab] = useState<SubjectTabId>("maths");
  const [subjects, setSubjects] = useState<SubjectGroup[]>(() => getCached<SubjectGroup[]>("admin:curriculum") ?? []);
  const [loading, setLoading] = useState<boolean>(() => !getCached<SubjectGroup[]>("admin:curriculum"));
  const [busyId, setBusyId] = useState<string>("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Inline editing state by chapter ID
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    chapterNumber: number;
    chapterTitle: string;
    keywordsText: string;
  }>({ chapterNumber: 1, chapterTitle: "", keywordsText: "" });

  // Add Chapter Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newChapter, setNewChapter] = useState<{
    classLevel: 10 | 12;
    subjectCode: string;
    subjectName: string;
    chapterNumber: number;
    chapterTitle: string;
    keywordsText: string;
  }>({
    classLevel: 10,
    subjectCode: "maths",
    subjectName: "Maths",
    chapterNumber: 1,
    chapterTitle: "",
    keywordsText: "",
  });

  // Delete Chapter confirmation state
  const [deleteTarget, setDeleteTarget] = useState<ChapterRecord | null>(null);

  const loadCurriculum = useCallback(async (forceNetwork = false) => {
    const cached = getCached<SubjectGroup[]>("admin:curriculum");
    if (cached && !forceNetwork) {
      setSubjects(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");
    try {
      if (forceNetwork) invalidateClientCache("admin:curriculum");
      const list = await swrFetch<SubjectGroup[]>(
        "admin:curriculum",
        async () => {
          const token = await getAccessToken();
          const res = await fetch("/api/admin/curriculum", {
            credentials: "same-origin",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
          const json = (await res.json().catch(() => ({}))) as {
            subjects?: SubjectGroup[];
            error?: string;
          };
          if (!res.ok) {
            throw new Error(json.error ?? "Failed to load curriculum.");
          }
          return json.subjects ?? [];
        },
        {
          ttlMs: 180 * 1000,
          staleTtlMs: 30 * 60 * 1000,
          forceNetwork,
          onUpdate: (synced) => {
            setSubjects(synced);
            setLoading(false);
          },
        }
      );
      setSubjects(list);
    } catch (e) {
      if (!cached) {
        setError(e instanceof Error ? e.message : "Failed to load curriculum.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCurriculum();
  }, [loadCurriculum]);

  // This class's subjects, plus any other that already has chapters.
  const tabs = SUBJECT_TABS.map((tab) => ({
    ...tab,
    count: subjects
      .filter((g) => g.class_level === activeClass && matchesSubjectTab(g, tab.id))
      .reduce((acc, g) => acc + g.chapters.length, 0),
  })).filter((tab) => tab.count > 0 || (ONLY_IN[tab.id] ?? activeClass) === activeClass);
  const activeSubjectTab = tabs.some((t) => t.id === pickedTab) ? pickedTab : tabs[0].id;

  const activeGroups = useMemo(() => {
    return subjects.filter(
      (g) =>
        g.class_level === activeClass &&
        matchesSubjectTab(g, activeSubjectTab)
    );
  }, [subjects, activeClass, activeSubjectTab]);

  const activeChapters = useMemo(() => {
    return activeGroups
      .flatMap((g) => g.chapters)
      .sort((a, b) => a.chapter_number - b.chapter_number);
  }, [activeGroups]);

  function openAddChapterModal() {
    const tabMeta =
      SUBJECT_TABS.find((t) => t.id === activeSubjectTab) ?? SUBJECT_TABS[0];
    const defaultGroup = activeGroups[0];
    const nextOrder = activeChapters.length + 1;
    setNewChapter({
      classLevel: activeClass,
      subjectCode: defaultGroup?.subject_code ?? tabMeta.id,
      subjectName: defaultGroup?.subject_name ?? tabMeta.label,
      chapterNumber: nextOrder,
      chapterTitle: "",
      keywordsText: "",
    });
    setShowAddModal(true);
  }

  async function handleCreateChapter(e: React.FormEvent) {
    e.preventDefault();
    if (!newChapter.chapterTitle.trim()) {
      setError("Please enter a chapter title.");
      return;
    }
    setBusyId("create");
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const keywords = newChapter.keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);

      const res = await fetch("/api/admin/curriculum", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          class_level: newChapter.classLevel,
          subject_code: newChapter.subjectCode,
          subject_name: newChapter.subjectName,
          chapter_number: newChapter.chapterNumber,
          chapter_title: newChapter.chapterTitle.trim(),
          keywords,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        subjects?: SubjectGroup[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Could not add chapter.");
      }
      if (json.subjects) setSubjects(json.subjects);
      setShowAddModal(false);
      setNotice(
        `Added Chapter ${newChapter.chapterNumber}: "${newChapter.chapterTitle.trim()}" to Class ${newChapter.classLevel} ${newChapter.subjectName}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add chapter.");
    } finally {
      setBusyId("");
    }
  }

  function startInlineEdit(ch: ChapterRecord) {
    setEditingId(ch.id);
    setEditDraft({
      chapterNumber: ch.chapter_number,
      chapterTitle: ch.chapter_title,
      keywordsText: (ch.keywords ?? []).join(", "),
    });
  }

  async function saveInlineEdit(ch: ChapterRecord) {
    if (!editDraft.chapterTitle.trim()) {
      setError("Chapter title cannot be empty.");
      return;
    }
    setBusyId(ch.id);
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const keywords = editDraft.keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);

      const res = await fetch("/api/admin/curriculum", {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id: ch.id,
          subject_id: ch.subject_id,
          chapter_number: editDraft.chapterNumber,
          chapter_title: editDraft.chapterTitle.trim(),
          keywords,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        subjects?: SubjectGroup[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to update chapter.");
      }
      if (json.subjects) setSubjects(json.subjects);
      setEditingId(null);
      setNotice(
        `Updated "${editDraft.chapterTitle.trim()}" and synced ${keywords.length} keyword tag(s) with the AI Tutor syllabus matcher.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update chapter.");
    } finally {
      setBusyId("");
    }
  }

  async function handleDeleteChapter(ch: ChapterRecord, force = false) {
    setBusyId(ch.id);
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const res = await fetch(
        `/api/admin/curriculum?id=${encodeURIComponent(ch.id)}${force ? "&force=true" : ""}`,
        {
          method: "DELETE",
          credentials: "same-origin",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        subjects?: SubjectGroup[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Could not delete chapter.");
      }
      if (json.subjects) setSubjects(json.subjects);
      setDeleteTarget(null);
      setNotice(`Deleted chapter "${ch.chapter_title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete chapter.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="tch-content">
      {/* Class Level Switcher & Subject Tabs Card */}
      <section className="card tch-block" style={{ maxWidth: "1000px" }}>
        <div className="tch-block-head adm-toolbar">
          <div className="adm-block-head-text">
            <span className="tch-stat-ico" style={{ margin: 0 }}>
              <Icon name="book" size={20} />
            </span>
            <div>
              <h2>Master Syllabus, Subjects &amp; Chapters</h2>
              <p className="muted tch-lead">
                Manage CBSE Class 10 &amp; Class 12 chapters and the keywords that help the AI tutor match questions to them.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={openAddChapterModal}
          >
            + Add Chapter
          </button>
        </div>

        {/* Class 10 vs Class 12 Switcher */}
        <div className="adm-filter-row" style={{ marginBottom: "1rem" }}>
          <div className="tch-chips adm-filter-group">
            {(
              [
                { id: "10", label: "CBSE Class 10 Syllabus" },
                { id: "12", label: "CBSE Class 12 Syllabus" },
              ] as const
            ).map((cls) => (
              <button
                key={cls.id}
                type="button"
                className="tch-chip"
                aria-pressed={String(activeClass) === cls.id}
                onClick={() => setClassFilter(cls.id)}
              >
                <span>{cls.label}</span>
              </button>
            ))}
          </div>

          {!loading && (
            <span className="tch-tag ok">
              {activeChapters.length} chapter{activeChapters.length === 1 ? "" : "s"} in{" "}
              {SUBJECT_TABS.find((t) => t.id === activeSubjectTab)?.label} (Class {activeClass})
            </span>
          )}
        </div>

        {/* Subject Tabs: Maths, Science, Social Science, Hindi, English, AI */}
        <div
          className="tch-chips adm-subject-tabs"
          role="tablist"
          aria-label="CBSE Subjects"
        >
          {tabs.map((tab) => {
            const isSelected = activeSubjectTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-pressed={isSelected}
                className="tch-chip"
                onClick={() => setActiveSubjectTab(tab.id)}
                style={{ minHeight: "40px", padding: "0 1rem" }}
              >
                <span>{tab.label}</span>
                {!loading && <small className="tch-chip-count">{tab.count}</small>}
              </button>
            );
          })}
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

        {/* Ordered Chapters List */}
        {loading ? (
          <SkeletonList rows={4} label="Loading syllabus chapters" />
        ) : activeChapters.length === 0 ? (
          <div
            className="card"
            style={{
              textAlign: "center",
              padding: "2rem",
              background: "color-mix(in srgb, var(--bg) 40%, transparent)",
            }}
          >
            <p className="muted" style={{ marginBottom: "0.75rem" }}>
              No chapters found for Class {activeClass}{" "}
              {SUBJECT_TABS.find((t) => t.id === activeSubjectTab)?.label}.
            </p>
            <button
              type="button"
              className="btn btn-primary small"
              onClick={openAddChapterModal}
            >
              + Add First Chapter
            </button>
          </div>
        ) : (
          <ul className="tch-list" style={{ marginTop: "0.5rem" }}>
            {activeChapters.map((ch) => {
              const isEditing = editingId === ch.id;
              const isBusy = busyId === ch.id;

              return (
                <li
                  key={ch.id}
                  className="tch-item tch-col"
                  style={{ gap: "0.65rem" }}
                >
                  {isEditing ? (
                    <div style={{ display: "grid", gap: "0.75rem", width: "100%" }}>
                      <div className="adm-edit-grid">
                        <div>
                          <label className="tch-label" htmlFor={`num-${ch.id}`}>
                            Chapter #
                          </label>
                          <input
                            id={`num-${ch.id}`}
                            type="number"
                            min={1}
                            max={50}
                            className="tch-input"
                            value={editDraft.chapterNumber}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                chapterNumber: Number(e.target.value) || 1,
                              }))
                            }
                          />
                        </div>
                        <div>
                          <label className="tch-label" htmlFor={`title-${ch.id}`}>
                            Chapter Title
                          </label>
                          <input
                            id={`title-${ch.id}`}
                            type="text"
                            className="tch-input"
                            value={editDraft.chapterTitle}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                chapterTitle: e.target.value,
                              }))
                            }
                          />
                        </div>
                      </div>

                      <div>
                        <label className="tch-label" htmlFor={`kw-${ch.id}`}>
                          Syllabus Matching Keywords (comma-separated, used by AI Tutor &amp; Doubt Solver)
                        </label>
                        <input
                          id={`kw-${ch.id}`}
                          type="text"
                          className="tch-input"
                          placeholder="e.g. quadratic formula, discriminant, real roots"
                          value={editDraft.keywordsText}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              keywordsText: e.target.value,
                            }))
                          }
                        />
                      </div>

                      <div className="adm-form-actions">
                        <button
                          type="button"
                          className="btn btn-secondary small"
                          onClick={() => setEditingId(null)}
                          disabled={isBusy}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary small"
                          onClick={() => void saveInlineEdit(ch)}
                          disabled={isBusy}
                        >
                          {isBusy ? "Saving..." : "Save Chapter & Keywords"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="tch-item-top">
                        <div className="adm-item-copy">
                          <span
                            className="tch-tag low"
                            style={{ marginRight: "0.55rem" }}
                          >
                            Ch {ch.chapter_number}
                          </span>
                          <strong style={{ fontSize: "1.05rem" }}>
                            {ch.chapter_title}
                          </strong>
                          <span className="tch-class">
                            {ch.subject_name} · Class {ch.class_level}
                          </span>
                          {typeof ch.questionCount === "number" && ch.questionCount > 0 && (
                            <small>
                              {ch.questionCount} linked {ch.questionCount === 1 ? "question" : "questions"}
                            </small>
                          )}
                        </div>

                        <div className="tch-actions">
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => startInlineEdit(ch)}
                            disabled={isBusy}
                            style={{ minHeight: "36px" }}
                          >
                            Edit Chapter &amp; Keywords
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            onClick={() => setDeleteTarget(ch)}
                            disabled={isBusy}
                            style={{
                              minHeight: "36px",
                              color: "var(--orange)",
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {/* Keyword Tags Display */}
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "0.4rem",
                          alignItems: "center",
                        }}
                      >
                        <span
                          style={{
                            fontSize: "0.76rem",
                            fontWeight: 700,
                            color: "var(--ink-muted)",
                            marginRight: "0.2rem",
                          }}
                        >
                          AI Matcher Keywords:
                        </span>
                        {(ch.keywords ?? []).length === 0 ? (
                          <span className="muted" style={{ fontSize: "0.8rem" }}>
                            No keywords configured yet
                          </span>
                        ) : (
                          ch.keywords.map((kw) => (
                            <span
                              key={kw}
                              className="tch-tag adm-kw-tag"
                            >
                              #{kw}
                            </span>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Add Chapter Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-chapter-title"
          className="adm-modal"
        >
          <form
            className="card tch-block adm-modal-card adm-modal-card--md"
            onSubmit={handleCreateChapter}
          >
            <h3 id="add-chapter-title" style={{ marginTop: 0 }}>
              Add New Syllabus Chapter
            </h3>
            <p className="muted adm-item-copy" style={{ marginTop: "0.2rem" }}>
              Add a chapter and the keywords that help the AI tutor recognise questions about it.
            </p>

            <div className="tch-up" style={{ marginTop: "0.75rem" }}>
              <div>
                <label className="tch-label" htmlFor="new-cls">
                  Class Level
                </label>
                <Select
                  id="new-cls"
                  className="tch-input"
                  value={newChapter.classLevel}
                  onChange={(e) =>
                    setNewChapter((prev) => ({
                      ...prev,
                      classLevel: Number(e.target.value) === 12 ? 12 : 10,
                    }))
                  }
                >
                  <option value={10}>Class 10</option>
                  <option value={12}>Class 12</option>
                </Select>
              </div>

              <div>
                <label className="tch-label" htmlFor="new-sub">
                  Subject
                </label>
                <Select
                  id="new-sub"
                  className="tch-input"
                  value={newChapter.subjectCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    const tab = SUBJECT_TABS.find((t) => t.id === code);
                    setNewChapter((prev) => ({
                      ...prev,
                      subjectCode: code,
                      subjectName:
                        code === "physics"
                          ? "Physics"
                          : code === "chemistry"
                          ? "Chemistry"
                          : tab?.label ?? code,
                    }));
                  }}
                >
                  {SUBJECT_TABS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                  {newChapter.classLevel === 12 && (
                    <>
                      <option value="physics">Physics (Class 12)</option>
                      <option value="chemistry">Chemistry (Class 12)</option>
                    </>
                  )}
                </Select>
              </div>
            </div>

            <div
              className="adm-edit-grid adm-edit-grid--wide"
              style={{ marginTop: "0.5rem" }}
            >
              <div>
                <label className="tch-label" htmlFor="new-num">
                  Chapter #
                </label>
                <input
                  id="new-num"
                  type="number"
                  min={1}
                  max={50}
                  className="tch-input"
                  value={newChapter.chapterNumber}
                  onChange={(e) =>
                    setNewChapter((prev) => ({
                      ...prev,
                      chapterNumber: Number(e.target.value) || 1,
                    }))
                  }
                />
              </div>

              <div>
                <label className="tch-label" htmlFor="new-title">
                  Chapter Title
                </label>
                <input
                  id="new-title"
                  type="text"
                  required
                  className="tch-input"
                  placeholder="e.g. Surface Areas and Volumes"
                  value={newChapter.chapterTitle}
                  onChange={(e) =>
                    setNewChapter((prev) => ({
                      ...prev,
                      chapterTitle: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div style={{ marginTop: "0.5rem" }}>
              <label className="tch-label" htmlFor="new-kw">
                Syllabus Keywords (comma-separated)
              </label>
              <input
                id="new-kw"
                type="text"
                className="tch-input"
                placeholder="e.g. cylinder, cone, sphere, frustum, curved surface area"
                value={newChapter.keywordsText}
                onChange={(e) =>
                  setNewChapter((prev) => ({
                    ...prev,
                    keywordsText: e.target.value,
                  }))
                }
              />
            </div>

            <div
              className="adm-modal-actions"
              style={{ gap: "0.65rem", marginTop: "1.25rem" }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowAddModal(false)}
                disabled={busyId === "create"}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busyId === "create"}
              >
                {busyId === "create" ? "Adding..." : "Save Chapter"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Chapter Confirmation Modal */}
      {deleteTarget && (
        <ConfirmDialog
          tone="danger"
          title={<>Delete the chapter &ldquo;{deleteTarget.chapter_title}&rdquo;?</>}
          confirmLabel="Delete chapter"
          busyLabel="Deleting..."
          busy={busyId === deleteTarget.id}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void handleDeleteChapter(deleteTarget, false)}
        >
          <p>It is only deleted if no mock test or revision sheet still uses it.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
