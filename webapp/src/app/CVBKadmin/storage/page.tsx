"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAccessToken } from "@/lib/apiAuth";
import { getCached, invalidateClientCache, swrFetch } from "@/lib/clientCache";
import { useAdminClass } from "@/components/admin/AdminShell";
import Icon from "@/components/Icon";
import StatValue from "@/components/StatValue";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import SkeletonList from "@/components/SkeletonList";
import { count } from "@/lib/format";
import Select from "@/components/ui/Select";
import { SUBJECTS_BY_CLASS } from "@/lib/subjects";
import { subjects as contentSubjects } from "@/data/contentMeta";

type PyqSubject = {
  id: string;
  classLevel: 10 | 12;
  name: string;
};

type RevisionItem = {
  id: string;
  title: string;
  classLevel: 10 | 12;
  subject: string;
  chapterName: string;
  chapterSlug?: string;
  storageBucket: string;
  storagePath: string;
  pdfUrl: string;
  isPublished: boolean;
  hasBrokenLink: boolean;
  createdAt: string;
};

type PyqItem = {
  id: string;
  title: string;
  classLevel: 10 | 12;
  subject: string;
  subjectId?: string;
  year: number;
  sourceLabel?: string;
  storageBucket: string;
  storagePath: string;
  pdfUrl: string;
  hasBrokenLink: boolean;
  createdAt: string;
};

type MockTestItem = {
  id: string;
  title: string;
  classLevel: 10 | 12;
  subject: string;
  type?: "mock" | "revision";
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  isPublished: boolean;
  createdAt: string;
};

type OrphanFileItem = {
  id: string;
  bucket: string;
  path: string;
  name: string;
  size: number;
  classLevel: 10 | 12 | null;
  updatedAt: string;
  previewUrl: string;
};

type BrokenLinkItem = {
  id: string;
  itemType: "revision" | "pyq";
  title: string;
  classLevel: 10 | 12;
  subject: string;
  bucket: string;
  storagePath: string;
};

type StorageSummary = {
  totalPdfs: number;
  totalRevisionSheets: number;
  totalPyqs: number;
  totalMockTests: number;
  publishedMockTests: number;
  orphanedFilesCount: number;
  brokenLinksCount: number;
};

type DeleteTarget = {
  id: string;
  itemType: "revision" | "pyq" | "mock" | "orphan";
  title: string;
  bucket?: string;
  storagePath?: string;
};

type BulkItemRef = {
  id: string;
  itemType: "revision" | "pyq" | "mock" | "orphan";
  bucket?: string;
  storagePath?: string;
};

type StorageTab = "revision" | "pyq" | "mock" | "orphans";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 15 }, (_, idx) => CURRENT_YEAR - idx);

