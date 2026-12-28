import { clearCachedAccessToken, getAccessToken, SAVE_UNCONFIRMED } from "./apiAuth";
import { getCached, invalidateClientCache, setCached, swrFetch } from "./clientCache";
import { chapterName, subjectById, subjects, testMarks, tests as sampleTests } from "@/data/contentMeta";
import { extractKeywordsFromAnswer, scoreAttempt } from "./scoring";
import type { Attempt, Question, Subject, Test } from "./types";

export const MIN_MOCK_QUESTIONS = 1;
export const MAX_MOCK_QUESTIONS = 15;
export const MIN_MOCK_DURATION_MINUTES = 1;
export const MAX_MOCK_DURATION_MINUTES = 30;
export const MIN_MCQ_OPTIONS = 2;
export const MAX_MCQ_OPTIONS = 4;

const CUSTOM_MOCKS_STORAGE_KEY = "boardprep.custom_mocks.v1";

export type CreateMockQuestionPayload = {
  type: "mcq" | "short-answer";
  text: string;
  marks: number;
  chapterId?: string;
  options?: string[];
  correctOptionIndex?: number;
  sampleAnswer?: string;
  explanation?: string;
};

export type CreateMockPayload = {
  title: string;
  classLevel: 10 | 12;
  subjectId: string;
  chapterId?: string;
  durationMinutes: number;
  questions: CreateMockQuestionPayload[];
};

export type StoredMockItem = {
  test: Test;
  fullQuestions: Question[];
};

function subjectsFromApi(value: unknown): Subject[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Subject[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : "";
    const name = typeof row.name === "string" ? row.name : "";
    const classLevel = Number(row.classLevel ?? row.class_level);
    if (!id || !name || (classLevel !== 10 && classLevel !== 12)) return [];
    return [{ id, name, classLevel, chapters: [] }];
  });
}

function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...init, signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
}

