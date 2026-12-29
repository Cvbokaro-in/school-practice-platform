import assert from "node:assert/strict";
import { test } from "node:test";
import { clearProgress, loadProgress, saveProgress } from "../src/lib/progress.ts";

test("starting a second test does not overwrite the first one's unsent answers", () => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) },
  });
  const progress = (testId: string) => ({ testId, answers: { q: testId }, review: [], index: 0, endsAt: 1 });
  saveProgress("u", progress("a"));
  saveProgress("u", progress("b"));
  assert.equal(loadProgress("u", "a")?.answers.q, "a");
  assert.equal(loadProgress("u")?.testId, "b"); // the resume bar shows the latest
  clearProgress("u", "a");
  assert.equal(loadProgress("u")?.testId, "b");
  clearProgress("u", "b");
  assert.equal(loadProgress("u"), null);
});
