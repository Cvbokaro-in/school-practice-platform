import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as leaderboard from "../src/functions/leaderboard.ts";
import { clearMemoryLimits } from "../src/lib/rateLimit.ts";
import { guard } from "../src/lib/requestGuard.ts";
import { serverCache } from "../src/lib/serverCache.ts";

beforeEach(() => {
  clearMemoryLimits();
  serverCache.clearAll();
});

/** Answers every query with no rows and counts how many were started. */
function fakeDb() {
  const db = { queries: 0, from };
  function from() {
    db.queries++;
    const query: object = new Proxy(
      {},
      { get: (_, key) => (key === "then" ? (done: (v: unknown) => void) => done({ data: [], error: null }) : () => query) }
    );
    return query;
  }
  return db;
}

test("a burst of leaderboard requests reads the database once, for both classes", async () => {
  const db = fakeDb();
  const load = () => leaderboard.loadRankings(db as never);
  await Promise.all([load(), load(), load()]);
  await load();
  assert.equal(db.queries, 5);
});

test("a table longer than four batches of pages is read in full and in order", async () => {
  const all = Array.from({ length: 9_500 }, (_, i) => i);
  const rows = await leaderboard.fetchAll(async (from, to) => ({ data: all.slice(from, to + 1), error: null }));
  assert.deepEqual(rows, all);
});

/** 5000 students behind one school address, all opening the app within a minute. */
async function refusedAtSchool(policy: "read" | "session" | "auth" | "autosave" | "write", callsEach: number, method = "GET") {
  const route = guard(policy, () => new Response("ok"));
  let refused = 0;
  for (let student = 0; student < 5000; student++) {
    for (let call = 0; call < callsEach; call++) {
      const headers = { "x-forwarded-for": "203.0.113.7", authorization: `Bearer student-${student}` };
      const res = await route(new Request(`http://localhost/api/route${call}`, { method, headers }), undefined);
      if (res.status === 429) refused++;
    }
  }
  return refused;
}

test("a 5000-student school on one network can open the app in the same minute", async () => {
  assert.equal(await refusedAtSchool("read", 10), 0);
  assert.equal(await refusedAtSchool("session", 6), 0);
});

test("a 5000-student school on one network can ask for and enter sign-in codes", async () => {
  delete process.env.RATE_LIMIT_AUTH_PER_IP;
  assert.equal(await refusedAtSchool("auth", 2, "POST"), 0);
});

test("a 5000-student school on one network can save in the same minute", async () => {
  // Study time is reported every minute and again on each new screen; signing in saves twice.
  assert.equal(await refusedAtSchool("autosave", 8, "POST"), 0);
  assert.equal(await refusedAtSchool("write", 2, "POST"), 0);
});

test("a refused one-minute report reaches the server in full with the next one", async () => {
  const { studyReporter } = await import("../src/lib/studyReport.ts");
  const { acceptedSeconds } = await import("../src/functions/studyTime.ts");
  const sent: number[] = [];
  let refuse = true;
  const report = studyReporter(async (seconds) => {
    sent.push(seconds);
    if (refuse) throw new Error("429");
    return "saved";
  });
  assert.equal(await report(60), null);
  refuse = false;
  assert.equal(await report(60), "saved");
  await report(60);
  refuse = true;
  for (let i = 0; i < 4; i++) await report(60);
  assert.deepEqual(sent, [60, 120, 60, 60, 120, 180, 180]);
  assert.equal(acceptedSeconds(180, 180, 0), 180);
  assert.equal(acceptedSeconds(180, 60, 0), 65, "never more than the time that passed");
});