export function loadLocalCustomMocks(): StoredMockItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_MOCKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredMockItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalCustomMocks(items: StoredMockItem[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_MOCKS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export function getLocalCustomMockById(testId: string): StoredMockItem | undefined {
  return loadLocalCustomMocks().find((item) => item.test.id === testId);
}

export function findTestTitleById(testId: string): string | undefined {
  const local = getLocalCustomMockById(testId);
  if (local) return local.test.title;
  return sampleTests.find((t) => t.id === testId)?.title;
}

/**
 * Synchronously returns lightweight local custom mocks + built-in sample test metadata so list/folder
 * screens render immediately without bundling full question bodies.
 */
export function getInitialMocks(filters?: {
  classLevel?: 10 | 12;
  type?: "mock" | "revision";
  subjectId?: string;
}): Test[] {
  const cacheKey = `mocks:list:v2:${filters?.classLevel ?? "all"}:${filters?.type ?? "all"}:${filters?.subjectId ?? "all"}`;
  const cachedServer = getCached<{ tests: Test[]; subjects: Subject[] }>(cacheKey)?.tests ?? [];
  const localMocks = [
    ...loadLocalCustomMocks().map((m) => m.test),
    ...cachedServer,
  ]
    .filter((t) => !filters?.classLevel || t.classLevel === filters.classLevel)
    .filter((t) => !filters?.type || t.type === filters.type)
    .filter((t) => !filters?.subjectId || t.subjectId === filters.subjectId);

  const fallbackSample = sampleTests
    .filter((t) => !filters?.classLevel || t.classLevel === filters.classLevel)
    .filter((t) => !filters?.type || t.type === filters.type)
    .filter((t) => !filters?.subjectId || t.subjectId === filters.subjectId)
    .map((t) => ({
      ...t,
      subjectName: t.subjectName ?? subjectById(t.subjectId)?.name ?? t.subjectId,
      totalMarks: t.totalMarks ?? testMarks(t),
    }));

  const uniqueLocal: Test[] = [];
  const seenIds = new Set<string>();
  for (const t of localMocks) {
    if (!seenIds.has(t.id)) {
      seenIds.add(t.id);
      uniqueLocal.push(t);
    }
  }
  return [...uniqueLocal, ...fallbackSample.filter((t) => !seenIds.has(t.id))];
}

export function getInitialMockById(testId: string): Test | null {
  const cachedTest = getCached<Test>(`mocks:id:${testId}`);
  if (cachedTest) return cachedTest;
  const localItem = getLocalCustomMockById(testId);
  if (localItem) return localItem.test;
  const sample = sampleTests.find((t) => t.id === testId);
  if (!sample) return null;
  return {
    ...sample,
    subjectName: sample.subjectName ?? subjectById(sample.subjectId)?.name ?? sample.subjectId,
    totalMarks: sample.totalMarks ?? testMarks(sample),
  };
}

function buildLocalMockItem(payload: CreateMockPayload, serverTest?: Test): StoredMockItem {
  const testId =
    serverTest?.id ??
    (typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `test-${Date.now()}`);
  const createdAt = serverTest?.createdAt ?? new Date().toISOString();
  const defaultChapter =
    payload.chapterId ||
    subjectById(payload.subjectId)?.chapters?.[0]?.id ||
    "";

  const fullQuestions: Question[] = payload.questions.map((q, idx) => {
    const serverQ = serverTest?.questions?.[idx];
    const qId =
      serverQ?.id ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `q-${Date.now()}-${idx}`);
    const isMcq = q.type === "mcq";
    const chId = q.chapterId || defaultChapter;
    const kw = !isMcq && q.sampleAnswer ? extractKeywordsFromAnswer(q.sampleAnswer) : [];

    return {
      id: qId,
      classLevel: payload.classLevel,
      subjectId: payload.subjectId,
      chapterId: chId,
      chapterName: chapterName(chId),
      type: isMcq ? "mcq" : "short-answer",
      text: q.text.trim(),
      marks: Number(q.marks) || (isMcq ? 1 : 2),
      options: isMcq ? (q.options ?? []).map((o) => o.trim()) : [],
      correctOptionIndex: isMcq ? (q.correctOptionIndex ?? 0) : undefined,
      keywords: kw,
      sampleAnswer: !isMcq ? q.sampleAnswer?.trim() : undefined,
      explanation: q.explanation?.trim() || undefined,
      sourceLabel: "sample",
    };
  });

  const totalMarks = fullQuestions.reduce((sum, q) => sum + q.marks, 0);

  const test: Test = {
    id: testId,
    title: payload.title.trim(),
    classLevel: payload.classLevel,
    subjectId: payload.subjectId,
    subjectName: subjectById(payload.subjectId)?.name ?? payload.subjectId,
    type: "mock",
    durationMinutes: payload.durationMinutes,
    questionIds: fullQuestions.map((q) => q.id),
    totalMarks,
    questions: fullQuestions,
    isCustom: true,
    createdAt,
  };

  return { test, fullQuestions };
}

/**
 * Creates a teacher-uploaded mock test for a whole class (10 or 12, no section filter).
 */
export async function createMock(payload: CreateMockPayload): Promise<Test> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  // Publishing only counts when the server confirms it. A copy kept in this browser would never reach a student.
  let res: Response;
  try {
    res = await fetchWithTimeout(
      "/api/mocks",
      {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      },
      30_000
    );
  } catch {
    throw new Error(`The mock test was not published. ${SAVE_UNCONFIRMED}`);
  }
  const json = (await res.json().catch(() => ({}))) as { test?: Test; error?: string };
  if (!res.ok || !json.test) {
    throw new Error(
      res.status < 500 && json.error ? json.error : `The mock test was not published. ${SAVE_UNCONFIRMED}`
    );
  }
  const serverTest = json.test;

  const item = buildLocalMockItem(payload, serverTest);
  const existing = loadLocalCustomMocks().filter((m) => m.test.id !== item.test.id);
  saveLocalCustomMocks([item, ...existing]);
  invalidateClientCache("mocks:");
  return item.test;
}

/**
 * Deletes a teacher-uploaded mock test.
 */
export async function deleteMock(testId: string): Promise<void> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(
      `/api/mocks/${encodeURIComponent(testId)}`,
      {
        method: "DELETE",
        headers,
      },
      15_000
    );
  } catch {
    throw new Error(`The mock test was not deleted. ${SAVE_UNCONFIRMED}`);
  }
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      res.status < 500 && json.error ? json.error : `The mock test was not deleted. ${SAVE_UNCONFIRMED}`
    );
  }

  saveLocalCustomMocks(loadLocalCustomMocks().filter((m) => m.test.id !== testId));
  invalidateClientCache("mocks:");
}

/**
 * Fetches published mock/revision tests and subjects from `/api/mocks`, merged with any local custom mocks.
 */
