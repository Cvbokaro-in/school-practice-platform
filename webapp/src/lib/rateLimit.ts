import "server-only";
import { createHash } from "node:crypto";

/*
 * Sliding-window rate limits, kept in this server's memory. Nothing to sign up for and no keys.
 * On serverless hosting each running copy of the server counts on its own, so under heavy load the real limit is a little higher
 * than the number given. Supabase's own limits on sign-in codes apply on top.
 */
export type LimitResult = { ok: boolean; retryAfter: number };

const MAX_KEYS = 200_000; // 5000 people use several routes each; a smaller map would forget their counts

type Entry = { start: number; current: number; previous: number };
const memory = new Map<string, Entry>();

/** Two fixed windows, weighted by how much of the older one still overlaps the last `windowSec`. Refused calls are not counted. */
export function memoryLimit(key: string, limit: number, windowSec: number, now = Date.now()): LimitResult {
  const windowMs = windowSec * 1000;
  const start = Math.floor(now / windowMs) * windowMs;
  const old = memory.get(key);
  let entry: Entry;
  if (old?.start === start) entry = old;
  else entry = { start, current: 0, previous: old?.start === start - windowMs ? old.current : 0 };

  // Map keeps insertion order, so re-inserting makes this the most recently used key.
  memory.delete(key);
  memory.set(key, entry);
  if (memory.size > MAX_KEYS) memory.delete(memory.keys().next().value as string);

  const elapsed = (now - start) / windowMs;
  if (entry.previous * (1 - elapsed) + entry.current + 1 > limit) {
    // A count fades out over the window after it. Wait until enough of it has faded for one more call to fit.
    const fade = (count: number, room: number) => Math.max(0, 1 - room / count) * windowMs;
    const waitMs =
      entry.current + 1 > limit
        ? start + windowMs - now + fade(entry.current, limit - 1)
        : fade(entry.previous, limit - entry.current - 1) - (now - start);
    return { ok: false, retryAfter: Math.max(1, Math.ceil(waitMs / 1000)) };
  }
  entry.current += 1;
  return { ok: true, retryAfter: 0 };
}

export const clearMemoryLimits = () => memory.clear();

/** Emails and tokens are hashed, so neither is kept in the counters. */
export const hashKey = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

export const rateLimit = async (key: string, limit: number, windowSec: number): Promise<LimitResult> => memoryLimit(key, limit, windowSec);
