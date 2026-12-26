/* Sends study time to the server. Seconds from a report that was refused are kept and go with the next one. */
const MOST_PER_REPORT = 180; // the server accepts no more in one report (functions/studyTime.ts)

export function studyReporter<T>(send: (seconds: number) => Promise<T>) {
  let held = 0;
  return async (fresh: number): Promise<T | null> => {
    const seconds = Math.min(held + fresh, MOST_PER_REPORT);
    held = 0;
    try {
      return await send(seconds);
    } catch {
      held = Math.min(held + seconds, MOST_PER_REPORT);
      return null;
    }
  };
}
