/*
 * Circuit breaker for the AI service: after 5 failures in a row from one model address, skip it for 30 seconds
 * instead of making every student wait for the same timeout. A 429 (quota) is not a failure of the service.
 */
const FAILURES = 5;
export const COOL_MS = 30_000;
const state = new Map<string, { failures: number; openUntil: number }>();

export async function breakerFetch(url: string, init?: RequestInit, send = fetch, now = Date.now): Promise<Response> {
  if (now() < (state.get(url)?.openUntil ?? 0)) throw new Error("The AI service keeps failing; not asking it for a moment.");
  let res: Response | undefined;
  try {
    res = await send(url, init);
    return res;
  } finally {
    if (res && res.status < 500) state.delete(url);
    else {
      const failures = (state.get(url)?.failures ?? 0) + 1;
      state.set(url, { failures, openUntil: failures >= FAILURES ? now() + COOL_MS : 0 });
    }
  }
}
