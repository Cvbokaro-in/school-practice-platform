"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon from "@/components/Icon";
import CardDoodle from "@/components/CardDoodle";
import { useSession } from "@/components/session";
import { apiCall, getAccessToken } from "@/lib/apiAuth";
import { packScanFiles, type ScanFile } from "@/lib/scanFiles";
import MathText from "@/components/MathText";
import { MathInput, MathKeys } from "@/components/teacher/MathField";
import ScanFiles from "@/components/teacher/ScanFiles";
import { useClassChoice, useTeacherSubject } from "@/components/teacher/teacher";
import { subjects as allSubjects } from "@/data/contentMeta";
import {
  createMock,
  deleteMock,
  fetchMocks,
  getInitialMocks,
  MAX_MCQ_OPTIONS,
  MAX_MOCK_DURATION_MINUTES,
  MAX_MOCK_QUESTIONS,
  MIN_MCQ_OPTIONS,
  MIN_MOCK_DURATION_MINUTES,
  MIN_MOCK_QUESTIONS,
} from "@/lib/mocks";
import type { Test } from "@/lib/types";
import { count } from "@/lib/format";
import { readSymbolCodes } from "@/lib/mathText";
import Select from "@/components/ui/Select";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import SkeletonList from "@/components/SkeletonList";
import type { AnswerAskItem, GivenAnswer } from "@/components/teacher/ScanAnswerDialog";

/* Opened rarely, so its code is fetched the first time it is needed. */
const ScanAnswerDialog = dynamic(() => import("@/components/teacher/ScanAnswerDialog"), { ssr: false });

type DraftQuestion = {
  uid: string;
  type: "mcq" | "short-answer";
  text: string;
  marks: number;
  chapterId: string;
  options: string[];
  correctOptionIndex: number;
  sampleAnswer: string;
  explanation: string;
  /** From a scanned paper with no answer marked: the teacher still has to set the answer. */
  needsAnswer?: boolean;
  /** The AI could not read part of this question clearly. */
  unclear?: boolean;
  suggestedOptionIndex?: number;
  suggestedAnswer?: string;
  /** Why the answer on the scanned paper may be wrong. Cleared once the teacher confirms or changes it. */
  answerDoubt?: string;
  /** The question needs a figure students will not see: the figure in words. */
  figure?: string;
};

type AiDrafted = Omit<DraftQuestion, "uid" | "chapterId" | "needsAnswer"> & { answerMissing?: boolean; number?: string };

type AiResult = { questions: AiDrafted[]; found?: number; notUpright?: number[] };

/** Tall enough to read a long question without scrolling inside a tiny box. */
const rowsFor = (text: string, min: number) =>
  Math.min(12, Math.max(min, text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 70)), 0)));

