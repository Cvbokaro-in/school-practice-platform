import assert from "node:assert/strict";
import { test } from "node:test";
import { submitOnce } from "../src/lib/submitOnce.ts";

test("a repeated hand-in is saved once; a failed or different one is sent again", async () => {
  let saved = 0;
  const save = async () => ++saved;
  const [a, b] = await Promise.all([submitOnce("u", "t", { q: "1" }, save), submitOnce("u", "t", { q: "1" }, save)]);
  assert.deepEqual([a, b, saved], [1, 1, 1]);
  assert.equal(await submitOnce("u", "t", { q: "2" }, save), 2);

  await assert.rejects(submitOnce("u", "t2", {}, async () => { throw new Error("down"); }));
  assert.equal(await submitOnce("u", "t2", {}, save), 3);
});
