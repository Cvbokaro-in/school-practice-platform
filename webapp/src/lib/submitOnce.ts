import { createHash } from "node:crypto";

/*
 * The same hand-in (student, test, answers) within a minute gets the first one's result instead of a second attempt.
 * shortcut: held in this server's memory; needs a database unique key if there is ever more than one server.
 */
const recent = new Map<string, Promise<unknown>>();
export const HOLD_MS = 60_000;

export function submitOnce<T>(userId: string, testId: string, answers: unknown, submit: () => Promise<T>): Promise<T> {
  const key = `${userId}:${testId}:${createHash("sha256").update(JSON.stringify(answers)).digest("hex")}`;
  const held = recent.get(key);
  if (held) return held as Promise<T>;
  const result = submit();
  recent.set(key, result);
  result.then(
    () => setTimeout(() => recent.delete(key), HOLD_MS).unref(),
    () => recent.delete(key) // a failed hand-in can be tried again at once
  );
  return result;
}