export async function fetchMocks(
  filters?: {
    classLevel?: 10 | 12;
    type?: "mock" | "revision";
    subjectId?: string;
  },
  onUpdate?: (data: { tests: Test[]; subjects: Subject[] }) => void
): Promise<{ tests: Test[]; subjects: Subject[] }> {
  const cacheKey = `mocks:list:v2:${filters?.classLevel ?? "all"}:${filters?.type ?? "all"}:${filters?.subjectId ?? "all"}`;
  const params = new URLSearchParams();
  if (filters?.classLevel) params.set("classLevel", String(filters.classLevel));
  if (filters?.type) params.set("type", filters.type);
  if (filters?.subjectId) params.set("subjectId", filters.subjectId);

  const qs = params.toString();
  const url = qs ? `/api/mocks?${qs}` : "/api/mocks";

  const initialTests = getInitialMocks(filters);
  const localMocks = loadLocalCustomMocks()
    .map((m) => m.test)
    .filter((t) => !filters?.classLevel || t.classLevel === filters.classLevel)
    .filter((t) => !filters?.type || t.type === filters.type)
    .filter((t) => !filters?.subjectId || t.subjectId === filters.subjectId);

  return swrFetch<{ tests: Test[]; subjects: Subject[] }>(
    cacheKey,
    async () => {
      try {
        const token = await getAccessToken();
        const res = await fetchWithTimeout(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {}, 3500);
        const json = (await res.json().catch(() => ({}))) as {
          tests?: Test[];
          subjects?: unknown;
          error?: string;
        };
        if (res.ok && Array.isArray(json.tests)) {
          const serverTests = json.tests;
          const serverSubjects = subjectsFromApi(json.subjects);
          for (const st of serverTests) {
            if (st.questions && st.questions.length > 0) {
              setCached(`mocks:id:${st.id}`, st, { silent: true });
            }
          }
          const seen = new Set(serverTests.map((t) => t.id));
          const merged = [
            ...localMocks.filter((t) => !seen.has(t.id)),
            ...serverTests,
          ];
          return {
            tests: merged,
            subjects: serverSubjects,
          };
        }
      } catch {
        // Fall back to cached or initialTests
      }
      return getCached<{ tests: Test[]; subjects: Subject[] }>(cacheKey) ?? {
        tests: initialTests,
        subjects: [],
      };
    },
    {
      ttlMs: 180 * 1000,
      onUpdate,
    }
  );
}

/**
 * Fetches a single test and its ordered public questions from `/api/mocks/[testId]` or local/sample mocks,
 * using Stale-While-Revalidate so revisiting a test within 2-3 minutes loads immediately.
 */
export async function fetchMockById(
  testId: string,
  onUpdate?: (test: Test) => void
): Promise<Test> {
  const cacheKey = `mocks:id:${testId}`;
  const localItem = getLocalCustomMockById(testId);

  return swrFetch<Test>(
    cacheKey,
    async () => {
      try {
        const token = await getAccessToken();
        const res = await fetchWithTimeout(
          `/api/mocks/${encodeURIComponent(testId)}`,
          token ? { headers: { Authorization: `Bearer ${token}` } } : {},
          3500
        );
        const json = (await res.json().catch(() => ({}))) as { test?: Test; error?: string };
        if (res.ok && json.test) {
          if (localItem) {
            return {
              ...json.test,
              questions:
                json.test.questions && json.test.questions.length > 0
                  ? json.test.questions
                  : localItem.fullQuestions,
            };
          }
          return json.test;
        }
      } catch {
        // Check local fallback below
      }

      const fallback = getInitialMockById(testId);
      if (fallback) {
        if (!fallback.questions || fallback.questions.length === 0) {
          const { questionById } = await import("@/data/content");
          const qList = fallback.questionIds
            .map(questionById)
            .filter((q): q is Question => Boolean(q));
          return {
            ...fallback,
            totalMarks: qList.reduce((sum, q) => sum + q.marks, 0),
            questions: qList,
          };
        }
        return fallback;
      }

      throw new Error("Could not load this test.");
    },
    {
      ttlMs: 180 * 1000,
      onUpdate,
    }
  );
}

/** AI marking of written answers can take a while; giving up early would throw away a submission that is still being marked. */
const SUBMIT_TIMEOUT_MS = 90_000;
const PUBLISHED_TEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/**
 * Submits a student's answers to `/api/mocks/[testId]/submit`, where they are marked and saved.
 *
 * If that fails this throws, so the student can try again with their answers kept. It must never mark a published test in the
 * browser: the browser is not given the answer key, so every answer would come out wrong (a false 0 percent).
 * Only the built-in practice tests, which ship with their answers, can be marked here when the server cannot do it.
 */
