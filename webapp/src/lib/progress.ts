/*
 * A test that is in progress is saved in this browser so a refresh or a visit
 * to another page does not lose it. Replace with server-side storage later.
 */
export type Progress = {
  testId: string;
  answers: Record<string, string>;
  review: string[];
  index: number;
  endsAt: number;
  /** question ids in the order shown (changes when the student leaves fullscreen) */
  order?: string[];
  /** how many times fullscreen was left during this attempt */
  violations?: number;
  /** a submission failed: keep the answers, even after the deadline, until the server has them */
  unsent?: boolean;
};

const key = (userId: string) => `boardprep.progress.${userId}`;

// key(userId) is the latest test (for the resume bar); each test also keeps its own copy, so starting another
// test cannot overwrite answers that were never handed in.
const testKey = (userId: string, testId: string) => `${key(userId)}.${testId}`;

export function loadProgress(userId: string, testId?: string): Progress | null {
  try {
    const raw = (testId ? localStorage.getItem(testKey(userId, testId)) : null) ?? localStorage.getItem(key(userId));
    return raw ? (JSON.parse(raw) as Progress) : null;
  } catch {
    return null;
  }
}

export function saveProgress(userId: string, progress: Progress) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(progress));
    localStorage.setItem(testKey(userId, progress.testId), JSON.stringify(progress));
  } catch {
    /* storage unavailable: the test still works, it just cannot be resumed */
  }
}

export function clearProgress(userId: string, testId: string) {
  try {
    localStorage.removeItem(testKey(userId, testId));
    if (loadProgress(userId)?.testId === testId) localStorage.removeItem(key(userId));
  } catch {
    /* nothing to clear */
  }
}