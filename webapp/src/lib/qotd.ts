import { ALL_SUBJECT_NAMES } from "./subjects";
import { dailyQuestions, type DailyQuestion } from "@/data/daily";
import { apiCall, ApiError, getAccessToken } from "./apiAuth";
import { getCached, invalidateClientCache, swrFetch } from "./clientCache";

const DAY_MS = 86_400_000;
export const dayNumber = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / DAY_MS);

export function getTodayDateString(d = new Date()): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().split("T")[0];
}

export type QotdQuestion = {
  id: string;
  question_text: string;
  options: string[] | null;
  subject: string;
  class_level: number | string;
  scheduled_date: string;
  scheduled_time: string | null;
  is_active: boolean;
  created_at: string;
  hasExplanation?: boolean;
  // Present in teacher view or revealed after student answer submission
  correct_answer?: string;
  explanation?: string | null;
  teacher_id?: string | null;
};

export type QotdInput = {
  question_text: string;
  options?: string[] | null;
  correct_answer: string;
  explanation?: string | null;
  subject: string;
  class_level: number | string;
  scheduled_date: string;
  scheduled_time?: string | null;
  is_active?: boolean;
};

export type QotdEvaluationResult = {
  isCorrect: boolean;
  accuracyPercent: number;
  feedback: string;
  /** Held back while the student can still try for a better score. */
  correctAnswer?: string;
  explanation?: string | null;
  attemptsLeft?: number;
  bestXp?: number;
  xpGained?: number;
};

export const BUILTIN_SUBJECTS = ALL_SUBJECT_NAMES;

const CUSTOM_SUBJECTS_KEY = "boardprep.teacher.custom_subjects";

export function getStoredCustomSubjects(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_SUBJECTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveStoredCustomSubject(subject: string): string[] {
  const trimmed = subject.trim();
  if (!trimmed) return getStoredCustomSubjects();
  try {
    const existing = getStoredCustomSubjects();
    if (!existing.some((s) => s.toLowerCase() === trimmed.toLowerCase()) &&
        !BUILTIN_SUBJECTS.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      const updated = [...existing, trimmed];
      localStorage.setItem(CUSTOM_SUBJECTS_KEY, JSON.stringify(updated));
      return updated;
    }
    return existing;
  } catch {
    return [];
  }
}

export function getCachedStudentQotd(
  classLevel: number | string,
  date = getTodayDateString()
): QotdQuestion[] | null {
  return getCached<QotdQuestion[]>(`qotd:student:${classLevel}:${date}`);
}

export function getCachedTeacherQotd(filter: {
  date?: string;
  subject?: string;
  classLevel?: string | number;
} = {}): QotdQuestion[] | null {
  return getCached<QotdQuestion[]>(
    `qotd:teacher:${filter.classLevel ?? "all"}:${filter.date ?? "all"}:${filter.subject ?? "all"}`
  );
}

// A failed request is not "no questions": with nothing saved to show, say it failed.
function cachedOrThrow(key: string): QotdQuestion[] {
  const cached = getCached<QotdQuestion[]>(key);
  if (cached) return cached;
  throw new Error("Could not load the questions. Check your connection and try again.");
}

/**
 * Load active questions for students for a specific class and date with Stale-While-Revalidate caching:
 * returns cached questions immediately when revisited within 2-3 minutes and syncs in background.
 */
export async function loadStudentQotd(
  classLevel: number | string,
  date = getTodayDateString(),
  onUpdate?: (questions: QotdQuestion[]) => void
): Promise<QotdQuestion[]> {
  const cacheKey = `qotd:student:${classLevel}:${date}`;
  try {
    return await swrFetch<QotdQuestion[]>(
      cacheKey,
      async () => {
        const token = await getAccessToken();
        const url = `/api/qotd?class=${encodeURIComponent(classLevel)}&date=${encodeURIComponent(date)}`;
        const res = await apiCall<{ questions: QotdQuestion[] }>(url, token, { forceNetwork: true });
        if (res && Array.isArray(res.questions)) {
          return res.questions;
        }
        return cachedOrThrow(cacheKey);
      },
      {
        ttlMs: 180 * 1000,
        onUpdate,
      }
    );
  } catch (err) {
    // A 401 is just an ended sign-in (the app shell sends them to sign in), so it is not an app error.
    if (err instanceof ApiError && err.status === 401) console.warn("Question of the day: sign in again.");
    else console.error("loadStudentQotd error:", err);
    return cachedOrThrow(cacheKey);
  }
}

/** Load all questions for teachers/admins with Stale-While-Revalidate caching */
export async function loadTeacherQotd(
  filter: {
    date?: string;
    subject?: string;
    classLevel?: string | number;
  } = {},
  onUpdate?: (questions: QotdQuestion[]) => void
): Promise<QotdQuestion[]> {
  const cacheKey = `qotd:teacher:${filter.classLevel ?? "all"}:${filter.date ?? "all"}:${filter.subject ?? "all"}`;
  const params = new URLSearchParams({ teacher: "true" });
  if (filter.date) params.set("date", filter.date);
  if (filter.subject) params.set("subject", filter.subject);
  if (filter.classLevel) params.set("class", String(filter.classLevel));

  try {
    return await swrFetch<QotdQuestion[]>(
      cacheKey,
      async () => {
        const token = await getAccessToken();
        const res = await apiCall<{ questions: QotdQuestion[] }>(
          `/api/qotd?${params.toString()}`,
          token,
          { forceNetwork: true }
        );
        return res && Array.isArray(res.questions)
          ? res.questions
          : cachedOrThrow(cacheKey);
      },
      {
        ttlMs: 180 * 1000,
        onUpdate,
      }
    );
  } catch (err) {
    console.error("loadTeacherQotd error:", err);
    return cachedOrThrow(cacheKey);
  }
}

/** Submit a student answer to be evaluated by AI or checked against MCQ choices */
export async function submitQotdAnswer(
  qotdId: string,
  studentAnswer: string
): Promise<QotdEvaluationResult> {
  const token = await getAccessToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000); // 20 seconds timeout for AI evaluation

  try {
    const res = await fetch("/api/qotd/answer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ qotdId, studentAnswer }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Request failed with status ${res.status}`);
    }

    const data: QotdEvaluationResult = await res.json();
    return data;
  } catch (err: any) {
    clearTimeout(timer);
    console.error("submitQotdAnswer error:", err);
    throw err;
  }
}