export async function submitMockTest(
  testId: string,
  answers: Record<string, string>
): Promise<Attempt> {
  const localCustom = getLocalCustomMockById(testId);
  const body = JSON.stringify({
    answers,
    customTest: localCustom
      ? { test: localCustom.test, questions: localCustom.fullQuestions }
      : undefined,
  });
  const send = async () => {
    const token = await getAccessToken();
    return fetchWithTimeout(
      `/api/mocks/${encodeURIComponent(testId)}/submit`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body,
      },
      SUBMIT_TIMEOUT_MS
    );
  };

  let problem = "We could not reach the server.";
  try {
    let res = await send();
    if (res.status === 401) {
      // The sign-in token may have expired during the test: fetch a new one and try once more.
      clearCachedAccessToken();
      res = await send();
    }
    const json = (await res.json().catch(() => ({}))) as { attempt?: Attempt; error?: string };
    if (res.ok && json.attempt) {
      setCached(`results:id:${json.attempt.id}`, json.attempt);
      invalidateClientCache("results:list");
      return json.attempt;
    }
    problem = (res.status < 500 && json.error) || "The server could not mark your test.";
  } catch {
    // Offline or timed out: `problem` already says so
  }

  if (!PUBLISHED_TEST_ID.test(testId)) {
    const practice = await scoreBuiltInTest(testId, answers);
    if (practice) return practice;
  }
  throw new Error(problem);
}

async function scoreBuiltInTest(testId: string, answers: Record<string, string>): Promise<Attempt | null> {
  const test = sampleTests.find((t) => t.id === testId);
  if (!test) return null;
  const { questionById } = await import("@/data/content");
  const questions = test.questionIds.map(questionById).filter((q): q is Question => Boolean(q));
  if (questions.length === 0) return null;
  const attempt: Attempt = {
    id: `a${Date.now()}`,
    testId,
    testTitle: test.title,
    classLevel: test.classLevel,
    answers,
    result: scoreAttempt(questions, answers),
    submittedAt: new Date().toISOString(),
  };
  setCached(`results:id:${attempt.id}`, attempt);
  invalidateClientCache("results:list");
  return attempt;
}

/**
 * Synchronously reads cached remote test results.
 */
export function getCachedResults(): Attempt[] {
  return getCached<Attempt[]>("results:list") ?? [];
}

/**
 * Fetches all submitted test attempts for the signed-in student from `/api/results`
 * with Stale-While-Revalidate caching.
 */
export async function fetchResults(onUpdate?: (attempts: Attempt[]) => void): Promise<Attempt[]> {
  const token = await getAccessToken();
  if (!token) return getCachedResults();

  return swrFetch<Attempt[]>(
    "results:list",
    async () => {
      const res = await fetchWithTimeout(
        "/api/results",
        {
          headers: { Authorization: `Bearer ${token}` },
        },
        3500
      );
      const json = (await res.json().catch(() => ({}))) as { attempts?: Attempt[]; error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Could not load your results.");
      }
      const list = json.attempts ?? [];
      for (const a of list) {
        if (a.result?.items && a.result.items.length > 0) {
          setCached(`results:id:${a.id}`, a, { silent: true });
        }
      }
      return list;
    },
    {
      ttlMs: 180 * 1000,
      onUpdate,
    }
  );
}

/**
 * Fetches a single submitted test attempt and its per-question review from `/api/results/[attemptId]`
 * with Stale-While-Revalidate caching.
 */
export async function fetchResultById(
  attemptId: string,
  onUpdate?: (attempt: Attempt | null) => void
): Promise<Attempt | null> {
  const cacheKey = `results:id:${attemptId}`;
  const token = await getAccessToken();
  if (!token) return getCached<Attempt>(cacheKey);

  return swrFetch<Attempt | null>(
    cacheKey,
    async () => {
      const res = await fetchWithTimeout(
        `/api/results/${encodeURIComponent(attemptId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
        3500
      );
      if (res.status === 404) return null;
      const json = (await res.json().catch(() => ({}))) as { attempt?: Attempt; error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Could not load this result.");
      }
      return json.attempt ?? null;
    },
    {
      ttlMs: 300 * 1000,
      onUpdate,
    }
  );
}
