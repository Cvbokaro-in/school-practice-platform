import assert from "node:assert/strict";
import test from "node:test";
import { handleHearts } from "../src/functions/hearts.ts";

/** Just enough of the query builder for landing_hearts. */
function fakeDb(rows: Set<string>) {
  const from = () => ({
    upsert: async (row: { visitor_id: string }) => (rows.add(row.visitor_id), { error: null }),
    delete: () => ({ eq: async (_: string, id: string) => (rows.delete(id), { error: null }) }),
    select: async () => ({ count: rows.size, error: null }),
  });
  return (() => ({ from })) as unknown as Parameters<typeof handleHearts>[1];
}

test("a heart is stored once per browser, can be taken back, and bad input writes nothing", async () => {
  const rows = new Set<string>();
  const db = fakeDb(rows);
  const post = (body: unknown) => handleHearts({ method: "POST", headers: {}, body }, db);
  const id = "a1b2c3d4-e5f6";

  assert.deepEqual((await post({ id, liked: true })).body, { total: 1 });
  assert.deepEqual((await post({ id, liked: true })).body, { total: 1 });
  assert.deepEqual((await handleHearts({ method: "GET", headers: {} }, db)).body, { total: 1 });
  for (const bad of [{ id: "<script>", liked: true }, { id: "x".repeat(41), liked: true }, { id, liked: "yes" }, {}, undefined]) {
    assert.equal((await post(bad)).status, 400);
  }
  assert.equal(rows.size, 1);
  assert.deepEqual((await post({ id, liked: false })).body, { total: 0 });
});
