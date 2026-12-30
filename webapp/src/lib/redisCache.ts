import "server-only";
import "../config/rootEnv";
import { createHash } from "node:crypto";
import { createClient } from "redis";

/**
 * Shared cache for questions, PYQs and mock tests, so a second user (or a second server, or a restart)
 * loads from Redis instead of the database. Without REDIS_URL, or with Redis down, reads go to the database.
 */
// Longer than serverCache's 3-minute fresh window, or Redis has already dropped the key when it is asked again.
const TTL_SECONDS = 15 * 60;
const PREFIXES = ["mocks:", "pyqs:list", "practicepyq:"];
const TAGS = ["mocks", "pyqs", "storage", "curriculum", "practice-pyqs"];
const VERSION_KEY = "bp:version";

type RedisLike = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  incr(key: string): Promise<unknown>;
  zAdd(key: string, member: { score: number; value: string }): Promise<unknown>;
  zRemRangeByScore(key: string, min: number, max: number): Promise<unknown>;
};

let client: RedisLike | null | undefined;
// Settles on the first connect, or after 2s, so the loads right after a restart are not skipped.
let connected: Promise<unknown> | undefined;

function getClient(): RedisLike | null {
  if (client !== undefined) return client;
  const url = process.env.REDIS_URL?.trim();
  if (!url) return (client = null);
  // No offline queue: while Redis is unreachable a command fails at once instead of holding the request.
  const redis = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: 2000 } });
  let warned = false;
  redis.on("error", (err) => {
    if (!warned) console.warn("[redisCache] Redis unavailable, using the database:", err.message);
    warned = true;
  });
  redis.on("ready", () => (warned = false));
  connected = Promise.race([redis.connect().catch(() => {}), new Promise((done) => setTimeout(done, 2000))]);
  return (client = redis as unknown as RedisLike);
}

export async function throughRedis<T>(
  key: string,
  load: () => Promise<T>,
  forceRefresh = false,
  redis = getClient()
): Promise<T> {
  if (!redis || !PREFIXES.some((p) => key.startsWith(p))) return load();
  let sharedKey: string | null = null;
  await connected;
  try {
    // The version is read before the database, so a load that overlaps a write is stored under the old version.
    sharedKey = `bp:${(await redis.get(VERSION_KEY)) ?? 0}:${key}`;
    const hit = forceRefresh ? null : await redis.get(sharedKey);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch {
    // fall through to the database
  }
  const value = await load();
  if (sharedKey && value !== undefined) {
    void redis.set(sharedKey, JSON.stringify(value), { EX: TTL_SECONDS }).catch(() => {});
  }
  return value;
}

const AI_TTL_SECONDS = 24 * 60 * 60;

/**
 * Reuses the AI's answer to an identical question. `input` is everything sent to the model, so a prompt edit
 * starts fresh. `ask` returns `keep: false` for answers that must not be repeated. Failures are never stored.
 */
export async function throughAiCache<T>(
  input: string,
  ask: () => Promise<{ value: T; keep: boolean }>,
  redis = getClient()
): Promise<T> {
  if (!redis) return (await ask()).value;
  const key = `bp:ai:${createHash("sha256").update(input).digest("hex")}`;
  await connected;
  try {
    const hit = await redis.get(key);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch {
    // fall through to the AI
  }
  const { value, keep } = await ask();
  if (keep) void redis.set(key, JSON.stringify(value), { EX: AI_TTL_SECONDS }).catch(() => {});
  return value;
}

/** After a teacher or admin write: move to a new version; the old keys expire by themselves. */
export function invalidateRedis(tags: string[], redis = getClient()) {
  if (redis && tags.some((t) => TAGS.includes(t))) void redis.incr(VERSION_KEY).catch(() => {});
}

const PRESENCE_KEY = "bp:presence";
const PRESENCE_MS = 2 * 60_000;

/** A landing-page visitor said "still here". Friday counts members seen in the last 2 minutes. */
export async function markPresent(id: string, redis = getClient(), now = Date.now()) {
  if (!redis) return;
  await connected;
  try {
    await redis.zAdd(PRESENCE_KEY, { score: now, value: id });
    await redis.zRemRangeByScore(PRESENCE_KEY, 0, now - PRESENCE_MS);
  } catch {
    // a missed count is fine
  }
}
