import "server-only";
import { hasAdminSession } from "../config/adminKey";
import { log } from "../lib/log";
import { backendSupabaseConfigured, bearerToken, HttpError, verifyStudentToken, type VerifiedUser } from "../config/supabaseAdmin";

/** Framework-free request/response shapes so handlers can be called from Next.js routes or tests. */
export type BackendRequest = {
  method: string;
  /** Header names must be lower-case. */
  headers: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  body?: unknown;
};
export type BackendResponse = {
  status: number;
  body: unknown;
  cacheControl?: string;
  headers?: Record<string, string>;
};

/** Anything about a signed-in person. Never kept by a proxy, or by the browser of a shared computer after signing out. */
export const PRIVATE_READ_CACHE_CONTROL = "private, no-store";

export const ok = (
  body: unknown,
  status = 200,
  cacheControl?: string,
  headers?: Record<string, string>
): BackendResponse => ({
  status,
  body,
  ...(cacheControl ? { cacheControl } : {}),
  ...(headers ? { headers } : {}),
});

/** Attaches `Cache-Control: private, no-store` for user-specific read endpoints. */
export const okPrivateRead = (
  body: unknown,
  status = 200,
  headers?: Record<string, string>
): BackendResponse =>
  ok(body, status, PRIVATE_READ_CACHE_CONTROL, {
    "Cache-Control": PRIVATE_READ_CACHE_CONTROL,
    ...(headers ?? {}),
  });

export const fail = (status: number, error: string): BackendResponse => ({
  status,
  body: { error },
  cacheControl: "no-store",
});

export function authenticate(req: BackendRequest): Promise<VerifiedUser> {
  return verifyStudentToken(bearerToken(req.headers["authorization"]));
}

/**
 * School content (notices, papers, test names, the daily question) is for signed-in people only. Throws 401 or 403 otherwise.
 * Without a database (offline local use) there is nobody to check against.
 */
export async function requireSignedIn(req: BackendRequest): Promise<void> {
  if (!backendSupabaseConfigured || hasAdminSession(req.headers["cookie"])) return;
  await authenticate(req);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Checks an id before it goes anywhere near a query. */
export function requireId(value: unknown, name = "id"): string {
  const id = typeof value === "string" ? value.trim() : "";
  if (!UUID.test(id)) throw new HttpError(400, `A valid ${name} is required.`);
  return id;
}

export function asObject(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** Turns anything thrown into a response; unexpected errors are logged, not leaked. */
export function toResponse(err: unknown): BackendResponse {
  if (err instanceof HttpError) return fail(err.status, err.message);
  log("error", "unhandled error", { error: err instanceof Error ? err.stack : err });
  return fail(500, "Something went wrong. Please try again.");
}
