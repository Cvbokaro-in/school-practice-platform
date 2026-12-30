/* Calls real route exports, so the guard, the handler and the reply are tested together. No database or AI is reached. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, PATCH } from "../src/app/api/profile/route.ts";
import { POST as presence } from "../src/app/api/presence/route.ts";
import { breakerFetch, COOL_MS } from "../src/lib/breaker.ts";
import { escapeLike } from "../src/lib/escapeLike.ts";

const url = "http://localhost/api/profile";

test("a profile needs a sign-in, and the request is logged with its time", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "log", (line: string) => void lines.push(line));
  const res = await GET(new Request(url), undefined);
  assert.equal(res.status, 401);
  const entry = lines.map((l) => JSON.parse(l)).find((l) => l.msg === "request");
  assert.equal(entry.route, "/api/profile");
  assert.equal(entry.status, 401);
  assert.equal(typeof entry.ms, "number");
});

test("bad JSON, another website and a flood are refused", async (t) => {
  t.mock.method(console, "log", () => {});
  const patch = (body: string, headers: Record<string, string> = {}) =>
    PATCH(new Request(url, { method: "PATCH", body, headers }), undefined);
  assert.equal((await patch("{not json")).status, 400);
  assert.equal((await patch("{}", { "sec-fetch-site": "cross-site" })).status, 403);
  let last = 0;
  for (let i = 0; i < 61; i++) last = (await patch("{}")).status;
  assert.equal(last, 429);
});

test("the breaker stops asking a failing service, then tries again", async () => {
  let calls = 0;
  let clock = 1_000;
  const down = (async () => {
    calls++;
    return new Response("", { status: 500 });
  }) as typeof fetch;
  const ask = () => breakerFetch("https://ai.test/model", undefined, down, () => clock);
  for (let i = 0; i < 5; i++) await ask();
  await assert.rejects(ask());
  assert.equal(calls, 5);
  clock += COOL_MS;
  await ask();
  assert.equal(calls, 6);
});

test("like wildcards in an email are made ordinary", () => {
  assert.equal(escapeLike("a_b%c@x.in"), "a\\_b\\%c@x.in");
});

test("presence takes only a short random id", async (t) => {
  t.mock.method(console, "log", () => {});
  const ping = (body: string) => presence(new Request("http://localhost/api/presence", { method: "POST", body }), undefined);
  assert.equal((await ping(JSON.stringify({ id: "a1b2c3d4-e5f6" }))).status, 204);
  assert.equal((await ping(JSON.stringify({ id: "<script>" }))).status, 400);
  assert.equal((await ping(JSON.stringify({ id: "x".repeat(41) }))).status, 400);
});
