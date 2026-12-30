import assert from "node:assert/strict";
import { test } from "node:test";
import { invalidateRedis, throughAiCache, throughRedis } from "../src/lib/redisCache.ts";

const fakeRedis = () => {
  const data = new Map<string, string>();
  return {
    get: async (k: string) => data.get(k) ?? null,
    set: async (k: string, v: string) => void data.set(k, v),
    incr: async (k: string) => void data.set(k, String(Number(data.get(k) ?? 0) + 1)),
  };
};

test("shared reads load once until a write invalidates them", async () => {
  const redis = fakeRedis();
  let loads = 0;
  const load = async () => ++loads;
  assert.equal(await throughRedis("mocks:dataset:all", load, false, redis), 1);
  assert.equal(await throughRedis("mocks:dataset:all", load, false, redis), 1);
  invalidateRedis(["users"], redis);
  assert.equal(await throughRedis("mocks:dataset:all", load, false, redis), 1);
  invalidateRedis(["mocks"], redis);
  assert.equal(await throughRedis("mocks:dataset:all", load, false, redis), 2);
});

test("private keys and a broken Redis go to the database", async () => {
  let loads = 0;
  const load = async () => ++loads;
  const redis = fakeRedis();
  await throughRedis("profile:1", load, false, redis);
  await throughRedis("profile:1", load, false, redis);
  const down = async (): Promise<never> => {
    throw new Error("down");
  };
  assert.equal(await throughRedis("pyqs:list", load, false, { get: down, set: down, incr: down }), 3);
});

test("an identical AI question is answered once; rejected answers are not stored", async () => {
  const redis = fakeRedis();
  let calls = 0;
  const ask = (keep: boolean) => async () => ({ value: ++calls, keep });
  assert.equal(await throughAiCache("q1", ask(true), redis), 1);
  assert.equal(await throughAiCache("q1", ask(true), redis), 1);
  assert.equal(await throughAiCache("q2", ask(false), redis), 2);
  assert.equal(await throughAiCache("q2", ask(false), redis), 3);
  invalidateRedis(["mocks"], redis);
  assert.equal(await throughAiCache("q1", ask(true), redis), 1);
  const down = async (): Promise<never> => {
    throw new Error("down");
  };
  assert.equal(await throughAiCache("q1", ask(true), { get: down, set: down, incr: down }), 4);
});
