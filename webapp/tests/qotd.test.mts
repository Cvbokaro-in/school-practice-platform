import assert from "node:assert/strict";
import { test } from "node:test";
import { claimQotdTry, closeQotdTries, saveQotdBest } from "../src/services/qotdAttempts.ts";
import { checkScheduledDay, createQotd, getTodayDateString, optionLetter, updateQotd } from "../src/services/qotdService.ts";

test("an option that starts with the word A is not read as the letter A", () => {
  for (const s of ["A convex lens", "a concave mirror", "carbon", "d orbital", "Both of these"]) assert.equal(optionLetter(s), null, s);
  for (const [s, l] of [["B", "b"], ["(c)", "c"], ["d.", "d"], ["option a", "a"], ["b) 12 cm", "b"]]) assert.equal(optionLetter(s), l, s);
});

test("today is the day in India, whatever clock the server runs on", () => {
  assert.equal(getTodayDateString(new Date("2026-12-19T22:00:00Z")), "2026-12-20"); // 03:30 in India
  assert.equal(getTodayDateString(new Date("2026-12-19T18:00:00Z")), "2026-12-19");
});

test("a question cannot be scheduled for a day that has passed or does not exist", async () => {
  const today = getTodayDateString();
  const yesterday = getTodayDateString(new Date(Date.now() - 86_400_000));
  assert.equal(checkScheduledDay(today), today);
  assert.equal(checkScheduledDay("2096-02-29"), "2096-02-29");
  assert.throws(() => checkScheduledDay(yesterday), /already passed/);
  for (const bad of ["2099-02-31", "2099-02-29", "2099-13-01", "tomorrow", "2099"]) assert.throws(() => checkScheduledDay(bad), /not a real date/, bad);
  // An old question can still be corrected without moving it.
  assert.equal(checkScheduledDay(yesterday, yesterday), yesterday);

  const input = { question_text: "Q", correct_answer: "A", subject: "Physics", class_level: 10 };
  await assert.rejects(createQotd(null, { ...input, scheduled_date: yesterday }), /already passed/);
  await assert.rejects(updateQotd("q", { scheduled_date: "2099-02-31" }), /not a real date/);
});

/** Just enough of the database's query builder for xp_log. */
function fakeDb() {
  const rows: any[] = [];
  const from = () => {
    const where: ((r: any) => boolean)[] = [];
    let added: any[] | null = null;
    let patch: any = null;
    const q: any = {
      upsert(row: any) {
        added = [];
        for (const one of [row].flat()) {
          if (rows.some((r) => r.student_id === one.student_id && r.kind === one.kind && r.item_key === one.item_key)) continue;
          rows.push({ ...one, id: rows.length + 1 });
          added.push(one);
        }
        return q;
      },
      update(p: any) { patch = p; return q; },
      select() { return q; },
      eq(k: string, v: unknown) { where.push((r) => r[k] === v); return q; },
      lt(k: string, v: number) { where.push((r) => r[k] < v); return q; },
      maybeSingle: async () => ({ data: rows.find((r) => where.every((f) => f(r))) ?? null, error: null }),
      then(done: (v: unknown) => unknown) {
        if (patch) rows.filter((r) => where.every((f) => f(r))).forEach((r) => Object.assign(r, patch));
        return done({ data: added, error: null });
      },
    };
    return q;
  };
  return { rows, db: { from } as any };
}

test("a student gets 5 tries, and only the best one counts as XP", async () => {
  const { rows, db } = fakeDb();
  const gained: number[] = [];
  for (const [n, score] of [40, 80, 60, 100, 0].entries()) {
    assert.equal(await claimQotdTry("s", "q", db), n + 1);
    gained.push((await saveQotdBest("s", "q", { accuracyPercent: score, isCorrect: score >= 75 }, db)).xpGained);
  }
  await assert.rejects(claimQotdTry("s", "q", db), /all 5 attempts/);
  assert.deepEqual(gained, [4, 4, 0, 2, 0]);
  assert.equal(rows.find((r) => r.kind === "qotd").xp, 10);
  assert.equal(await claimQotdTry("other", "q", db), 1);
});

test("opening the explanation needs one try and ends the rest", async () => {
  const { db } = fakeDb();
  await assert.rejects(closeQotdTries("s", "q", db), /once before/);
  await claimQotdTry("s", "q", db);
  await saveQotdBest("s", "q", { accuracyPercent: 70, isCorrect: false }, db);
  assert.equal(await closeQotdTries("s", "q", db), 7);
  await assert.rejects(claimQotdTry("s", "q", db), /all 5 attempts/);
});
