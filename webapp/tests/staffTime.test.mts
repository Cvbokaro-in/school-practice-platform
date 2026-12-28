import assert from "node:assert/strict";
import { test } from "node:test";

// A made-up database: every request the handler makes is answered here, so nothing leaves the machine.
process.env.SUPABASE_URL = "http://fake.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";

const calls: { table: string; method: string; body: any }[] = [];
let lastRow: { visit_start: string; updated_at: string } | null = null;

(globalThis as any).fetch = async (input: any, init?: any) => {
  const url = new URL(String(input?.url ?? input));
  const table = url.pathname.split("/").pop() as string;
  const method = init?.method ?? "GET";
  calls.push({ table, method, body: init?.body ? JSON.parse(init.body) : null });
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  if (url.pathname.startsWith("/auth/")) return reply({ id: "11111111-2222-4333-8444-555555555555" });
  if (table === "profiles") return reply([{ role: "teacher", is_suspended: false }]);
  if (table === "activity_log" && method === "GET") return reply(url.searchParams.has("screen") || !lastRow ? [] : [lastRow]);
  return reply([]);
};

const { handleStudyTime } = await import("../src/functions/studyTime.ts");
// Shaped like a real sign-in token: the server turns away anything else before asking Supabase.
const token = `e30.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString("base64url")}.sig`;
const report = (seconds: number, bearer = token) =>
  handleStudyTime({ method: "POST", headers: { authorization: `Bearer ${bearer}` }, query: {}, body: { seconds, screen: "Teacher · Dashboard" } });
const saved = () => calls.filter((c) => c.table === "activity_log" && c.method === "POST").map((c) => c.body);

test("a teacher's time is recorded for the admin, never more than really passed, and earns no streak", async () => {
  assert.equal((await report(15)).status, 200);
  assert.equal(saved()[0].seconds, 15);

  const justNow = new Date(Date.now() - 2000).toISOString();
  lastRow = { visit_start: justNow, updated_at: justNow };
  await report(90);
  assert.equal(saved()[1].seconds, 7); // 2 real seconds and 5 of slack

  assert.ok(!calls.some((c) => c.table === "study_time" || c.table === "student_sessions"));
});

test("a made-up or long-expired token is refused without asking the database", async () => {
  const before = calls.length;
  const old = `e30.${Buffer.from(JSON.stringify({ exp: 1000 })).toString("base64url")}.sig`;
  for (const bad of ["junk", "a.b.c", old]) assert.equal((await report(15, bad)).status, 401);
  assert.equal(calls.length, before);
});