export default function AdminStoragePage() {
  const { classFilter } = useAdminClass();
  const [activeTab, setActiveTab] = useState<StorageTab>("revision");
  const [summary, setSummary] = useState<StorageSummary>({
    totalPdfs: 0,
    totalRevisionSheets: 0,
    totalPyqs: 0,
    totalMockTests: 0,
    publishedMockTests: 0,
    orphanedFilesCount: 0,
    brokenLinksCount: 0,
  });
  const [revisionSheets, setRevisionSheets] = useState<RevisionItem[]>([]);
  const [pyqs, setPyqs] = useState<PyqItem[]>([]);
  const [mockTests, setMockTests] = useState<MockTestItem[]>([]);
  const [orphanedFiles, setOrphanedFiles] = useState<OrphanFileItem[]>([]);
  const [brokenLinks, setBrokenLinks] = useState<BrokenLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState(false); // an audit actually came back
  const [busyId, setBusyId] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  /** What a Delete button asked for. Nothing is deleted until the admin confirms it. */
  const [toDelete, setToDelete] = useState<
    DeleteTarget | { all: true } | { bulk: BulkItemRef[] } | null
  >(null);

  // Add New PYQ / Revision Sheet drawer state
  const [addMode, setAddMode] = useState<"none" | "pyq" | "revision">("none");
  const [newPyqClass, setNewPyqClass] = useState<10 | 12>(10);
  const [newPyqSubject, setNewPyqSubject] = useState<string>("");
  const [pyqSubjects, setPyqSubjects] = useState<PyqSubject[]>([]);
  const [pyqSubjectsLoading, setPyqSubjectsLoading] = useState(true);
  const [pyqSubjectsError, setPyqSubjectsError] = useState("");
  const [newPyqYear, setNewPyqYear] = useState<number>(CURRENT_YEAR);
  const [newPyqTitle, setNewPyqTitle] = useState("");
  const [newPyqSource, setNewPyqSource] = useState("verified-pyq");
  const [newPyqFile, setNewPyqFile] = useState<File | null>(null);
  const newPyqFileRef = useRef<HTMLInputElement>(null);

  const [newRevClass, setNewRevClass] = useState<10 | 12>(10);
  const [newRevSubjectId, setNewRevSubjectId] = useState<string>("maths-10");
  const [newRevChapterSlug, setNewRevChapterSlug] = useState<string>("");
  const [newRevTitle, setNewRevTitle] = useState("");
  const [newRevFile, setNewRevFile] = useState<File | null>(null);
  const newRevFileRef = useRef<HTMLInputElement>(null);

  // Replace PDF inline state (for existing PYQ, Revision Sheet, or Broken Link repair)
  const [replaceTarget, setReplaceTarget] = useState<{
    id: string;
    itemType: "pyq" | "revision";
    title: string;
  } | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);

  // Adopt / Register Orphan file inline state
  const [adoptOrphan, setAdoptOrphan] = useState<{
    orphan: OrphanFileItem;
    targetType: "pyq" | "revision";
    title: string;
    classLevel: 10 | 12;
    subject: string;
    year: number;
    chapterName: string;
  } | null>(null);

  // Bulk selection state (keyed by `${itemType}:${id}`)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    itemType: "revision" | "pyq" | "mock";
    title: string;
    classLevel: 10 | 12;
    subject: string;
    year?: number;
    chapterName?: string;
    storagePath?: string;
    sourceLabel?: string;
    durationMinutes?: number;
    mockType?: "mock" | "revision";
  }>({
    itemType: "revision",
    title: "",
    classLevel: 10,
    subject: "Mathematics",
  });

  // View-only PDF Preview Modal (#toolbar=0)
  const [previewPdf, setPreviewPdf] = useState<{
    title: string;
    url: string;
    loading: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;

    async function loadPyqSubjects() {
      setPyqSubjectsLoading(true);
      setPyqSubjectsError("");
      try {
        const token = await getAccessToken();
        const res = await fetch("/api/mocks", {
          credentials: "same-origin",
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = (await res.json().catch(() => ({}))) as {
          subjects?: unknown;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error ?? "Could not load subjects from the database.");
        }
        if (!Array.isArray(json.subjects)) {
          throw new Error("The subject list response was invalid.");
        }

        const rows = json.subjects
          .map((row): PyqSubject | null => {
            if (!row || typeof row !== "object") return null;
            const subject = row as {
              id?: unknown;
              class_level?: unknown;
              classLevel?: unknown;
              name?: unknown;
            };
            const classLevel = Number(subject.class_level ?? subject.classLevel);
            if (
              typeof subject.id !== "string" ||
              typeof subject.name !== "string" ||
              (classLevel !== 10 && classLevel !== 12)
            ) {
              return null;
            }
            return { id: subject.id, classLevel, name: subject.name };
          })
          .filter((subject): subject is PyqSubject => subject !== null);
        if (rows.length === 0) {
          throw new Error("No subjects are available in the database.");
        }
        if (active) setPyqSubjects(rows);
      } catch (err) {
        if (active) {
          setPyqSubjectsError(
            err instanceof Error ? err.message : "Could not load subjects from the database."
          );
        }
      } finally {
        if (active) setPyqSubjectsLoading(false);
      }
    }

    void loadPyqSubjects();
    return () => {
      active = false;
    };
  }, []);

  // Keep the selected subject valid when the class or database subject list changes.
  const pyqSubjectsForNew = useMemo(
    () => pyqSubjects.filter((subject) => subject.classLevel === newPyqClass),
    [pyqSubjects, newPyqClass]
  );
  const selectedPyqSubject =
    pyqSubjectsForNew.find((subject) => subject.id === newPyqSubject) ?? pyqSubjectsForNew[0];
  const adoptPyqSubjects = useMemo(
    () =>
      pyqSubjects.filter((subject) => subject.classLevel === adoptOrphan?.classLevel),
    [pyqSubjects, adoptOrphan?.classLevel]
  );
  const selectedAdoptPyqSubject =
    adoptPyqSubjects.find((subject) => subject.id === adoptOrphan?.subject) ??
    adoptPyqSubjects[0];

  // Sync new Revision subject & chapter when class changes
  const revSubjectsForNew = useMemo(
    () => contentSubjects.filter((s) => s.classLevel === newRevClass),
    [newRevClass]
  );
  const activeNewRevSubject = useMemo(
    () => revSubjectsForNew.find((s) => s.id === newRevSubjectId) ?? revSubjectsForNew[0],
    [revSubjectsForNew, newRevSubjectId]
  );
  useEffect(() => {
    if (activeNewRevSubject && activeNewRevSubject.id !== newRevSubjectId) {
      setNewRevSubjectId(activeNewRevSubject.id);
    }
    if (
      activeNewRevSubject &&
      !activeNewRevSubject.chapters.some((c) => c.id === newRevChapterSlug)
    ) {
      setNewRevChapterSlug(activeNewRevSubject.chapters[0]?.id ?? "");
    }
  }, [activeNewRevSubject, newRevSubjectId, newRevChapterSlug]);

  // Clear selection when switching tabs
  useEffect(() => {
    setSelectedKeys(new Set());
  }, [activeTab]);

  const loadStorageData = useCallback(async (forceNetwork = false) => {
    const cacheKey = `admin:storage:${classFilter}`;
    const applyStorage = (json: {
      summary?: StorageSummary;
      revisionSheets?: RevisionItem[];
      pyqs?: PyqItem[];
      mockTests?: MockTestItem[];
      orphanedFiles?: OrphanFileItem[];
      brokenLinks?: BrokenLinkItem[];
    }) => {
      setChecked(true);
      if (json.summary) setSummary(json.summary);
      setRevisionSheets(json.revisionSheets ?? []);
      setPyqs(json.pyqs ?? []);
      setMockTests(json.mockTests ?? []);
      setOrphanedFiles(json.orphanedFiles ?? []);
      setBrokenLinks(json.brokenLinks ?? []);
      setLoading(false);
    };

    const cached = getCached<Parameters<typeof applyStorage>[0]>(cacheKey);
    if (cached && !forceNetwork) {
      applyStorage(cached);
    } else {
      setLoading(true);
    }
    setError("");

    try {
      if (forceNetwork) invalidateClientCache("admin:storage:");
      const data = await swrFetch(
        cacheKey,
        async () => {
          const token = await getAccessToken();
          const params = new URLSearchParams();
          if (classFilter !== "all") params.set("class_level", classFilter);

          const res = await fetch(`/api/admin/storage?${params.toString()}`, {
            credentials: "same-origin",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
          const json = (await res.json().catch(() => ({}))) as {
            summary?: StorageSummary;
            revisionSheets?: RevisionItem[];
            pyqs?: PyqItem[];
            mockTests?: MockTestItem[];
            orphanedFiles?: OrphanFileItem[];
            brokenLinks?: BrokenLinkItem[];
            error?: string;
          };
          if (!res.ok) {
            throw new Error(json.error ?? "Could not load storage audit data.");
          }
          return json;
        },
        {
          ttlMs: 180 * 1000,
          staleTtlMs: 30 * 60 * 1000,
          forceNetwork,
          onUpdate: applyStorage,
        }
      );
      applyStorage(data);
    } catch (e) {
      if (!cached) {
        setError(e instanceof Error ? e.message : "Could not load storage audit data.");
      }
    } finally {
      setLoading(false);
    }
  }, [classFilter]);

  useEffect(() => {
    void loadStorageData();
  }, [loadStorageData]);

  async function openPdfPreview(input: {
    title: string;
    url: string;
    bucket?: string;
    storagePath?: string;
  }) {
    setError("");
    if (!input.bucket || !input.storagePath) {
      setPreviewPdf({ title: input.title, url: input.url, loading: false });
      return;
    }

    setPreviewPdf({ title: input.title, url: "", loading: true });
    try {
      const token = await getAccessToken();
      const params = new URLSearchParams({
        action: "preview",
        bucket: input.bucket,
        path: input.storagePath,
      });
      const res = await fetch(`/api/admin/storage?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = (await res.json().catch(() => ({}))) as {
        signedUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.signedUrl) {
        throw new Error(json.error ?? "Could not open this PDF preview.");
      }
      setPreviewPdf({ title: input.title, url: json.signedUrl, loading: false });
    } catch (e) {
      setPreviewPdf(null);
      setError(e instanceof Error ? e.message : "Could not open this PDF preview.");
    }
  }

  async function handleDownloadPdf(bucket: string, storagePath: string) {
    setError("");
    try {
      const token = await getAccessToken();
      const params = new URLSearchParams({
        action: "preview",
        bucket,
        path: storagePath,
        download: "1",
      });
      const res = await fetch(`/api/admin/storage?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = (await res.json().catch(() => ({}))) as {
        signedUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.signedUrl) {
        throw new Error(json.error ?? "Could not prepare download link.");
      }
      window.open(json.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not download PDF.");
    }
  }

  async function handleUploadNewPyq(e: React.FormEvent) {
    e.preventDefault();
    if (!newPyqFile) {
      setError("Please select a PDF file (.pdf) to upload.");
      return;
    }
    setBusyId("add_pyq");
    setError("");
    setNotice("");

    try {
      const subj = selectedPyqSubject;
      if (!subj) {
        throw new Error("Choose a subject available for the selected class.");
      }
      const formData = new FormData();
      formData.append("action", "upload_pyq");
      formData.append("itemType", "pyq");
      formData.append("classLevel", String(newPyqClass));
      formData.append("subjectSlug", subj.id.replace(/-(10|12)$/i, ""));
      formData.append("subjectName", subj.name);
      formData.append("year", String(newPyqYear));
      if (newPyqTitle.trim()) formData.append("title", newPyqTitle.trim());
      if (newPyqSource.trim()) formData.append("sourceLabel", newPyqSource.trim());
      formData.append("file", newPyqFile);

      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "POST",
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to upload PYQ paper.");
      }
      setNotice(json.message ?? "PYQ paper uploaded and added to Storage Audit.");
      setNewPyqTitle("");
      setNewPyqFile(null);
      if (newPyqFileRef.current) newPyqFileRef.current.value = "";
      setAddMode("none");
      setActiveTab("pyq");
      invalidateClientCache("pyqs:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to upload PYQ paper.");
    } finally {
      setBusyId("");
    }
  }

  async function handleUploadNewRevision(e: React.FormEvent) {
    e.preventDefault();
    if (!newRevFile) {
      setError("Please select a PDF file (.pdf) to upload.");
      return;
    }
    setBusyId("add_revision");
    setError("");
    setNotice("");

    try {
      const chap = activeNewRevSubject?.chapters.find((c) => c.id === newRevChapterSlug);
      const finalTitle =
        newRevTitle.trim() ||
        (chap ? `${chap.name} Revision Sheet` : "Revision Sheet");
      const formData = new FormData();
      formData.append("action", "upload_revision");
      formData.append("itemType", "revision");
      formData.append("title", finalTitle);
      formData.append("classLevel", String(newRevClass));
      formData.append("subjectId", activeNewRevSubject?.id ?? newRevSubjectId);
      if (activeNewRevSubject?.name) formData.append("subjectName", activeNewRevSubject.name);
      formData.append("chapterSlug", newRevChapterSlug || "revision-sheet");
      formData.append("chapterName", chap?.name ?? finalTitle);
      formData.append("file", newRevFile);

      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "POST",
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to upload revision sheet.");
      }
      setNotice(json.message ?? "Revision sheet uploaded and added to Storage Audit.");
      setNewRevTitle("");
      setNewRevFile(null);
      if (newRevFileRef.current) newRevFileRef.current.value = "";
      setAddMode("none");
      setActiveTab("revision");
      invalidateClientCache("revision:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to upload revision sheet.");
    } finally {
      setBusyId("");
    }
  }

  async function handleReplacePdfSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!replaceTarget || !replaceFile) {
      setError("Please select a replacement PDF file (.pdf).");
      return;
    }
    setBusyId(replaceTarget.id);
    setError("");
    setNotice("");

    try {
      const formData = new FormData();
      formData.append("action", "replace_pdf");
      formData.append("id", replaceTarget.id);
      formData.append("itemType", replaceTarget.itemType);
      formData.append("file", replaceFile);

      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "POST",
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to replace PDF file.");
      }
      setNotice(json.message ?? `Replaced PDF for "${replaceTarget.title}".`);
      setReplaceTarget(null);
      setReplaceFile(null);
      invalidateClientCache("pyqs:");
      invalidateClientCache("revision:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to replace PDF file.");
    } finally {
      setBusyId("");
    }
  }

  async function handleAdoptOrphanSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adoptOrphan) return;
    const pyqSubject =
      adoptOrphan.targetType === "pyq" ? selectedAdoptPyqSubject : undefined;
    if (adoptOrphan.targetType === "pyq" && !pyqSubject) {
      setError("Choose a subject available for the selected class.");
      return;
    }
    setBusyId(adoptOrphan.orphan.id);
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          action: "adopt_orphan",
          bucket: adoptOrphan.orphan.bucket,
          storagePath: adoptOrphan.orphan.path,
          targetType: adoptOrphan.targetType,
          title: adoptOrphan.title.trim(),
          classLevel: adoptOrphan.classLevel,
          subject:
            pyqSubject?.id.replace(/-(10|12)$/i, "") ?? adoptOrphan.subject,
          subjectName: pyqSubject?.name,
          year: adoptOrphan.year,
          chapterName: adoptOrphan.chapterName.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Could not register unused file.");
      }
      setNotice(json.message ?? "Registered file in database.");
      setAdoptOrphan(null);
      invalidateClientCache("pyqs:");
      invalidateClientCache("revision:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not register unused file.");
    } finally {
      setBusyId("");
    }
  }

  async function handleSaveEdit(id: string) {
    if (!editDraft.title.trim()) {
      setError("Title is required.");
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id,
          itemType: editDraft.itemType,
          title: editDraft.title.trim(),
          classLevel: editDraft.classLevel,
          subject: editDraft.subject.trim(),
          year: editDraft.year,
          chapterName: editDraft.chapterName?.trim() || undefined,
          storagePath: editDraft.storagePath?.trim() || undefined,
          sourceLabel: editDraft.sourceLabel?.trim() || undefined,
          durationMinutes: editDraft.durationMinutes,
          mockType: editDraft.mockType,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to update metadata.");
      }
      setEditingId(null);
      setNotice(`Updated metadata for "${editDraft.title.trim()}".`);
      invalidateClientCache("pyqs:");
      invalidateClientCache("revision:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update metadata.");
    } finally {
      setBusyId("");
    }
  }

  async function handleTogglePublish(
    id: string,
    itemType: "mock" | "revision",
    currentPublished: boolean,
    title: string
  ) {
    setBusyId(id);
    setError("");
    setNotice("");

    // Show the new state at once; publishing moves no files, so there is nothing to re-audit.
    const show = (published: boolean) => {
      if (itemType === "revision") {
        setRevisionSheets((list) => list.map((r) => (r.id === id ? { ...r, isPublished: published } : r)));
        return;
      }
      setMockTests((list) => list.map((m) => (m.id === id ? { ...m, isPublished: published } : m)));
      setSummary((s) => ({ ...s, publishedMockTests: s.publishedMockTests + (published ? 1 : -1) }));
    };
    show(!currentPublished);

    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id,
          itemType,
          isPublished: !currentPublished,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to toggle publish status.");
      }
      setNotice(
        !currentPublished
          ? `Published "${title}".`
          : `Archived / unpublished "${title}".`
      );
      invalidateClientCache("admin:storage:");
    } catch (e) {
      show(currentPublished);
      setNotice("");
      setError(`"${title}" was not ${currentPublished ? "archived" : "published"}. ${e instanceof Error ? e.message : ""}`.trim());
    } finally {
      setBusyId((current) => (current === id ? "" : current));
    }
  }

  async function handleDeleteItem(params: DeleteTarget) {
    setBusyId(params.id);
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "DELETE",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(params),
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to delete item.");
      }
      setNotice(json.message ?? `Deleted "${params.title}".`);
      invalidateClientCache("pyqs:");
      invalidateClientCache("revision:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete item.");
    } finally {
      setBusyId("");
    }
  }

  async function handleBulkAction(
    operation: "delete" | "publish" | "archive" | "set_class",
    items: BulkItemRef[],
    classLevel?: 10 | 12
  ) {
    if (items.length === 0) return;
    setBusyId("bulk");
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          action: "bulk",
          operation,
          items,
          classLevel,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Bulk action failed.");
      }
      setSelectedKeys(new Set());
      setNotice(json.message ?? "Bulk update completed.");
      invalidateClientCache("pyqs:");
      invalidateClientCache("revision:");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bulk action failed.");
    } finally {
      setBusyId("");
    }
  }

  async function handlePurgeOrphans() {
    setBusyId("purge_orphans");
    setError("");
    setNotice("");

    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/storage?action=purge_orphans", {
        method: "DELETE",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action: "purge_orphans" }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to purge orphaned files.");
      }
      setNotice(json.message ?? "Purged all orphaned storage files.");
      await loadStorageData(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to purge orphaned files.");
    } finally {
      setBusyId("");
    }
  }

  function handleExportAuditJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      classFilter,
      summary,
      revisionSheets,
      pyqs,
      mockTests,
      orphanedFiles,
      brokenLinks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `boardprep-storage-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleSelection(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const q = search.trim().toLowerCase();

  const filteredRevisions = useMemo(
    () =>
      revisionSheets.filter(
        (r) =>
          (classFilter === "all" || String(r.classLevel) === classFilter) &&
          (!q ||
            `${r.title} ${r.subject} ${r.chapterName} ${r.storagePath}`
              .toLowerCase()
              .includes(q))
      ),
    [revisionSheets, classFilter, q]
  );

  const filteredPyqs = useMemo(
    () =>
      pyqs.filter(
        (p) =>
          (classFilter === "all" || String(p.classLevel) === classFilter) &&
          (!q ||
            `${p.title} ${p.subject} ${p.year} ${p.storagePath} ${p.sourceLabel ?? ""}`
              .toLowerCase()
              .includes(q))
      ),
    [pyqs, classFilter, q]
  );

  const filteredMocks = useMemo(
    () =>
      mockTests.filter(
        (m) =>
          (classFilter === "all" || String(m.classLevel) === classFilter) &&
          (!q || `${m.title} ${m.subject}`.toLowerCase().includes(q))
      ),
    [mockTests, classFilter, q]
  );

  const visibleBulkItems = useMemo<BulkItemRef[]>(() => {
    if (activeTab === "revision") {
      return filteredRevisions.map((r) => ({ id: r.id, itemType: "revision" }));
    }
    if (activeTab === "pyq") {
      return filteredPyqs.map((p) => ({ id: p.id, itemType: "pyq" }));
    }
    if (activeTab === "mock") {
      return filteredMocks.map((m) => ({ id: m.id, itemType: "mock" }));
    }
    return orphanedFiles.map((o) => ({
      id: o.id,
      itemType: "orphan",
      bucket: o.bucket,
      storagePath: o.path,
    }));
  }, [activeTab, filteredRevisions, filteredPyqs, filteredMocks, orphanedFiles]);

  const selectedBulkItems = useMemo(
    () =>
      visibleBulkItems.filter((item) =>
        selectedKeys.has(`${item.itemType}:${item.id}`)
      ),
    [visibleBulkItems, selectedKeys]
  );

  const orphanPlusBrokenCount =
    summary.orphanedFilesCount + summary.brokenLinksCount;

  // Nothing has arrived yet: the zeros in `summary` are placeholders, not counts.
  const waiting =
    loading &&
    summary.totalPdfs + summary.totalMockTests + orphanPlusBrokenCount === 0;

  return (
    <div className="tch-content">
      {/* 3 Top KPI Cards */}
      <section className="tch-sec" aria-label="Storage & Content KPIs">
        <div className="tch-stats adm-stats-3">
          <div className="card tch-stat" style={{ ["--accent" as string]: "var(--yellow)" }}>
            <span className="tch-stat-ico">
              <Icon name="study" size={20} />
            </span>
            <span className="tch-stat-num">
              <StatValue loading={waiting}>{summary.totalPdfs}</StatValue>
            </span>
            <span className="tch-stat-label">Total Active PDFs</span>
            <span className="tch-stat-sub">
              {waiting
                ? "Revision sheets and papers"
                : `${summary.totalRevisionSheets} revision sheets · ${summary.totalPyqs} papers`}
            </span>
          </div>

          <div className="card tch-stat" style={{ ["--accent" as string]: "var(--sage)" }}>
            <span className="tch-stat-ico">
              <Icon name="mock" size={20} />
            </span>
            <span className="tch-stat-num">
              <StatValue loading={waiting}>{summary.publishedMockTests}</StatValue>
            </span>
            <span className="tch-stat-label">Published Mock Tests</span>
            <span className="tch-stat-sub">
              {waiting ? "Across both classes" : `${summary.totalMockTests} mock tests in all`}
            </span>
          </div>

          <div className="card tch-stat" style={{ ["--accent" as string]: "var(--orange)" }}>
            <span className="tch-stat-ico">
              <Icon name="funnel" size={20} />
            </span>
            <span className="tch-stat-num">
              <StatValue loading={waiting}>{orphanPlusBrokenCount}</StatValue>
            </span>
            <span className="tch-stat-label">Unused or Missing Files</span>
            <span className="tch-stat-sub">
              {waiting
                ? "Nothing points to them"
                : `${summary.orphanedFilesCount} unused · ${summary.brokenLinksCount} missing`}
            </span>
          </div>
        </div>
      </section>

      {/* Main Content Audit Hub Card */}
      <section className="card tch-block" style={{ maxWidth: "1000px" }}>
        <div className="tch-block-head adm-toolbar">
          <div className="adm-block-head-text">
            <span className="tch-stat-ico" style={{ margin: 0 }}>
              <Icon name="mock" size={20} />
            </span>
            <div>
              <h2>Storage Audit &amp; Data Control</h2>
              <p className="muted tch-lead">
                Add PYQs or revision PDFs, replace files, repair missing links, register unused files, or edit and bulk-manage all records.
              </p>
            </div>
          </div>

          <div className="adm-toolbar-group">
            <button
              type="button"
              className="btn btn-primary small"
              onClick={() => setAddMode((m) => (m === "pyq" ? "none" : "pyq"))}
            >
              {addMode === "pyq" ? "Close PYQ Form" : "+ Add PYQ Paper"}
            </button>
            <button
              type="button"
              className="btn btn-secondary small"
              onClick={() => setAddMode((m) => (m === "revision" ? "none" : "revision"))}
            >
              {addMode === "revision" ? "Close Sheet Form" : "+ Add Revision Sheet"}
            </button>
            <button
              type="button"
              className="btn btn-ghost small"
              onClick={handleExportAuditJson}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="btn btn-secondary small"
              disabled={loading}
              onClick={() => void loadStorageData(true)}
            >
              {loading ? "Checking..." : "Check files again"}
            </button>
          </div>
        </div>

        {/* Inline Add PYQ Paper Form */}
        {addMode === "pyq" && (
          <form onSubmit={handleUploadNewPyq} className="adm-upload-drawer">
            <div className="row-between" style={{ gap: "0.75rem", marginBottom: "0.75rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Upload New PYQ Paper (PDF)</h3>
                <small className="muted">
                  Stored in bucket <code>PYQS</code> and immediately listed in Storage Audit &amp; Student PYQs.
                </small>
              </div>
              <button
                type="button"
                className="btn btn-ghost small"
                onClick={() => setAddMode("none")}
              >
                Cancel
              </button>
            </div>

            <div className="adm-edit-grid-3">
              <div>
                <label className="tch-label" htmlFor="adm-new-pyq-class">Class</label>
                <Select
                  id="adm-new-pyq-class"
                  className="tch-input"
                  value={newPyqClass}
                  onChange={(e) => setNewPyqClass(Number(e.target.value) === 12 ? 12 : 10)}
                >
                  <option value={10}>10</option>
                  <option value={12}>12</option>
                </Select>
              </div>
              <div>
                <label className="tch-label" htmlFor="adm-new-pyq-subject">Subject</label>
                <Select
                  id="adm-new-pyq-subject"
                  className="tch-input"
                  value={selectedPyqSubject?.id ?? ""}
                  onChange={(e) => setNewPyqSubject(e.target.value)}
                  disabled={pyqSubjectsLoading || pyqSubjectsForNew.length === 0}
                >
                  {pyqSubjectsForNew.length === 0 && (
                    <option value="">
                      {pyqSubjectsLoading ? "Loading subjects..." : "No subjects available"}
                    </option>
                  )}
                  {pyqSubjectsForNew.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
                {pyqSubjectsError && (
                  <small className="notice" role="alert">{pyqSubjectsError}</small>
                )}
              </div>
              <div>
                <label className="tch-label" htmlFor="adm-new-pyq-year">Exam Year</label>
                <Select
                  id="adm-new-pyq-year"
                  className="tch-input"
                  value={newPyqYear}
                  onChange={(e) => setNewPyqYear(Number(e.target.value) || CURRENT_YEAR)}
                >
                  {YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="adm-edit-grid" style={{ marginTop: "0.65rem" }}>
              <div>
                <label className="tch-label" htmlFor="adm-new-pyq-title">
                  Paper Title <span className="muted">(optional)</span>
                </label>
                <input
                  id="adm-new-pyq-title"
                  type="text"
                  className="tch-input"
                  maxLength={180}
                  placeholder={`CBSE Class ${newPyqClass} ${selectedPyqSubject?.name ?? "Subject"} (${newPyqYear})`}
                  value={newPyqTitle}
                  onChange={(e) => setNewPyqTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="tch-label" htmlFor="adm-new-pyq-source">Source Label</label>
                <input
                  id="adm-new-pyq-source"
                  type="text"
                  className="tch-input"
                  maxLength={64}
                  value={newPyqSource}
                  onChange={(e) => setNewPyqSource(e.target.value)}
                />
              </div>
            </div>

            <div className="tch-upload-box" style={{ marginTop: "0.65rem" }}>
              <label className="tch-label" htmlFor="adm-new-pyq-file" style={{ marginTop: 0 }}>
                Question Paper PDF
              </label>
              <input
                ref={newPyqFileRef}
                id="adm-new-pyq-file"
                type="file"
                className="tch-file"
                accept="application/pdf,.pdf"
                onChange={(e) => setNewPyqFile(e.target.files?.[0] ?? null)}
              />
              {newPyqFile && (
                <small className="tch-tag ok">
                  {newPyqFile.name} ({Math.max(1, Math.round(newPyqFile.size / 1024))} KB)
                </small>
              )}
            </div>

            <div className="adm-form-actions" style={{ marginTop: "0.75rem" }}>
              <button
                type="button"
                className="btn btn-secondary small"
                onClick={() => setAddMode("none")}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary small"
                disabled={
                  busyId === "add_pyq" ||
                  pyqSubjectsLoading ||
                  pyqSubjectsForNew.length === 0
                }
              >
                {busyId === "add_pyq" ? "Uploading PYQ..." : "Upload PYQ Paper"}
              </button>
            </div>
          </form>
        )}

        {/* Inline Add Revision Sheet Form */}
        {addMode === "revision" && (
          <form onSubmit={handleUploadNewRevision} className="adm-upload-drawer">
            <div className="row-between" style={{ gap: "0.75rem", marginBottom: "0.75rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Upload New Revision Sheet (PDF)</h3>
                <small className="muted">
                  Stored in bucket <code>REVISION_SHEETS</code> and immediately listed in Storage Audit.
                </small>
              </div>
              <button
                type="button"
                className="btn btn-ghost small"
                onClick={() => setAddMode("none")}
              >
                Cancel
              </button>
            </div>

            <div className="adm-edit-grid-3">
              <div>
                <label className="tch-label" htmlFor="adm-new-rev-class">Class</label>
                <Select
                  id="adm-new-rev-class"
                  className="tch-input"
                  value={newRevClass}
                  onChange={(e) => setNewRevClass(Number(e.target.value) === 12 ? 12 : 10)}
                >
                  <option value={10}>10</option>
                  <option value={12}>12</option>
                </Select>
              </div>
              <div>
                <label className="tch-label" htmlFor="adm-new-rev-subject">Subject</label>
                <Select
                  id="adm-new-rev-subject"
                  className="tch-input"
                  value={activeNewRevSubject?.id ?? newRevSubjectId}
                  onChange={(e) => setNewRevSubjectId(e.target.value)}
                >
                  {revSubjectsForNew.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="tch-label" htmlFor="adm-new-rev-chapter">Chapter</label>
                <Select
                  id="adm-new-rev-chapter"
                  className="tch-input"
                  value={newRevChapterSlug}
                  onChange={(e) => setNewRevChapterSlug(e.target.value)}
                >
                  {(activeNewRevSubject?.chapters ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div style={{ marginTop: "0.65rem" }}>
              <label className="tch-label" htmlFor="adm-new-rev-title">
                Title <span className="muted">(optional)</span>
              </label>
              <input
                id="adm-new-rev-title"
                type="text"
                className="tch-input"
                maxLength={140}
                placeholder="Defaults to chapter name"
                value={newRevTitle}
                onChange={(e) => setNewRevTitle(e.target.value)}
              />
            </div>

            <div className="tch-upload-box" style={{ marginTop: "0.65rem" }}>
              <label className="tch-label" htmlFor="adm-new-rev-file" style={{ marginTop: 0 }}>
                Revision Sheet PDF
              </label>
              <input
                ref={newRevFileRef}
                id="adm-new-rev-file"
                type="file"
                className="tch-file"
                accept="application/pdf,.pdf"
                onChange={(e) => setNewRevFile(e.target.files?.[0] ?? null)}
              />
              {newRevFile && (
                <small className="tch-tag ok">
                  {newRevFile.name} ({Math.max(1, Math.round(newRevFile.size / 1024))} KB)
                </small>
              )}
            </div>

            <div className="adm-form-actions" style={{ marginTop: "0.75rem" }}>
              <button
                type="button"
                className="btn btn-secondary small"
                onClick={() => setAddMode("none")}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary small"
                disabled={busyId === "add_revision"}
              >
                {busyId === "add_revision" ? "Uploading..." : "Upload Revision Sheet"}
              </button>
            </div>
          </form>
        )}

        {/* Inline Replace PDF Bar */}
        {replaceTarget && (
          <form onSubmit={handleReplacePdfSubmit} className="adm-upload-drawer">
            <div className="row-between" style={{ gap: "0.75rem", marginBottom: "0.5rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1rem" }}>
                  Replace PDF for &ldquo;{replaceTarget.title}&rdquo;
                </h3>
                <small className="muted">
                  Uploads a new PDF to the same storage record (also fixes missing-file alerts).
                </small>
              </div>
              <button
                type="button"
                className="btn btn-ghost small"
                onClick={() => {
                  setReplaceTarget(null);
                  setReplaceFile(null);
                }}
              >
                Cancel
              </button>
            </div>
            <div className="row-between" style={{ gap: "0.75rem", flexWrap: "wrap" }}>
              <input
                type="file"
                className="tch-file"
                accept="application/pdf,.pdf"
                onChange={(e) => setReplaceFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="submit"
                className="btn btn-primary small"
                disabled={!replaceFile || busyId === replaceTarget.id}
              >
                {busyId === replaceTarget.id ? "Uploading..." : "Upload Replacement PDF"}
              </button>
            </div>
          </form>
        )}

        {/* Filterable Tabs */}
        <div className="adm-filter-row" style={{ marginBottom: "0.85rem" }}>
          <div className="tch-chips adm-filter-group">
            {(
              [
                {
                  id: "revision",
                  label: "Revision Sheets",
                  count: filteredRevisions.length,
                },
                { id: "pyq", label: "PYQ Papers", count: filteredPyqs.length },
                { id: "mock", label: "Mock Tests", count: filteredMocks.length },
                {
                  id: "orphans",
                  label: "Unused or missing",
                  count: orphanedFiles.length + brokenLinks.length,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="tch-chip"
                aria-pressed={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{ minHeight: "38px", padding: "0 0.9rem" }}
              >
                <span>{tab.label}</span>
                {!waiting && <small className="tch-chip-count">{tab.count}</small>}
              </button>
            ))}
          </div>
        </div>

        <input
          type="search"
          className="tch-input"
          placeholder="Search by title, subject, chapter, year, source or file name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ marginBottom: "0.85rem" }}
        />

        {/* Bulk Manipulation Toolbar */}
        {selectedBulkItems.length > 0 && (
          <div className="adm-bulk-bar" role="region" aria-label="Bulk actions">
            <strong>{count(selectedBulkItems.length, "item")} selected</strong>
            <div className="adm-bulk-actions">
              <button
                type="button"
                className="btn btn-ghost small"
                onClick={() =>
                  setSelectedKeys(
                    new Set(visibleBulkItems.map((i) => `${i.itemType}:${i.id}`))
                  )
                }
              >
                Select all visible ({visibleBulkItems.length})
              </button>
              {activeTab !== "orphans" && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary small"
                    disabled={busyId === "bulk"}
                    onClick={() => void handleBulkAction("set_class", selectedBulkItems, 10)}
                  >
                    Move → Class 10
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary small"
                    disabled={busyId === "bulk"}
                    onClick={() => void handleBulkAction("set_class", selectedBulkItems, 12)}
                  >
                    Move → Class 12
                  </button>
                </>
              )}
              {(activeTab === "revision" || activeTab === "mock") && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary small"
                    disabled={busyId === "bulk"}
                    onClick={() => void handleBulkAction("publish", selectedBulkItems)}
                  >
                    Publish
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary small"
                    disabled={busyId === "bulk"}
                    onClick={() => void handleBulkAction("archive", selectedBulkItems)}
                  >
                    Archive
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-ghost small"
                style={{ color: "var(--orange)" }}
                disabled={busyId === "bulk"}
                onClick={() => setToDelete({ bulk: selectedBulkItems })}
              >
                Delete selected
              </button>
              <button
                type="button"
                className="btn btn-ghost small"
                onClick={() => setSelectedKeys(new Set())}
              >
                Clear
              </button>
            </div>
          </div>
        )}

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

        {/* TAB 1: Revision Sheets */}
        {activeTab === "revision" && (
          <ul className="tch-list">
            {loading && filteredRevisions.length === 0 ? (
              <li><SkeletonList label="Loading revision sheets" /></li>
            ) : filteredRevisions.length === 0 ? (
              <li className="tch-item" style={{ justifyContent: "center", padding: "2rem" }}>
                <span className="muted">No revision sheets found for the selected class filter.</span>
              </li>
            ) : (
              filteredRevisions.map((item) => {
                const isEditing = editingId === item.id;
                const selKey = `revision:${item.id}`;
                return (
                  <li key={item.id} className="tch-item tch-col">
                    {isEditing ? (
                      <div style={{ display: "grid", gap: "0.65rem", width: "100%" }}>
                        <div className="tch-up">
                          <div>
                            <label className="tch-label">Title</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.title}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, title: e.target.value }))
                              }
                            />
                          </div>
                          <div className="adm-edit-grid">
                            <div>
                              <label className="tch-label">Class</label>
                              <Select
                                className="tch-input"
                                value={editDraft.classLevel}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    classLevel: Number(e.target.value) === 12 ? 12 : 10,
                                  }))
                                }
                              >
                                <option value={10}>10</option>
                                <option value={12}>12</option>
                              </Select>
                            </div>
                            <div>
                              <label className="tch-label">Subject</label>
                              <input
                                type="text"
                                className="tch-input"
                                value={editDraft.subject}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, subject: e.target.value }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                        <div className="adm-edit-grid">
                          <div>
                            <label className="tch-label">Chapter Name</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.chapterName ?? ""}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, chapterName: e.target.value }))
                              }
                            />
                          </div>
                          <div>
                            <label className="tch-label">Storage Path (.pdf)</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.storagePath ?? ""}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, storagePath: e.target.value }))
                              }
                            />
                          </div>
                        </div>
                        <div className="adm-form-actions">
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary small"
                            disabled={busyId === item.id}
                            onClick={() => void handleSaveEdit(item.id)}
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="tch-item-top">
                        <div className="adm-item-select-wrap">
                          <input
                            type="checkbox"
                            className="adm-check"
                            aria-label={`Select ${item.title}`}
                            checked={selectedKeys.has(selKey)}
                            onChange={() => toggleSelection(selKey)}
                          />
                          <div className="adm-item-copy">
                            <strong>{item.title}</strong>
                            <span className="tch-class">Class {item.classLevel}</span>
                            <span className="tch-class">{item.subject}</span>
                            {!item.isPublished && (
                              <span className="tch-tag mid" style={{ marginLeft: "0.4rem" }}>
                                Archived
                              </span>
                            )}
                            {item.hasBrokenLink && (
                              <span className="tch-tag mid" style={{ marginLeft: "0.4rem" }}>
                                File missing
                              </span>
                            )}
                            <small>
                              {item.chapterName} · File:{" "}
                              <code>{item.storagePath || "stored with the app"}</code>
                            </small>
                          </div>
                        </div>

                        <div className="tch-actions" style={{ flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() =>
                              void openPdfPreview({
                                title: item.title,
                                url: item.pdfUrl,
                                bucket: item.storageBucket,
                                storagePath: item.storagePath,
                              })
                            }
                          >
                            Preview PDF
                          </button>
                          {item.storagePath && (
                            <button
                              type="button"
                              className="btn btn-ghost small"
                              onClick={() =>
                                void handleDownloadPdf(item.storageBucket, item.storagePath)
                              }
                            >
                              Download
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditDraft({
                                itemType: "revision",
                                title: item.title,
                                classLevel: item.classLevel,
                                subject: item.subject,
                                chapterName: item.chapterName,
                                storagePath: item.storagePath,
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            onClick={() =>
                              setReplaceTarget({
                                id: item.id,
                                itemType: "revision",
                                title: item.title,
                              })
                            }
                          >
                            Replace PDF
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleTogglePublish(
                                item.id,
                                "revision",
                                item.isPublished,
                                item.title
                              )
                            }
                          >
                            {item.isPublished ? "Archive" : "Publish"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            style={{ color: "var(--orange)" }}
                            disabled={busyId === item.id}
                            onClick={() =>
                              setToDelete({
                                id: item.id,
                                itemType: "revision",
                                title: item.title,
                              })
                            }
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        )}

        {/* TAB 2: PYQ Papers */}
        {activeTab === "pyq" && (
          <ul className="tch-list">
            {loading && filteredPyqs.length === 0 ? (
              <li><SkeletonList label="Loading PYQ papers" /></li>
            ) : filteredPyqs.length === 0 ? (
              <li className="tch-item" style={{ justifyContent: "center", padding: "2rem" }}>
                <span className="muted">
                  No PYQ papers found for the selected class filter. Click &ldquo;+ Add PYQ Paper&rdquo; above to upload one.
                </span>
              </li>
            ) : (
              filteredPyqs.map((paper) => {
                const isEditing = editingId === paper.id;
                const selKey = `pyq:${paper.id}`;
                return (
                  <li key={paper.id} className="tch-item tch-col">
                    {isEditing ? (
                      <div style={{ display: "grid", gap: "0.65rem", width: "100%" }}>
                        <div className="tch-up">
                          <div>
                            <label className="tch-label">Paper Title</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.title}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, title: e.target.value }))
                              }
                            />
                          </div>
                          <div className="adm-edit-grid-3">
                            <div>
                              <label className="tch-label">Class</label>
                              <Select
                                className="tch-input"
                                value={editDraft.classLevel}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    classLevel: Number(e.target.value) === 12 ? 12 : 10,
                                  }))
                                }
                              >
                                <option value={10}>10</option>
                                <option value={12}>12</option>
                              </Select>
                            </div>
                            <div>
                              <label className="tch-label">Subject</label>
                              <input
                                type="text"
                                className="tch-input"
                                value={editDraft.subject}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, subject: e.target.value }))
                                }
                              />
                            </div>
                            <div>
                              <label className="tch-label">Year</label>
                              <input
                                type="number"
                                className="tch-input"
                                value={editDraft.year ?? CURRENT_YEAR}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    year: Number(e.target.value) || CURRENT_YEAR,
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                        <div className="adm-edit-grid">
                          <div>
                            <label className="tch-label">Source Label</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.sourceLabel ?? "verified-pyq"}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, sourceLabel: e.target.value }))
                              }
                            />
                          </div>
                          <div>
                            <label className="tch-label">Storage Path (.pdf)</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.storagePath ?? ""}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, storagePath: e.target.value }))
                              }
                            />
                          </div>
                        </div>
                        <div className="adm-form-actions">
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary small"
                            disabled={busyId === paper.id}
                            onClick={() => void handleSaveEdit(paper.id)}
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="tch-item-top">
                        <div className="adm-item-select-wrap">
                          <input
                            type="checkbox"
                            className="adm-check"
                            aria-label={`Select ${paper.title}`}
                            checked={selectedKeys.has(selKey)}
                            onChange={() => toggleSelection(selKey)}
                          />
                          <div className="adm-item-copy">
                            <strong>{paper.title}</strong>
                            <span className="tch-class">Class {paper.classLevel}</span>
                            <span className="tch-class">{paper.subject}</span>
                            <span className="tch-class">{paper.year}</span>
                            {paper.sourceLabel && (
                              <span className="tch-tag ok" style={{ marginLeft: "0.35rem" }}>
                                {paper.sourceLabel}
                              </span>
                            )}
                            {paper.hasBrokenLink && (
                              <span className="tch-tag mid" style={{ marginLeft: "0.4rem" }}>
                                File missing
                              </span>
                            )}
                            <small>
                              Bucket: <code>{paper.storageBucket}</code> · Path:{" "}
                              <code>{paper.storagePath}</code>
                            </small>
                          </div>
                        </div>

                        <div className="tch-actions" style={{ flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() =>
                              void openPdfPreview({
                                title: paper.title,
                                url: paper.pdfUrl,
                                bucket: paper.storageBucket,
                                storagePath: paper.storagePath,
                              })
                            }
                          >
                            Preview PDF
                          </button>
                          {paper.storagePath && (
                            <button
                              type="button"
                              className="btn btn-ghost small"
                              onClick={() =>
                                void handleDownloadPdf(paper.storageBucket, paper.storagePath)
                              }
                            >
                              Download
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => {
                              setEditingId(paper.id);
                              setEditDraft({
                                itemType: "pyq",
                                title: paper.title,
                                classLevel: paper.classLevel,
                                subject: paper.subject,
                                year: paper.year,
                                sourceLabel: paper.sourceLabel ?? "verified-pyq",
                                storagePath: paper.storagePath,
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            onClick={() =>
                              setReplaceTarget({
                                id: paper.id,
                                itemType: "pyq",
                                title: paper.title,
                              })
                            }
                          >
                            Replace PDF
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            style={{ color: "var(--orange)" }}
                            disabled={busyId === paper.id}
                            onClick={() =>
                              setToDelete({
                                id: paper.id,
                                itemType: "pyq",
                                title: paper.title,
                              })
                            }
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        )}

        {/* TAB 3: Mock Tests */}
        {activeTab === "mock" && (
          <ul className="tch-list">
            {loading && filteredMocks.length === 0 ? (
              <li><SkeletonList label="Loading mock tests" /></li>
            ) : filteredMocks.length === 0 ? (
              <li className="tch-item" style={{ justifyContent: "center", padding: "2rem" }}>
                <span className="muted">No mock tests found for the selected class filter.</span>
              </li>
            ) : (
              filteredMocks.map((mock) => {
                const isEditing = editingId === mock.id;
                const selKey = `mock:${mock.id}`;
                return (
                  <li key={mock.id} className="tch-item tch-col">
                    {isEditing ? (
                      <div style={{ display: "grid", gap: "0.65rem", width: "100%" }}>
                        <div className="tch-up">
                          <div>
                            <label className="tch-label">Mock Test Title</label>
                            <input
                              type="text"
                              className="tch-input"
                              value={editDraft.title}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, title: e.target.value }))
                              }
                            />
                          </div>
                          <div className="adm-edit-grid">
                            <div>
                              <label className="tch-label">Class</label>
                              <Select
                                className="tch-input"
                                value={editDraft.classLevel}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    classLevel: Number(e.target.value) === 12 ? 12 : 10,
                                  }))
                                }
                              >
                                <option value={10}>10</option>
                                <option value={12}>12</option>
                              </Select>
                            </div>
                            <div>
                              <label className="tch-label">Subject ID / Name</label>
                              <input
                                type="text"
                                className="tch-input"
                                value={editDraft.subject}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, subject: e.target.value }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                        <div className="adm-edit-grid">
                          <div>
                            <label className="tch-label">Duration (minutes)</label>
                            <input
                              type="number"
                              min={5}
                              max={300}
                              className="tch-input"
                              value={editDraft.durationMinutes ?? 30}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  durationMinutes: Number(e.target.value) || 30,
                                }))
                              }
                            />
                          </div>
                          <div>
                            <label className="tch-label">Test Type</label>
                            <Select
                              className="tch-input"
                              value={editDraft.mockType ?? "mock"}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  mockType: e.target.value === "revision" ? "revision" : "mock",
                                }))
                              }
                            >
                              <option value="mock">Mock Test</option>
                              <option value="revision">Revision Quiz</option>
                            </Select>
                          </div>
                        </div>
                        <div className="adm-form-actions">
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary small"
                            disabled={busyId === mock.id}
                            onClick={() => void handleSaveEdit(mock.id)}
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="tch-item-top">
                        <div className="adm-item-select-wrap">
                          <input
                            type="checkbox"
                            className="adm-check"
                            aria-label={`Select ${mock.title}`}
                            checked={selectedKeys.has(selKey)}
                            onChange={() => toggleSelection(selKey)}
                          />
                          <div className="adm-item-copy">
                            <strong>{mock.title}</strong>
                            <span className="tch-class">Class {mock.classLevel}</span>
                            <span className="tch-class">{mock.subject}</span>
                            <span
                              className={`tch-tag ${mock.isPublished ? "ok" : "mid"}`}
                              style={{ marginLeft: "0.4rem" }}
                            >
                              {mock.isPublished ? "Published" : "Archived"}
                            </span>
                            <small>
                              {count(mock.questionCount, "question")} · {count(mock.totalMarks, "mark")} · {mock.durationMinutes} min
                            </small>
                          </div>
                        </div>

                        <div className="tch-actions" style={{ flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            onClick={() => {
                              setEditingId(mock.id);
                              setEditDraft({
                                itemType: "mock",
                                title: mock.title,
                                classLevel: mock.classLevel,
                                subject: mock.subject,
                                durationMinutes: mock.durationMinutes,
                                mockType: mock.type ?? "mock",
                              });
                            }}
                          >
                            Edit details
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary small"
                            disabled={busyId === mock.id}
                            onClick={() =>
                              void handleTogglePublish(
                                mock.id,
                                "mock",
                                mock.isPublished,
                                mock.title
                              )
                            }
                          >
                            {mock.isPublished ? "Archive" : "Publish again"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost small"
                            style={{ color: "var(--orange)" }}
                            disabled={busyId === mock.id}
                            onClick={() =>
                              setToDelete({
                                id: mock.id,
                                itemType: "mock",
                                title: mock.title,
                              })
                            }
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        )}

        {/* TAB 4: Orphaned Storage & Broken DB Links */}
        {activeTab === "orphans" && (
          <div style={{ display: "grid", gap: "1rem" }}>
            {adoptOrphan && (
              <form onSubmit={handleAdoptOrphanSubmit} className="adm-upload-drawer">
                <div className="row-between" style={{ gap: "0.75rem", marginBottom: "0.65rem" }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: "1rem" }}>
                      Register Unused File in Database
                    </h3>
                    <small className="muted">
                      Bucket: <code>{adoptOrphan.orphan.bucket}</code> · Path:{" "}
                      <code>{adoptOrphan.orphan.path}</code>
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost small"
                    onClick={() => setAdoptOrphan(null)}
                  >
                    Cancel
                  </button>
                </div>

                <div className="adm-edit-grid-3">
                  <div>
                    <label className="tch-label">Title</label>
                    <input
                      type="text"
                      className="tch-input"
                      value={adoptOrphan.title}
                      onChange={(e) =>
                        setAdoptOrphan((prev) =>
                          prev ? { ...prev, title: e.target.value } : null
                        )
                      }
                    />
                  </div>
                  <div>
                    <label className="tch-label">Class</label>
                    <Select
                      className="tch-input"
                      value={adoptOrphan.classLevel}
                      onChange={(e) =>
                        setAdoptOrphan((prev) =>
                          prev
                            ? { ...prev, classLevel: Number(e.target.value) === 12 ? 12 : 10 }
                            : null
                        )
                      }
                    >
                      <option value={10}>10</option>
                      <option value={12}>12</option>
                    </Select>
                  </div>
                  <div>
                    <label className="tch-label">Subject</label>
                    <Select
                      className="tch-input"
                      value={
                        adoptOrphan.targetType === "pyq"
                          ? selectedAdoptPyqSubject?.id ?? ""
                          : adoptOrphan.subject
                      }
                      onChange={(e) =>
                        setAdoptOrphan((prev) =>
                          prev ? { ...prev, subject: e.target.value } : null
                        )
                      }
                      disabled={
                        adoptOrphan.targetType === "pyq" &&
                        (pyqSubjectsLoading || adoptPyqSubjects.length === 0)
                      }
                    >
                      {adoptOrphan.targetType === "pyq" ? (
                        adoptPyqSubjects.length === 0 ? (
                          <option value="">
                            {pyqSubjectsLoading ? "Loading subjects..." : "No subjects available"}
                          </option>
                        ) : (
                          adoptPyqSubjects.map((subject) => (
                            <option key={subject.id} value={subject.id}>
                              {subject.name}
                            </option>
                          ))
                        )
                      ) : (
                        SUBJECTS_BY_CLASS[adoptOrphan.classLevel].map((subject) => (
                          <option key={subject.slug} value={subject.slug}>
                            {subject.name}
                          </option>
                        ))
                      )}
                    </Select>
                    {adoptOrphan.targetType === "pyq" && pyqSubjectsError && (
                      <small className="notice" role="alert">{pyqSubjectsError}</small>
                    )}
                  </div>
                </div>

                {adoptOrphan.targetType === "pyq" ? (
                  <div style={{ marginTop: "0.5rem", maxWidth: "220px" }}>
                    <label className="tch-label">Exam Year</label>
                    <input
                      type="number"
                      className="tch-input"
                      value={adoptOrphan.year}
                      onChange={(e) =>
                        setAdoptOrphan((prev) =>
                          prev ? { ...prev, year: Number(e.target.value) || CURRENT_YEAR } : null
                        )
                      }
                    />
                  </div>
                ) : (
                  <div style={{ marginTop: "0.5rem" }}>
                    <label className="tch-label">Chapter Name</label>
                    <input
                      type="text"
                      className="tch-input"
                      value={adoptOrphan.chapterName}
                      onChange={(e) =>
                        setAdoptOrphan((prev) =>
                          prev ? { ...prev, chapterName: e.target.value } : null
                        )
                      }
                    />
                  </div>
                )}

                <div className="adm-form-actions" style={{ marginTop: "0.75rem" }}>
                  <button
                    type="button"
                    className="btn btn-secondary small"
                    onClick={() => setAdoptOrphan(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary small"
                    disabled={busyId === adoptOrphan.orphan.id}
                  >
                    {busyId === adoptOrphan.orphan.id
                      ? "Registering..."
                      : adoptOrphan.targetType === "pyq"
                      ? "Register as PYQ Paper"
                      : "Register as Revision Sheet"}
                  </button>
                </div>
              </form>
            )}

            {loading && orphanedFiles.length === 0 && brokenLinks.length === 0 ? (
              <SkeletonList label="Checking files" />
            ) : orphanedFiles.length === 0 && brokenLinks.length === 0 ? (
              <div
                className="tch-item"
                style={{ justifyContent: "center", padding: "2rem" }}
              >
                <span className="muted">
                  {checked ? "Every file matches its record. No leftover files or broken links found." : "The files could not be checked."}
                </span>
              </div>
            ) : (
              <>
                {orphanedFiles.length > 0 && (
                  <div>
                    <div className="row-between" style={{ marginBottom: "0.5rem", gap: "0.75rem" }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: "1rem" }}>
                          Unused files ({orphanedFiles.length})
                        </h3>
                        <small className="muted">
                          Uploaded files in storage that no sheet or paper uses yet. You can register or delete them.
                        </small>
                      </div>
                      {summary.orphanedFilesCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost small"
                          style={{ color: "var(--orange)" }}
                          disabled={busyId === "purge_orphans"}
                          onClick={() => setToDelete({ all: true })}
                        >
                          Delete all unused files
                        </button>
                      )}
                    </div>
                    <ul className="tch-list">
                      {orphanedFiles.map((orp) => {
                        const selKey = `orphan:${orp.id}`;
                        const inferredType: "pyq" | "revision" =
                          orp.bucket === "PYQS" ? "pyq" : "revision";
                        return (
                          <li key={orp.id} className="tch-item">
                            <div className="adm-item-select-wrap">
                              <input
                                type="checkbox"
                                className="adm-check"
                                aria-label={`Select ${orp.name}`}
                                checked={selectedKeys.has(selKey)}
                                onChange={() => toggleSelection(selKey)}
                              />
                              <div className="adm-item-copy">
                                <strong>{orp.name}</strong>
                                <span className="tch-class">{orp.bucket}</span>
                                {orp.classLevel && (
                                  <span className="tch-class">Class {orp.classLevel}</span>
                                )}
                                <small>
                                  {Math.max(1, Math.round(orp.size / 1024))} KB ·{" "}
                                  <code>{orp.path}</code>
                                </small>
                              </div>
                            </div>
                            <div className="tch-actions" style={{ flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn btn-secondary small"
                                onClick={() =>
                                  void openPdfPreview({
                                    title: orp.name,
                                    url: orp.previewUrl,
                                    bucket: orp.bucket,
                                    storagePath: orp.path,
                                  })
                                }
                              >
                                Preview PDF
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost small"
                                onClick={() => void handleDownloadPdf(orp.bucket, orp.path)}
                              >
                                Download
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary small"
                                onClick={() =>
                                  setAdoptOrphan({
                                    orphan: orp,
                                    targetType: inferredType,
                                    title: orp.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "),
                                    classLevel: orp.classLevel ?? 10,
                                    subject:
                                      pyqSubjects.find((subject) => subject.classLevel === (orp.classLevel ?? 10))
                                        ?.id ?? "",
                                    year: CURRENT_YEAR,
                                    chapterName: orp.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "),
                                  })
                                }
                              >
                                Register in DB
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost small"
                                style={{ color: "var(--orange)" }}
                                disabled={busyId === orp.id}
                                onClick={() =>
                                  setToDelete({
                                    id: orp.id,
                                    itemType: "orphan",
                                    title: orp.name,
                                    bucket: orp.bucket,
                                    storagePath: orp.path,
                                  })
                                }
                              >
                                Delete file
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {brokenLinks.length > 0 && (
                  <div>
                    <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>
                      Missing files ({brokenLinks.length})
                    </h3>
                    <ul className="tch-list">
                      {brokenLinks.map((brk) => (
                        <li key={brk.id} className="tch-item">
                          <div className="adm-item-copy">
                            <strong>{brk.title}</strong>
                            <span className="tch-class">
                              Class {brk.classLevel} · {brk.subject}
                            </span>
                            <span className="tch-tag mid" style={{ marginLeft: "0.4rem" }}>
                              File missing
                            </span>
                            <small>
                              Expected in <code>{brk.bucket}</code>:{" "}
                              <code>{brk.storagePath}</code>
                            </small>
                          </div>
                          <div className="tch-actions" style={{ flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="btn btn-secondary small"
                              onClick={() =>
                                setReplaceTarget({
                                  id: brk.id,
                                  itemType: brk.itemType,
                                  title: brk.title,
                                })
                              }
                            >
                              Upload replacement PDF
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost small"
                              style={{ color: "var(--orange)" }}
                              onClick={() =>
                                setToDelete({
                                  id: brk.id,
                                  itemType: brk.itemType,
                                  title: brk.title,
                                })
                              }
                            >
                              Remove broken record
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {toDelete && (
        <ConfirmDialog
          tone="danger"
          title={
            "all" in toDelete
              ? `Delete ${count(summary.orphanedFilesCount, "unused file")}?`
              : "bulk" in toDelete
              ? `Delete ${count(toDelete.bulk.length, "selected item")}?`
              : `Delete "${toDelete.title}"?`
          }
          confirmLabel="Delete"
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            const target = toDelete;
            setToDelete(null);
            if ("all" in target) {
              void handlePurgeOrphans();
            } else if ("bulk" in target) {
              void handleBulkAction("delete", target.bulk);
            } else {
              void handleDeleteItem(target);
            }
          }}
        >
          <p>
            {"all" in toDelete
              ? "Files that no revision sheet or paper uses will be removed from storage. This cannot be undone."
              : "bulk" in toDelete
              ? "All selected records and their associated storage files will be permanently removed. This cannot be undone."
              : toDelete.itemType === "orphan"
              ? "The file will be removed from storage. This cannot be undone."
              : "It will be removed for all students. This cannot be undone."}
          </p>
        </ConfirmDialog>
      )}

      {/* View-Only PDF Preview Modal (#toolbar=0) */}
      {previewPdf && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-preview-title"
          className="adm-modal adm-modal--pdf"
        >
          <div className="card tch-block adm-pdf-card">
            <div className="adm-pdf-head">
              <div className="adm-item-copy">
                <h3 id="pdf-preview-title" style={{ margin: 0, fontSize: "1.1rem" }}>
                  {previewPdf.title}
                </h3>
                <small className="muted">Preview only</small>
              </div>
              <button
                type="button"
                className="btn btn-secondary small"
                onClick={() => setPreviewPdf(null)}
              >
                Close Preview
              </button>
            </div>

            <div className="adm-pdf-frame">
              {previewPdf.loading ? (
                <p className="muted" role="status">
                  Preparing secure PDF preview…
                </p>
              ) : (
                <iframe
                  loading="lazy"
                  title={`PDF Preview: ${previewPdf.title}`}
                  src={`${previewPdf.url}#toolbar=0&navpanes=0&scrollbar=1`}
                  style={{ width: "100%", height: "100%", border: "none" }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
