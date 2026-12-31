import "server-only";
import { NextResponse } from "next/server";
import { ADMIN_COOKIE } from "@/config/adminKey";
import { clientIp } from "@/lib/clientIp";
import { log } from "@/lib/log";
import { hashKey, rateLimit, type LimitResult } from "@/lib/rateLimit";

/*
 * Every API route is wrapped in guard(): it applies the rate limit, caps the body size and refuses malformed JSON before the
 * handler runs. (Next.js already answers 405 for methods a route does not export.)
 *
 * Two counts per request:
 *   limit    per signed-in person and route (or per address when there is no sign-in)
 *   ipLimit  per address over all routes of that policy. It is high on purpose: a whole school shares one address, so a low
 *            number would lock out a classroom. It is there to stop one machine inventing endless tokens.
 */
const MINUTE = 60;
export const POLICIES = {
  /** Opening the app reads about 10 things, so 5000 students at one school address need about 50,000 in a minute. */
  read: { limit: 60, ipLimit: 60_000, windowSec: MINUTE },
  /** Signing in saves twice, so 5000 students at one school address need 10,000. */
  write: { limit: 60, ipLimit: 15_000, windowSec: MINUTE },
  /** Not raised with the rest: every call costs the school money at the AI service. */
  ai: { limit: 15, ipLimit: 600, windowSec: MINUTE },
  /** Handing in a mock test. A timed test ends for a whole year group at the same second. */
  submit: { limit: 10, ipLimit: 7500, windowSec: MINUTE },
  /** Small saves the app sends by itself (test sessions, study time every minute and on each new screen). Sized for 5000 busy students at one address. */
  autosave: { limit: 120, ipLimit: 50_000, windowSec: MINUTE },
  /** Page start-up and "am I still signed in" checks: counted per address only. */
  session: { limit: null, ipLimit: 40_000, windowSec: MINUTE },
  /** Codes and sign-in look-ups: two per person signing in, and a whole school can arrive from one address. Per-email limits are in /api/auth/otp. */
  auth: { limit: null, ipLimit: 15_000, windowSec: 10 * MINUTE },
  /** Wrong keys are also locked out after five tries (config/adminKey.ts). */
  adminLogin: { limit: null, ipLimit: 30, windowSec: 10 * MINUTE },
  /** The landing page heart, pressed without signing in. Low, because each made-up visitor id can add a row. */
  heart: { limit: null, ipLimit: 200, windowSec: 10 * MINUTE },
} as const satisfies Record<string, { limit: number | null; ipLimit: number; windowSec: number }>;

export type PolicyName = keyof typeof POLICIES;

const MB = 1024 * 1024;
const DEFAULT_MAX_BYTES = 1 * MB;

type Options = { maxBytes?: number; tooBig?: string };

const json = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const waitText = (seconds: number) => {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
};

export const tooMany = ({ retryAfter }: LimitResult) =>
  json(
    429,
    { error: `Too many requests. Wait ${waitText(retryAfter)} and try again.`, retryAfter },
    { "Retry-After": String(retryAfter) }
  );

/** Who is asking, without checking the token yet (the handler does that). */
function caller(req: Request, ip: string) {
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (bearer && bearer !== "admin") return `t:${hashKey(bearer)}`;
  const admin = new RegExp(`(?:^|;\\s*)${ADMIN_COOKIE}=([^;]+)`).exec(req.headers.get("cookie") ?? "")?.[1];
  return admin ? `a:${hashKey(admin)}` : `ip:${ip}`;
}

async function checkLimits(req: Request, name: PolicyName): Promise<LimitResult | null> {
  const policy: { limit: number | null; ipLimit: number; windowSec: number } = POLICIES[name];
  const override = name === "auth" ? Number(process.env.RATE_LIMIT_AUTH_PER_IP) : 0;
  const ip = clientIp(req.headers);
  // While developing, signing in again and again is normal.
  if (name === "adminLogin" && process.env.NODE_ENV === "development") return null;
  const checks = [rateLimit(`${name}:ip:${ip}`, override > 0 ? Math.floor(override) : policy.ipLimit, policy.windowSec)];
  if (policy.limit !== null) {
    // Ids inside the path are folded together, so walking through /api/mocks/1, /2, /3 counts as one route.
    const route = new URL(req.url).pathname.split("/").slice(0, 4).map((part, i) => (i === 3 && /\d/.test(part) ? ":id" : part)).join("/");
    checks.push(rateLimit(`${name}:${req.method}:${route}:${caller(req, ip)}`, policy.limit, policy.windowSec));
  }
  return (await Promise.all(checks)).find((r) => !r.ok) ?? null;
}

/** Reads the body but stops as soon as it passes the cap. Content-Length alone can be missing or untrue. */
async function readCapped(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function guard<Context = unknown>(
  name: PolicyName,
  handler: (req: Request, context: Context) => Promise<Response> | Response,
  { maxBytes = DEFAULT_MAX_BYTES, tooBig = "That request is too large." }: Options = {}
) {
  const run = async (req: Request, context: Context): Promise<Response> => {
    // Another website must not be able to act with this visitor's cookies.
    if (!["GET", "HEAD"].includes(req.method) && req.headers.get("sec-fetch-site") === "cross-site") {
      return json(403, { error: "This request came from another website." });
    }
    const refused = await checkLimits(req, name);
    if (refused) return tooMany(refused);
    if (req.method === "GET" || req.method === "HEAD") return handler(req, context);

    const length = req.headers.get("content-length");
    if (Number(length ?? 0) > maxBytes) return json(413, { error: tooBig });

    // Uploads are parsed by their own route, which needs the original stream; insist on a declared size instead.
    if ((req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
      return length ? handler(req, context) : json(411, { error: "The upload did not say how large it is." });
    }

    const text = await readCapped(req, maxBytes);
    if (text === null) return json(413, { error: tooBig });
    if (text.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return json(400, { error: "The request was not valid JSON." });
      }
      if (parsed === null || typeof parsed !== "object") return json(400, { error: "The request must be a JSON object." });
    }
    return handler(new Request(req.url, { method: req.method, headers: req.headers, body: text || undefined }), context);
  };

  // One line per request with how long it took; friday.py works out the p95 from these.
  return async (req: Request, context: Context): Promise<Response> => {
    const started = performance.now();
    let status = 500;
    try {
      const response = await run(req, context);
      status = response.status;
      return response;
    } finally {
      // Ids are folded away; the health check is skipped because it is polled every few seconds.
      const route = new URL(req.url).pathname.replace(/\/[^/]*\d[^/]*/g, "/:id");
      if (route !== "/api/health") {
        log(status >= 500 ? "error" : "info", "request", { method: req.method, route, status, ms: Math.round(performance.now() - started) });
      }
    }
  };
}