function makeDraftQuestion(
  type: "mcq" | "short-answer" = "mcq",
  chapterId: string = ""
): DraftQuestion {
  return {
    uid: `dq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    text: "",
    marks: type === "mcq" ? 1 : 2,
    chapterId,
    options: ["", "", "", ""],
    correctOptionIndex: 0,
    sampleAnswer: "",
    explanation: "",
  };
}

/** Drafts saved before symbol codes were read properly still hold them, so fix them when the draft is opened. */
function cleanDraft(q: DraftQuestion): DraftQuestion {
  const read = (v: unknown) => (typeof v === "string" ? readSymbolCodes(v) : "");
  return {
    ...q,
    text: read(q.text),
    options: Array.isArray(q.options) ? q.options.map(read) : [],
    sampleAnswer: read(q.sampleAnswer),
    explanation: read(q.explanation),
    ...(q.suggestedAnswer ? { suggestedAnswer: read(q.suggestedAnswer) } : {}),
  };
}

export default function MockUploadPage() {
  const session = useSession();
  const { sel } = useClassChoice();
  const teacherSubject = useTeacherSubject();
  const pathname = usePathname() ?? "";
  const basePrefix = "/professor";

  // Class level: strictly Class 10 or Class 12 (no section option — given to all students of the class)
  const [classLevel, setClassLevel] = useState<10 | 12>(() =>
    sel.startsWith("12") ? 12 : 10
  );

  const classSubjects = useMemo(
    () => allSubjects.filter((s) => s.classLevel === classLevel),
    [classLevel]
  );

  const defaultSubjectForClass = useMemo(() => {
    const teacherSubj = teacherSubject.toLowerCase();
    const matched = classSubjects.find(
      (s) =>
        s.name.toLowerCase().includes(teacherSubj) ||
        teacherSubj.includes(s.name.toLowerCase())
    );
    return matched ?? classSubjects[0];
  }, [classSubjects, teacherSubject]);

  const [subjectId, setSubjectId] = useState<string>(
    () => defaultSubjectForClass?.id ?? "maths-10"
  );

  const currentSubject = useMemo(
    () => classSubjects.find((s) => s.id === subjectId) ?? classSubjects[0],
    [classSubjects, subjectId]
  );

  const [chapterId, setChapterId] = useState<string>(
    () => currentSubject?.chapters?.[0]?.id ?? "linear-equations"
  );

  // Sync subject and chapter when classLevel changes
  useEffect(() => {
    const validSubj = classSubjects.find((s) => s.id === subjectId);
    const nextSubj = validSubj ?? defaultSubjectForClass ?? classSubjects[0];
    if (nextSubj && nextSubj.id !== subjectId) {
      setSubjectId(nextSubj.id);
      const nextChap = nextSubj.chapters?.[0]?.id ?? "";
      setChapterId(nextChap);
    }
  }, [classLevel, classSubjects, defaultSubjectForClass, subjectId]);

  useEffect(() => {
    if (currentSubject) {
      const hasChap = currentSubject.chapters.some((c) => c.id === chapterId);
      if (!hasChap && currentSubject.chapters[0]) {
        setChapterId(currentSubject.chapters[0].id);
      }
    }
  }, [currentSubject, chapterId]);

  const [title, setTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<number>(15);
  const [questions, setQuestions] = useState<DraftQuestion[]>(() => [
    makeDraftQuestion("mcq", "linear-equations"),
  ]);

  // ---- Draft autosave: a refresh or a closed tab must not lose a half-built paper ----
  const draftKey = `boardprep.mockDraft.v1:${session.userId}`;
  const draftLoaded = useRef(false);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      const d = raw ? JSON.parse(raw) : null;
      if (d && Array.isArray(d.questions) && d.questions.length > 0) {
        const hasWork = Boolean(d.title?.trim()) || d.questions.some((q: DraftQuestion) => q.text?.trim());
        if (hasWork) {
          if (d.classLevel === 10 || d.classLevel === 12) setClassLevel(d.classLevel);
          if (typeof d.subjectId === "string") setSubjectId(d.subjectId);
          if (typeof d.chapterId === "string") setChapterId(d.chapterId);
          if (typeof d.title === "string") setTitle(d.title);
          if (Number.isFinite(d.durationMinutes)) setDurationMinutes(d.durationMinutes);
          setQuestions(d.questions.slice(0, MAX_MOCK_QUESTIONS).map(cleanDraft));
          setRestoredAt(Number(d.savedAt) || Date.now());
        }
      }
    } catch {
      /* a broken draft is ignored */
    }
    draftLoaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  function clearDraft() {
    try {
      localStorage.removeItem(draftKey);
    } catch {
      /* storage unavailable */
    }
    setRestoredAt(null);
  }

  function startFresh() {
    clearDraft();
    setTitle("");
    setDurationMinutes(15);
    setQuestions([makeDraftQuestion("mcq", chapterId)]);
    setError(null);
    setErrorUid(null);
  }

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The question the last publish error is about, so it can be highlighted. */
  const [errorUid, setErrorUid] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastCreatedTest, setLastCreatedTest] = useState<Test | null>(null);

  const [uploadedMocks, setUploadedMocks] = useState<Test[]>(() =>
    getInitialMocks({ type: "mock" })
  );
  const [loadingMocks, setLoadingMocks] = useState(true);
  const [deleteCandidate, setDeleteCandidate] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const loadMocks = async () => {
    setUploadedMocks(getInitialMocks({ type: "mock" }));
    try {
      const { tests } = await fetchMocks({ type: "mock" }, (synced) => {
        if (synced.tests && synced.tests.length > 0) {
          setUploadedMocks(synced.tests);
        }
      });
      if (tests && tests.length > 0) {
        setUploadedMocks(tests);
      }
    } catch {
      // Initial mocks are already displayed
    } finally {
      setLoadingMocks(false);
    }
  };

  useEffect(() => {
    void loadMocks();
  }, []);

  useEffect(() => {
    if (!draftLoaded.current) return;
    const t = window.setTimeout(() => {
      try {
        const empty = !title.trim() && questions.every((q) => !q.text.trim());
        if (empty) localStorage.removeItem(draftKey);
        else
          localStorage.setItem(
            draftKey,
            JSON.stringify({ classLevel, subjectId, chapterId, title, durationMinutes, questions, savedAt: Date.now() })
          );
      } catch {
        /* storage full or blocked: autosave is best effort */
      }
    }, 500);
    return () => window.clearTimeout(t);
  }, [draftKey, classLevel, subjectId, chapterId, title, durationMinutes, questions]);

  // AI drafting: the teacher uploads photos or a PDF, the AI writes DRAFT questions, the teacher edits and publishes as usual.
  const [aiFiles, setAiFiles] = useState<ScanFile[]>([]);
  const [aiMode, setAiMode] = useState<"scan" | "generate">("scan");
  const [aiKind, setAiKind] = useState<"mixed" | "mcq" | "subjective">("mixed");
  const [askUids, setAskUids] = useState<string[] | null>(null);
  const [aiCount, setAiCount] = useState(10);
  const [aiNotes, setAiNotes] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  /** Read, but not added yet: some pages may be upside down, which garbles maths. The teacher looks and decides. */
  const [held, setHeld] = useState<{ res: AiResult; pages: number[] } | null>(null);
  const [aiMsg, setAiMsg] = useState<string | null>(null);

  async function draftWithAi() {
    if (aiBusy || aiFiles.length === 0) return;
    setAiBusy(true);
    setAiMsg(null);
    setHeld(null);
    try {
      const files = await packScanFiles(aiFiles);
      const token = await getAccessToken();
      const res = await apiCall<AiResult>("/api/ai/draft-questions", token, {
        method: "POST",
        body: {
          mode: aiMode,
          classLevel,
          subject: currentSubject?.name ?? teacherSubject,
          kind: aiKind,
          count: aiCount,
          notes: aiNotes,
          files,
        },
        timeoutMs: 150_000,
      });
      const turned = (res?.notUpright ?? []).filter((n) => aiFiles[n - 1]?.kind === "image");
      if (res && turned.length > 0) {
        setHeld({ res, pages: turned });
        return;
      }
      addDrafted(res);
    } catch (err) {
      setAiMsg(err instanceof Error ? err.message : "The AI could not draft questions right now.");
    } finally {
      setAiBusy(false);
    }
  }

  /** Puts what the AI read into the list below, as drafts. */
  function addDrafted(res: AiResult | null) {
    setHeld(null);
    const drafted: DraftQuestion[] = (res?.questions ?? []).map((q) => {
      const base = makeDraftQuestion(q.type, chapterId);
      const options = q.type === "mcq" ? q.options.slice(0, MAX_MCQ_OPTIONS) : base.options;
      const sug = q.suggestedOptionIndex;
      return {
        ...base,
        text: q.text,
        marks: q.marks,
        options,
        // -1 means "no answer marked on the paper": no option is pre-selected
        correctOptionIndex: q.correctOptionIndex < options.length ? q.correctOptionIndex : -1,
        sampleAnswer: q.sampleAnswer,
        explanation: q.explanation,
        needsAnswer: Boolean(q.answerMissing),
        unclear: Boolean(q.unclear),
        suggestedOptionIndex: sug != null && sug >= 0 && sug < options.length ? sug : undefined,
        suggestedAnswer: q.suggestedAnswer || undefined,
        answerDoubt: q.answerDoubt || undefined,
        figure: q.figure || undefined,
      };
    });
    if (drafted.length === 0) {
      setAiMsg("The AI did not return any questions. Try a clearer photo.");
      return;
    }
    const blank = questions.length === 1 && !questions[0].text.trim();
    const kept = blank ? [] : questions;
    const room = Math.max(0, MAX_MOCK_QUESTIONS - kept.length);
    const added = drafted.slice(0, room);
    setQuestions([...kept, ...added]);
    if (drafted.length <= room) setAiFiles([]); // otherwise keep the pages, so the rest can be scanned next
    const left = Math.max(drafted.length, aiMode === "scan" ? res?.found ?? 0 : 0) - added.length;
    const nextNumber = res?.questions[added.length]?.number?.replace(/^q(?:uestion)?\.?\s*/i, "");
    const doubts = added.filter((q) => q.answerDoubt).length;
    const figures = added.filter((q) => q.figure).length;
    const missing = added.filter((q) => q.needsAnswer);
    const unclear = added.filter((q) => q.unclear).length;
    setAiMsg(
      (aiMode === "scan"
        ? `Scanned ${added.length} question${added.length === 1 ? "" : "s"} from the paper into the list below.`
        : `Added ${added.length} draft question${added.length === 1 ? "" : "s"} below.`) +
        (left > 0
          ? ` ${left} more did not fit (a mock test holds up to ${MAX_MOCK_QUESTIONS}).` +
            (nextNumber ? ` Publish this one, then scan again with the note "from question ${nextNumber}".` : "")
          : "") +
        (doubts > 0 ? ` ${doubts} ${doubts === 1 ? "has an answer" : "have answers"} that may be wrong on the paper: check ${doubts === 1 ? "it" : "them"}.` : "") +
        (figures > 0 ? ` ${figures} ${figures === 1 ? "needs a figure" : "need figures"} that students will not see.` : "") +
        (unclear > 0 ? ` ${unclear} could not be read clearly: check the wording of those.` : "") +
        (missing.length > 0 ? ` ${missing.length} had no answer marked.` : "") +
        " Read each one before you publish."
    );
    if (missing.length > 0) setAskUids(missing.map((q) => q.uid));
  }

  const totalMarks = questions.reduce((sum, q) => sum + (Number(q.marks) || 1), 0);
  const mcqCount = questions.filter((q) => q.type === "mcq").length;
  const subjectiveCount = questions.filter((q) => q.type === "short-answer").length;

  function updateQuestion(idx: number, patch: Partial<DraftQuestion>) {
    if (errorUid && questions[idx]?.uid === errorUid) setErrorUid(null);
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== idx) return q;
        const answerTouched = "correctOptionIndex" in patch || "sampleAnswer" in patch || "type" in patch;
        return withAnswerState({ ...q, ...(answerTouched ? { answerDoubt: undefined } : {}), ...patch });
      })
    );
  }

  /** A question stops "needing an answer" once it has one of the right kind. */
  function withAnswerState(q: DraftQuestion): DraftQuestion {
    if (!q.needsAnswer) return q;
    const answered = q.type === "mcq" ? q.correctOptionIndex >= 0 : q.sampleAnswer.trim().length > 0;
    return answered ? { ...q, needsAnswer: false } : q;
  }

  function saveAskedAnswers(answers: Record<string, GivenAnswer>) {
    setQuestions((prev) =>
      prev.map((q) => {
        const a = answers[q.uid];
        if (!a) return q;
        return withAnswerState({
          ...q,
          ...(a.correctOptionIndex != null ? { correctOptionIndex: a.correctOptionIndex } : {}),
          ...(a.sampleAnswer != null ? { sampleAnswer: a.sampleAnswer } : {}),
        });
      })
    );
    setAskUids(null);
  }

  const needAnswerCount = questions.filter((q) => q.needsAnswer).length;
  const askItems: AnswerAskItem[] = (askUids ?? [])
    .map((uid): AnswerAskItem | null => {
      const idx = questions.findIndex((q) => q.uid === uid);
      const q = questions[idx];
      if (!q || !q.needsAnswer) return null;
      return {
        uid: q.uid, num: idx + 1, type: q.type, text: q.text, marks: q.marks, options: q.options, unclear: q.unclear,
        suggestedOptionIndex: q.suggestedOptionIndex, suggestedAnswer: q.suggestedAnswer,
      };
    })
    .filter((x): x is AnswerAskItem => x !== null);

  function addQuestion(type: "mcq" | "short-answer" = "mcq") {
    if (questions.length >= MAX_MOCK_QUESTIONS) return;
    setQuestions((prev) => [...prev, makeDraftQuestion(type, chapterId)]);
    setError(null);
  }

  function removeQuestion(idx: number) {
    if (questions.length <= MIN_MOCK_QUESTIONS) return;
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
    setError(null);
  }

  function addOption(qIdx: number) {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length >= MAX_MCQ_OPTIONS) return q;
        return { ...q, options: [...q.options, ""] };
      })
    );
  }

  function removeOption(qIdx: number, optIdx: number) {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length <= MIN_MCQ_OPTIONS) return q;
        const nextOptions = q.options.filter((_, oi) => oi !== optIdx);
        let nextCorrect = q.correctOptionIndex;
        if (nextCorrect >= nextOptions.length) {
          nextCorrect = nextOptions.length - 1;
        } else if (nextCorrect > optIdx) {
          nextCorrect = nextCorrect - 1;
        }
        return {
          ...q,
          options: nextOptions,
          correctOptionIndex: q.correctOptionIndex < 0 ? -1 : Math.max(0, nextCorrect),
          suggestedOptionIndex: undefined,
          answerDoubt: undefined,
        };
      })
    );
  }

  function updateOptionText(qIdx: number, optIdx: number, val: string) {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOptions = q.options.map((o, oi) => (oi === optIdx ? val : o));
        return { ...q, options: nextOptions };
      })
    );
  }

  function handleDurationChange(raw: number) {
    if (Number.isNaN(raw)) return;
    const clamped = Math.min(
      MAX_MOCK_DURATION_MINUTES,
      Math.max(MIN_MOCK_DURATION_MINUTES, Math.round(raw))
    );
    setDurationMinutes(clamped);
  }

  /** Shows a publish error and takes the teacher straight to the field it is about. */
  function failAt(message: string, fieldId: string, uid: string | null = null) {
    setError(message);
    setErrorUid(uid);
    requestAnimationFrame(() => {
      const el = document.getElementById(fieldId);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      (el as HTMLElement).focus({ preventScroll: true });
    });
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorUid(null);
    setSuccessMsg(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      failAt("Give the mock test a title.", "mock-title");
      return;
    }

    if (
      durationMinutes < MIN_MOCK_DURATION_MINUTES ||
      durationMinutes > MAX_MOCK_DURATION_MINUTES
    ) {
      failAt(`Time allowed must be between ${MIN_MOCK_DURATION_MINUTES} and ${MAX_MOCK_DURATION_MINUTES} minutes.`, "mock-duration");
      return;
    }

    if (
      questions.length < MIN_MOCK_QUESTIONS ||
      questions.length > MAX_MOCK_QUESTIONS
    ) {
      setError(
        `You can include between ${MIN_MOCK_QUESTIONS} and ${MAX_MOCK_QUESTIONS} questions.`
      );
      return;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const num = i + 1;
      if (!q.text.trim()) {
        failAt(`Question ${num}: type the question.`, `q-text-${q.uid}`, q.uid);
        return;
      }
      if (q.type === "mcq") {
        if (
          q.options.length < MIN_MCQ_OPTIONS ||
          q.options.length > MAX_MCQ_OPTIONS
        ) {
          failAt(`Question ${num}: an MCQ needs ${MIN_MCQ_OPTIONS} to ${MAX_MCQ_OPTIONS} options.`, `q-${q.uid}`, q.uid);
          return;
        }
        const emptyOpt = q.options.findIndex((o) => !o.trim());
        if (emptyOpt >= 0) {
          failAt(`Question ${num}: option ${String.fromCharCode(65 + emptyOpt)} is empty.`, `opt-input-${q.uid}-${emptyOpt}`, q.uid);
          return;
        }
        if (
          q.correctOptionIndex < 0 ||
          q.correctOptionIndex >= q.options.length
        ) {
          failAt(
            q.needsAnswer
              ? `Question ${num}: the scanned paper had no answer marked. Tick the correct option.`
              : `Question ${num}: tick the correct option.`,
            `q-${q.uid}`,
            q.uid
          );
          return;
        }
      } else {
        if (!q.sampleAnswer.trim()) {
          failAt(
            q.needsAnswer
              ? `Question ${num}: the scanned paper had no answer. Type the model answer.`
              : `Question ${num}: type the model answer so the AI can mark students against it.`,
            `q-ans-${q.uid}`,
            q.uid
          );
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const created = await createMock({
        title: trimmedTitle,
        classLevel,
        subjectId: currentSubject?.id ?? subjectId,
        chapterId,
        durationMinutes,
        questions: questions.map((q) => ({
          type: q.type,
          text: q.text.trim(),
          marks: Math.max(1, Math.min(20, Number(q.marks) || (q.type === "mcq" ? 1 : 2))),
          chapterId: q.chapterId || chapterId,
          options: q.type === "mcq" ? q.options.map((o) => o.trim()) : [],
          correctOptionIndex: q.type === "mcq" ? q.correctOptionIndex : undefined,
          sampleAnswer: q.type === "short-answer" ? q.sampleAnswer.trim() : undefined,
          explanation: q.explanation.trim() || undefined,
        })),
      });

      setLastCreatedTest(created);
      setSuccessMsg(
        `Mock test "${created.title}" published for all students of Class ${created.classLevel} (${count(created.questionIds.length, "question")}, ${created.durationMinutes} min)!`
      );
      setTitle("");
      setQuestions([makeDraftQuestion("mcq", chapterId)]);
      clearDraft();
      await loadMocks();
    } catch (err: any) {
      setError(err?.message || "Could not upload mock test. Please check your inputs.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteMock(testId: string) {
    await deleteMock(testId);
    setUploadedMocks((prev) => prev.filter((t) => t.id !== testId));
    if (lastCreatedTest?.id === testId) {
      setLastCreatedTest(null);
    }
  }

  const classMocks = uploadedMocks.filter((t) => t.classLevel === classLevel);

  return (
    <div className="tch-sub-stack">
      {/* Switcher Bar between Mock Upload and Revision Sheet Upload */}
      <div className="row" style={{ gap: "0.5rem", marginBottom: "0.25rem", flexWrap: "wrap" }}>
        <span
          className="tch-chip"
          aria-pressed="true"
          style={{ cursor: "default", pointerEvents: "none" }}
        >
          <Icon name="upload" size={16} />
          <span>Mock Test Upload</span>
        </span>
        <Link
          href={`${basePrefix}/revision`}
          className="tch-chip"
          aria-pressed="false"
        >
          <Icon name="revision" size={16} />
          <span>Revision Sheet Upload →</span>
        </Link>
        <Link
          href={`${basePrefix}/pyqs`}
          className="tch-chip"
          aria-pressed="false"
        >
          <Icon name="questions" size={16} />
          <span>PYQ Paper Upload →</span>
        </Link>
      </div>

      {/* Upload Mock Test for Students */}
      <section className="card tinted a-blue has-doodle tch-block mock-form-card">
        <CardDoodle name="clip" />
        <div className="tch-block-head">
          <span className="offer-ico">
            <Icon name="upload" size={22} />
          </span>
          <div>
            <h2>New mock test</h2>
            <p className="muted tch-lead">
              A timed paper of MCQ and AI-marked subjective questions for <strong>every student in Class {classLevel}</strong>.
            </p>
          </div>
        </div>

        <form onSubmit={handlePublish} className="stack" style={{ gap: "1.1rem" }}>
          {restoredAt && (
            <div className="draft-note" role="status">
              <span>
                <strong>We restored your unsaved draft</strong>{" "}
                <span className="muted">
                  from{" "}
                  {new Date(restoredAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.
                </span>
              </span>
              <span className="row" style={{ gap: "0.4rem" }}>
                <button type="button" className="btn btn-ghost" onClick={() => setRestoredAt(null)}>
                  Keep it
                </button>
                <button type="button" className="btn btn-ghost" onClick={startFresh}>
                  Start fresh
                </button>
              </span>
            </div>
          )}
          {/* 1. Class Selection (No Section Option) */}
          <div className="tch-slot">
            <label className="tch-label" style={{ marginTop: 0 }}>
              1. Class
            </label>
            <div
              className="row"
              role="radiogroup"
              aria-label="Target Class"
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
            <small className="muted" style={{ display: "block", marginTop: "0.45rem" }}>
              Goes to all sections of Class {classLevel}.
            </small>
          </div>

          {/* 2. Subject, Chapter, Title, and Time (Max 30 mins) */}
          <div className="tch-slot">
            <label className="tch-label" style={{ marginTop: 0 }}>
              2. Details
            </label>

            <div className="tch-up" style={{ marginTop: "0.4rem" }}>
              <div>
                <label className="tch-label" htmlFor="mock-subject">
                  Subject
                </label>
                <Select
                  id="mock-subject"
                  className="tch-input"
                  value={currentSubject?.id ?? subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                >
                  {classSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (Class {s.classLevel})
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="tch-label" htmlFor="mock-chapter">
                  Chapter
                </label>
                <Select
                  id="mock-chapter"
                  className="tch-input"
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                >
                  {(currentSubject?.chapters ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="tch-up" style={{ marginTop: "0.5rem" }}>
              <div>
                <label className="tch-label" htmlFor="mock-title">
                  Title
                </label>
                <input
                  id="mock-title"
                  type="text"
                  className="tch-input"
                  maxLength={120}
                  placeholder={`e.g., Class ${classLevel} ${currentSubject?.name ?? "Maths"} Mock Test`}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <label className="tch-label" htmlFor="mock-duration">
                  Time: <strong>{durationMinutes} min</strong> <span className="muted">(up to {MAX_MOCK_DURATION_MINUTES})</span>
                </label>
                <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap", width: "100%" }}>
                  <input
                    id="mock-duration-slider"
                    type="range"
                    className="tch-range"
                    style={{ flex: "1 1 140px", minWidth: "120px" }}
                    min={MIN_MOCK_DURATION_MINUTES}
                    max={MAX_MOCK_DURATION_MINUTES}
                    value={durationMinutes}
                    onChange={(e) => handleDurationChange(Number(e.target.value))}
                  />
                  <input
                    id="mock-duration"
                    type="number"
                    className="tch-input"
                    style={{ width: "80px", textAlign: "center", flex: "none" }}
                    min={MIN_MOCK_DURATION_MINUTES}
                    max={MAX_MOCK_DURATION_MINUTES}
                    value={durationMinutes}
                    onChange={(e) => handleDurationChange(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* AI: scan a question paper, or write new questions from notes */}
          <section className="tch-item" aria-label="Create questions with AI" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.75rem" }}>
            <div>
              <strong>Add questions from a photo or PDF</strong>
              <small>
                Up to 10 photos, or PDFs of up to 3 MB. Big photos are made smaller for you. Questions go into the list below as
                drafts. Nothing is published until you check them and press Publish.
              </small>
            </div>

            <div className="scan-mode" role="radiogroup" aria-label="What should the AI do">
              <button type="button" role="radio" className="tch-chip" aria-pressed={aiMode === "scan"} aria-checked={aiMode === "scan"} onClick={() => setAiMode("scan")}>
                Scan a question paper
              </button>
              <button type="button" role="radio" className="tch-chip" aria-pressed={aiMode === "generate"} aria-checked={aiMode === "generate"} onClick={() => setAiMode("generate")}>
                Write new questions from notes
              </button>
            </div>

            {aiMode === "scan" ? (
              <div className="scan-guide">
                <strong>Before you scan: use a clear photo with the questions and answers labelled</strong>
                <ul>
                  <li>Add up to 10 pages in order. Use ↻ to turn a page that is sideways or upside down.</li>
                  <li>Take a sharp, well-lit photo, straight on, with the whole page in frame (no blur, shadows or cut-off edges). A PDF works best.</li>
                  <li>Number every question (Q1, Q2, ...) and label every option: (a), (b), (c), (d).</li>
                  <li>Mark each MCQ answer: tick or circle the correct option, or write &quot;Ans: (b)&quot; under it. An answer key at the end also works.</li>
                  <li>For subjective questions, write the model answer under the question, starting with &quot;Answer:&quot;.</li>
                </ul>
                <p className="scan-guide-note">
                  Questions are copied as printed. If a question has no answer marked, it is still added and you will be asked for
                  the answer before you can publish.
                </p>
              </div>
            ) : (
              <small className="muted">
                The AI reads your notes or a chapter page and writes new questions with answers. Check every answer before publishing.
              </small>
            )}

            <ScanFiles files={aiFiles} onChange={(update) => {
              setAiFiles(update);
              setHeld(null);
            }} disabled={aiBusy} onError={setAiMsg} />
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", width: "100%" }}>
              <Select
                className="tch-input"
                aria-label={aiMode === "scan" ? "Which questions to take" : "Question type"}
                value={aiKind}
                onChange={(e) => setAiKind(e.target.value as typeof aiKind)}
                style={{ width: "auto", minWidth: "15rem" }}
              >
                <option value="mixed">{aiMode === "scan" ? "Objective and subjective" : "MCQ and subjective"}</option>
                <option value="mcq">{aiMode === "scan" ? "Objective (MCQ) only" : "MCQ only"}</option>
                <option value="subjective">Subjective only</option>
              </Select>
              {aiMode === "generate" && (
                <input
                  className="tch-input"
                  type="number"
                  min={1}
                  max={20}
                  aria-label="How many questions"
                  value={aiCount}
                  onChange={(e) => setAiCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
                  style={{ maxWidth: "6rem" }}
                />
              )}
              <input
                className="tch-input"
                aria-label="Notes for the AI"
                placeholder={aiMode === "scan" ? "Optional, e.g. only Section A" : "Optional notes, e.g. only chapter 3"}
                maxLength={500}
                value={aiNotes}
                onChange={(e) => setAiNotes(e.target.value)}
                style={{ flex: "1 1 14rem", width: "auto" }}
              />
              <button type="button" className="btn" disabled={aiBusy || aiFiles.length === 0} onClick={draftWithAi}>
                {aiBusy ? (aiMode === "scan" ? `Scanning ${aiFiles.length} ${aiFiles.length === 1 ? "page" : "pages"}...` : "Reading the file...") : aiMode === "scan" ? "Scan paper" : "Draft with AI"}
              </button>
            </div>
            {aiBusy && <small className="muted">This usually takes under a minute. Keep this page open.</small>}
            {held && (
              <div className="scan-pending" role="alert">
                <span>
                  <strong>Is {held.pages.length === 1 ? `page ${held.pages[0]}` : `each of pages ${held.pages.join(", ")}`} the right way up?</strong>{" "}
                  <span className="muted">
                    Look at the {held.pages.length === 1 ? "picture" : "pictures"} above. Maths on a turned page is easily misread. Turn it with ↻ and scan again.
                  </span>
                </span>
                {held.res.questions.length > 0 && (
                  <button type="button" className="btn btn-ghost scan-mini" onClick={() => addDrafted(held.res)}>
                    It is upright, add the questions
                  </button>
                )}
              </div>
            )}
            {aiMsg && <p role="status" className="muted" style={{ margin: 0 }}>{aiMsg}</p>}
          </section>

          {/* 3. Questions Builder (1 to 15 Questions Max) */}
          <div className="stack" style={{ gap: "0.85rem" }}>
            <div className="tch-item-top" style={{ padding: "0 0.2rem" }}>
              <div>
                <strong style={{ fontSize: "1.05rem" }}>
                  3. Questions
                </strong>
                <p className="muted" style={{ margin: "0.15rem 0 0", fontSize: "0.86rem" }}>
                  Up to {MAX_MOCK_QUESTIONS}. Each MCQ has 2 to 4 options.
                </p>
              </div>
              <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
                <span className="tch-tag ok">
                  {questions.length} of {MAX_MOCK_QUESTIONS} questions
                </span>
                <span className="tch-tag mid">{count(totalMarks, "mark")}</span>
                <span className="tch-tag low">
                  {mcqCount} MCQ · {subjectiveCount} Subjective
                </span>
              </div>
            </div>

            {needAnswerCount > 0 && (
              <div className="scan-pending" role="status">
                <span>
                  <strong>
                    {needAnswerCount === 1 ? "1 question still needs an answer" : `${needAnswerCount} questions still need an answer`}
                  </strong>{" "}
                  <span className="muted">The scanned paper had no answer marked for {needAnswerCount === 1 ? "it" : "them"}.</span>
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ minHeight: "36px", padding: "0.25rem 0.9rem" }}
                  onClick={() => setAskUids(questions.filter((q) => q.needsAnswer).map((q) => q.uid))}
                >
                  Answer them now
                </button>
              </div>
            )}

            {questions.map((q, qIdx) => {
              const isMcq = q.type === "mcq";
              const ready = isMcq
                ? Boolean(
                    q.text.trim() &&
                      q.options.length >= MIN_MCQ_OPTIONS &&
                      q.options.length <= MAX_MCQ_OPTIONS &&
                      q.options.every((o) => o.trim().length > 0) &&
                      q.correctOptionIndex >= 0
                  )
                : Boolean(q.text.trim() && q.sampleAnswer.trim());

              return (
                <fieldset
                  key={q.uid}
                  id={`q-${q.uid}`}
                  tabIndex={-1}
                  className={`tch-slot ${ready ? "ready" : ""}${errorUid === q.uid ? " has-error" : ""}`}
                  style={{ position: "relative" }}
                >
                  {errorUid === q.uid && error && (
                    <p className="q-error" role="alert">{error}</p>
                  )}
                  <legend>
                    <span>Question {qIdx + 1}</span>
                    <span className={`tch-tag ${isMcq ? "low" : "ok"}`}>
                      {isMcq ? "MCQ" : "Subjective"}
                    </span>
                    {ready && <span className="tch-tag ok">Ready</span>}
                    {q.needsAnswer && <span className="tch-tag need">Answer needed</span>}
                    {q.unclear && <span className="tch-tag mid">Check the wording</span>}
                    {q.answerDoubt && <span className="tch-tag need">Check the answer</span>}
                  </legend>

                  <div
                    className="tch-item-top"
                    style={{ marginBottom: "0.65rem", gap: "0.65rem", flexWrap: "wrap" }}
                  >
                    {/* Question Type Selector: MCQ vs Subjective */}
                    <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className={`btn ${isMcq ? "btn-primary" : "btn-ghost"}`}
                        style={{ minHeight: "36px", padding: "0.25rem 0.8rem" }}
                        onClick={() =>
                          updateQuestion(qIdx, {
                            type: "mcq",
                            marks: q.marks === 2 ? 1 : q.marks,
                          })
                        }
                      >
                        MCQ
                      </button>
                      <button
                        type="button"
                        className={`btn ${!isMcq ? "btn-primary" : "btn-ghost"}`}
                        style={{ minHeight: "36px", padding: "0.25rem 0.8rem" }}
                        onClick={() =>
                          updateQuestion(qIdx, {
                            type: "short-answer",
                            marks: q.marks === 1 ? 2 : q.marks,
                          })
                        }
                      >
                        Subjective
                      </button>
                    </div>

                    {/* Marks & Remove Question */}
                    <div className="row" style={{ gap: "0.55rem", alignItems: "center" }}>
                      <label
                        className="muted"
                        htmlFor={`q-marks-${q.uid}`}
                        style={{ fontSize: "0.85rem", fontWeight: 600 }}
                      >
                        Marks:
                      </label>
                      <input
                        id={`q-marks-${q.uid}`}
                        type="number"
                        className="tch-input"
                        style={{ width: "68px", padding: "0.35rem 0.5rem", textAlign: "center" }}
                        min={1}
                        max={20}
                        value={q.marks}
                        onChange={(e) =>
                          updateQuestion(qIdx, {
                            marks: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                          })
                        }
                      />

                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{
                          minHeight: "36px",
                          padding: "0.25rem 0.7rem",
                          color: questions.length > MIN_MOCK_QUESTIONS ? "var(--copper)" : undefined,
                        }}
                        disabled={questions.length <= MIN_MOCK_QUESTIONS}
                        onClick={() => removeQuestion(qIdx)}
                        title={
                          questions.length <= MIN_MOCK_QUESTIONS
                            ? "At least 1 question is required"
                            : "Remove this question"
                        }
                      >
                        Remove question
                      </button>
                    </div>
                  </div>

                  {/* Question Text */}
                  <label className="tch-label" htmlFor={`q-text-${q.uid}`}>
                    Question {qIdx + 1}
                  </label>
                  <MathInput
                    id={`q-text-${q.uid}`}
                    label={`Question ${qIdx + 1}`}
                    rows={rowsFor(q.text, 2)}
                    placeholder="Type the question"
                    value={q.text}
                    onValue={(text) => updateQuestion(qIdx, { text })}
                  />
                  <MathKeys scopeId={`q-${q.uid}`} firstFieldId={`q-text-${q.uid}`} />
                  {q.figure && (
                    <div className="scan-sug-inline">
                      <span>
                        This question uses a figure, which students will not see. In words: <MathText text={q.figure} />
                      </span>
                      <span className="row" style={{ gap: "0.4rem" }}>
                        <button
                          type="button"
                          className="btn btn-ghost scan-mini"
                          onClick={() => updateQuestion(qIdx, { text: `${q.text}\n(Figure: ${q.figure})`, figure: undefined })}
                        >
                          Add to question
                        </button>
                        <button type="button" className="btn btn-ghost scan-mini" onClick={() => updateQuestion(qIdx, { figure: undefined })}>
                          Not needed
                        </button>
                      </span>
                    </div>
                  )}

                  {/* MCQ Options Builder (Min 2, Max 4) */}
                  {isMcq ? (
                    <div style={{ marginTop: "0.65rem" }}>
                      <div className="mcq-head">
                        <span className="tch-label" style={{ margin: 0 }}>
                          Options <span className="muted">· tick the correct one</span>
                        </span>
                        {q.options.length < MAX_MCQ_OPTIONS && (
                          <button type="button" className="btn btn-ghost mcq-add" onClick={() => addOption(qIdx)}>
                            + Add option
                          </button>
                        )}
                      </div>

                      <div className="mcq-opts" role="radiogroup" aria-label={`Correct option for question ${qIdx + 1}`}>
                        {q.options.map((opt, optIdx) => {
                          const letter = String.fromCharCode(65 + optIdx);
                          const isCorrect = q.correctOptionIndex === optIdx;
                          return (
                            <div key={optIdx} className={`mcq-row${isCorrect ? " is-correct" : ""}`}>
                              <label className="mcq-pick" title={`Mark ${letter} as the correct answer`}>
                                <input
                                  type="radio"
                                  name={`correct-${q.uid}`}
                                  checked={isCorrect}
                                  onChange={() => updateQuestion(qIdx, { correctOptionIndex: optIdx })}
                                  aria-label={`${letter} is the correct answer`}
                                />
                                <span className="mcq-letter">{letter}</span>
                              </label>
                              <span className="mcq-field">
                                <MathInput
                                  id={`opt-input-${q.uid}-${optIdx}`}
                                  className="mcq-text"
                                  label={`Option ${letter}`}
                                  placeholder={`Option ${letter}`}
                                  value={opt}
                                  onValue={(text) => updateOptionText(qIdx, optIdx, text)}
                                />
                              </span>
                              {isCorrect && <span className="mcq-correct">Correct</span>}
                              <button
                                type="button"
                                className="mcq-remove"
                                disabled={q.options.length <= MIN_MCQ_OPTIONS}
                                onClick={() => removeOption(qIdx, optIdx)}
                                aria-label={`Remove option ${letter}`}
                                title={
                                  q.options.length <= MIN_MCQ_OPTIONS
                                    ? `At least ${MIN_MCQ_OPTIONS} options are needed`
                                    : `Remove option ${letter}`
                                }
                              >
                                <Icon name="close" size={14} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {q.answerDoubt && (
                        <div className="scan-sug-inline is-doubt" role="note">
                          <span>{q.answerDoubt} Work it out, then choose the right one.</span>
                          <span className="row" style={{ gap: "0.4rem" }}>
                            <button type="button" className="btn btn-ghost scan-mini" onClick={() => updateQuestion(qIdx, { answerDoubt: undefined })}>
                              Keep {String.fromCharCode(65 + q.correctOptionIndex)}
                            </button>
                            {q.suggestedOptionIndex != null && (
                              <button type="button" className="btn btn-ghost scan-mini" onClick={() => updateQuestion(qIdx, { correctOptionIndex: q.suggestedOptionIndex })}>
                                Use {String.fromCharCode(65 + q.suggestedOptionIndex)}
                              </button>
                            )}
                          </span>
                        </div>
                      )}
                      {q.needsAnswer && (
                        <div className="scan-sug-inline">
                          <span>
                            No answer was marked on the paper. Select the correct option above.
                            {q.suggestedOptionIndex != null && (
                              <> AI suggests <b>{String.fromCharCode(65 + q.suggestedOptionIndex)}</b>.</>
                            )}
                          </span>
                          {q.suggestedOptionIndex != null && (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ minHeight: "30px", padding: "0.15rem 0.7rem", fontSize: "0.8rem" }}
                              onClick={() => updateQuestion(qIdx, { correctOptionIndex: q.suggestedOptionIndex })}
                            >
                              Use {String.fromCharCode(65 + q.suggestedOptionIndex)}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Subjective Answer Input for AI Evaluation */
                    <div style={{ marginTop: "0.65rem" }}>
                      <label className="tch-label" htmlFor={`q-ans-${q.uid}`}>
                        Model answer
                      </label>
                      <MathInput
                        id={`q-ans-${q.uid}`}
                        label="Model answer"
                        rows={rowsFor(q.sampleAnswer, 3)}
                        placeholder="The full answer you expect from a student"
                        value={q.sampleAnswer}
                        onValue={(sampleAnswer) => updateQuestion(qIdx, { sampleAnswer })}
                      />
                      <small className="muted" style={{ display: "block", marginTop: "0.3rem" }}>
                        The AI marks each student&apos;s answer against this, out of {q.marks}.
                      </small>
                      {q.answerDoubt && (
                        <div className="scan-sug-inline is-doubt" role="note">
                          <span>
                            Check the paper&apos;s answer: <MathText text={q.answerDoubt} />
                            {q.suggestedAnswer && <> AI suggests: <b><MathText text={q.suggestedAnswer} /></b></>}
                          </span>
                          <span className="row" style={{ gap: "0.4rem" }}>
                            <button type="button" className="btn btn-ghost scan-mini" onClick={() => updateQuestion(qIdx, { answerDoubt: undefined })}>
                              Keep mine
                            </button>
                            {q.suggestedAnswer && (
                              <button type="button" className="btn btn-ghost scan-mini" onClick={() => updateQuestion(qIdx, { sampleAnswer: q.suggestedAnswer })}>
                                Use suggestion
                              </button>
                            )}
                          </span>
                        </div>
                      )}
                      {q.needsAnswer && (
                        <div className="scan-sug-inline">
                          <span>
                            No answer was written on the paper. Type the model answer above.
                            {q.suggestedAnswer && <> AI suggests: <b><MathText text={q.suggestedAnswer} /></b></>}
                          </span>
                          {q.suggestedAnswer && (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ minHeight: "30px", padding: "0.15rem 0.7rem", fontSize: "0.8rem" }}
                              onClick={() => updateQuestion(qIdx, { sampleAnswer: q.suggestedAnswer })}
                            >
                              Use suggestion
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </fieldset>
              );
            })}

            {/* Add Question Bar (Max 15) */}
            <div
              className="tch-item"
              style={{
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "0.75rem",
              }}
            >
              <div>
                <strong>
                  {questions.length >= MAX_MOCK_QUESTIONS
                    ? `Maximum limit of ${MAX_MOCK_QUESTIONS} questions reached`
                    : `Add a question (${questions.length} of ${MAX_MOCK_QUESTIONS})`}
                </strong>
                <small>
                  Mix MCQ and subjective questions freely.
                </small>
              </div>
              <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", width: "100%" }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: "1 1 150px", minHeight: "42px", textAlign: "center", justifyContent: "center" }}
                  disabled={questions.length >= MAX_MOCK_QUESTIONS}
                  onClick={() => addQuestion("mcq")}
                >
                  + MCQ
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: "1 1 150px", minHeight: "42px", textAlign: "center", justifyContent: "center" }}
                  disabled={questions.length >= MAX_MOCK_QUESTIONS}
                  onClick={() => addQuestion("short-answer")}
                >
                  + Subjective
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div
              className="card"
              role="alert"
              style={{
                borderColor: "var(--copper)",
                background: "rgba(239, 68, 68, 0.08)",
                padding: "0.85rem 1rem",
              }}
            >
              <strong style={{ color: "var(--copper)" }}>{error}</strong>
            </div>
          )}

          {successMsg && (
            <div className="tch-answer" role="status">
              <strong>{successMsg}</strong>

            </div>
          )}

          <div className="mock-publish-bar">
            <span className="mock-publish-sum">
              <strong>Class {classLevel}</strong>
              <span>{questions.length} question{questions.length === 1 ? "" : "s"}</span>
              <span>{count(totalMarks, "mark")}</span>
              <span>{durationMinutes} min</span>
              {needAnswerCount > 0 && <span className="mock-publish-warn">{needAnswerCount} need an answer</span>}
              <span className="mock-publish-saved">Draft saved on this device</span>
            </span>
            <button
              type="submit"
              className="btn btn-primary tch-send"
              style={{ marginTop: 0 }}
              disabled={submitting}
            >
              {submitting ? "Publishing..." : `Publish to Class ${classLevel}`}
            </button>
          </div>
        </form>
      </section>

      {/* Published Mock Tests for Selected Class */}
      <section className="card tinted a-emerald has-doodle tch-block">
        <CardDoodle name="bulb" />
        <div className="tch-block-head">
          <span className="offer-ico">
            <Icon name="questions" size={22} />
          </span>
          <div>
            <h2>Published Mock Tests for Class {classLevel}</h2>
            <p className="muted tch-lead">
              Active mock tests available to all students of Class {classLevel}.
            </p>
          </div>
        </div>

        {classMocks.length === 0 && loadingMocks ? (
          <SkeletonList label="Loading mock tests" />
        ) : classMocks.length === 0 ? (
          <p className="muted">No mock tests published for Class {classLevel} yet.</p>
        ) : (
          <ul className="tch-list">
            {classMocks.map((t) => {
              const qCount = t.questions?.length ?? t.questionIds?.length ?? 0;
              return (
                <li key={t.id} className="tch-item">
                  <div>
                    <strong>{t.title}</strong>
                    <span className="tch-class">Class {t.classLevel} · All students</span>
                    <small>
                      {t.subjectName ?? t.subjectId} · {count(qCount, "question")} · {count(t.totalMarks ?? qCount, "mark")} ·{" "}
                      {t.durationMinutes} min
                    </small>
                  </div>
                  <div className="tch-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ color: "var(--copper)" }}
                      onClick={() => setDeleteCandidate({ id: t.id, name: t.title })}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Confirmation Warning Modal */}
      {askItems.length > 0 && (
        <ScanAnswerDialog items={askItems} onSave={saveAskedAnswers} onLater={() => setAskUids(null)} />
      )}

      {deleteCandidate && (
        <ConfirmDialog
          tone="danger"
          title="Delete this for everyone?"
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
              await handleDeleteMock(deleteCandidate.id);
              setDeleteCandidate(null);
              setDeleteError("");
            } catch (err) {
              setDeleteError(err instanceof Error ? err.message : "It could not be deleted. Please try again.");
            } finally {
              setDeleting(false);
            }
          }}
        >
          <p>
            <strong>{deleteCandidate.name}</strong> will be removed for all students, <strong>together with every student&apos;s result for it</strong>. This cannot be undone.
          </p>
          {deleteError && <p className="error" role="alert">{deleteError}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
