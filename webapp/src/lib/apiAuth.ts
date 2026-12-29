import { isTestEmail } from "@/config/testLogin";
import { authIsLive, getSession } from "./auth";
import { getCached, invalidateClientCache, swrFetch } from "./clientCache";
import { getAuthSession, renewAccessToken } from "./authSession";

/** The next call gets a new token from the server, for example after this one was refused. */
export const clearCachedAccessToken = renewAccessToken;

export async function getAccessToken(): Promise<string | null> {
  const session = getSession();
  if (session?.userId === "admin" || session?.userId === "admin-key") {
    return "admin";
  }
  if (session && isTestEmail(session.userId)) return session.userId;
  const liveAuth = authIsLive();
  if (liveAuth) {
    const live = await getAuthSession();
    if (live) return live.accessToken;
  }
  return liveAuth ? null : session?.role ?? null;
}

/** For saves the server did not confirm (it failed, timed out or could not be reached). Never report these as done. */
export const SAVE_UNCONFIRMED = "The server did not confirm it. Check your connection and try again.";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type ApiCallOptions<T = unknown> = {
  method?: string;
  body?: unknown;
  /** Optional callback invoked when background Stale-While-Revalidate sync completes with fresh server data */
  onUpdate?: (fresh: T) => void;
  /** Force network fetch instead of serving from client cache */
  forceNetwork?: boolean;
  /** Custom client cache TTL in ms (default: 150_000 = 2.5 minutes) */
  ttlMs?: number;
  /** How long to wait for the server before giving up, in ms (default 8000). AI answers need longer. */
  timeoutMs?: number;
};

async function rawNetworkFetch<T>(
  path: string,
  effectiveToken: string | null,
  method: string,
  body?: unknown,
  forceNetwork?: boolean,
  timeoutMs = 8000
): Promise<T | null> {
  let res: Response;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: method === "GET" && !forceNetwork ? "default" : "no-store",
      headers: {
        "x-boardprep-scope": getSession()?.userId ?? "anon",
        ...(effectiveToken ? { Authorization: `Bearer ${effectiveToken}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch {
    return null;
  }

  // Temporary server failures should degrade to existing cache/fallback data instead of
  // becoming an uncaught ApiError. Authentication and other 4xx responses keep their
  // existing contract and handling.
  if (res.status >= 500) {
    return null;
  }

  const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(res.status, json.error ?? "Request failed. Please try again.");
  }
  return json as T;
}

/**
 * Calls a backend API route with automatic Stale-While-Revalidate (SWR) caching for GET requests
 * and automatic cache invalidation for write mutations (POST, PUT, PATCH, DELETE).
 */
export async function apiCall<T>(
  path: string,
  token?: string | null,
  init: ApiCallOptions<T> = {}
): Promise<T | null> {
  const method = (init.method ?? "GET").toUpperCase();
  const effectiveToken = token !== undefined ? token : await getAccessToken();
  const cacheKey = `api:${path}`;

  if (method === "GET") {
    try {
      return await swrFetch<T | null>(
        cacheKey,
        async () => {
          const fresh = await rawNetworkFetch<T>(path, effectiveToken, "GET", undefined, init.forceNetwork);
          if (fresh === null) {
            const fallback = getCached<T>(cacheKey);
            if (fallback !== null) return fallback;
          }
          return fresh;
        },
        {
          ttlMs: init.ttlMs ?? 150 * 1000,
          onUpdate: init.onUpdate
            ? (fresh) => {
                if (fresh !== null) init.onUpdate!(fresh);
              }
            : undefined,
          forceNetwork: init.forceNetwork,
        }
      );
    } catch (err) {
      const fallback = getCached<T>(cacheKey);
      if (fallback !== null) return fallback;
      throw err;
    }
  }

  // For mutations (POST, PUT, PATCH, DELETE), execute immediately and invalidate related caches
  const result = await rawNetworkFetch<T>(path, effectiveToken, method, init.body, true, init.timeoutMs);
  const baseResource = path.split("?")[0];
  invalidateClientCache(`api:${baseResource}`);
  return result;
}