/** Opens the answer and explanation. The server then refuses further attempts at this question. */
export async function revealQotdAnswer(qotdId: string) {
  const token = await getAccessToken();
  const res = await fetch("/api/qotd/answer", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ qotdId, reveal: true }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed with status ${res.status}`);
  return data as Pick<QotdEvaluationResult, "correctAnswer" | "explanation" | "bestXp" | "attemptsLeft">;
}

/** Save (Create or Update) a Question of the Day */
export async function saveQotdQuestion(
  input: QotdInput,
  id?: string
): Promise<QotdQuestion | null> {
  const token = await getAccessToken();
  const res = await apiCall<{ question: QotdQuestion }>("/api/qotd", token, {
    method: id ? "PATCH" : "POST",
    body: id ? { id, ...input } : input,
  });
  invalidateClientCache("qotd:");
  return res?.question ?? null;
}

/** Delete a Question of the Day */
export async function deleteQotdQuestion(id: string): Promise<boolean> {
  const token = await getAccessToken();
  try {
    const res = await apiCall<{ success: boolean }>(`/api/qotd?id=${encodeURIComponent(id)}`, token, {
      method: "DELETE",
    });
    invalidateClientCache("qotd:");
    return res?.success === true;
  } catch (err) {
    console.error("deleteQotdQuestion error:", err);
    return false;
  }
}

/** Legacy backwards-compatible helpers */
export function todaysQuestion(classLevel: 10 | 12): DailyQuestion | undefined {
  const pool = dailyQuestions.filter((q) => q.classLevel === classLevel);
  return pool.length === 0 ? undefined : pool[dayNumber() % pool.length];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

export function checkAnswer(answer: string, q: DailyQuestion) {
  const text = norm(answer);
  const hits = q.concepts.filter((group) => group.some((w) => text.includes(norm(w)))).length;
  return { ok: hits >= q.need, hits, total: q.concepts.length };
}
