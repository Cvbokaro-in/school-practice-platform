import "server-only";
import "./rootEnv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hashCacheToken, serverCache } from "../lib/serverCache";

let admin: SupabaseClient | null = null;

// A hung database call must not hold a request for ever. Long enough to upload a 50 MB paper.
const DB_TIMEOUT_MS = 120_000;
export const timedFetch: typeof fetch = (input, init) =>
  fetch(directUrl(input), { ...init, signal: AbortSignal.any([AbortSignal.timeout(DB_TIMEOUT_MS), ...(init?.signal ? [init.signal] : [])]) });

function resolveSupabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}

/**
 * On the school PC the public address leads out to the internet and back (about a second a call), so the server's own calls go
 * to SUPABASE_INTERNAL_URL when it is set. The client keeps the public address, because it signs file links that browsers open.
 */
function directUrl(input: Parameters<typeof fetch>[0]): Parameters<typeof fetch>[0] {
  const direct = process.env.SUPABASE_INTERNAL_URL?.trim().replace(/\/+$/, "");
  const known = resolveSupabaseUrl()?.trim().replace(/\/+$/, "");
  return direct && known && typeof input === "string" && input.startsWith(`${known}/`) ? direct + input.slice(known.length) : input;
}

/** Supabase client using the service role key. Bypasses RLS, never send this key to the browser. */
export function getSupabaseAdmin(): SupabaseClient {
  if (admin) return admin;
  const url = resolveSupabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new HttpError(
      500,
      "Backend database is not configured. Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: timedFetch } });
  return admin;
}

/** An error that carries the HTTP status the handler should answer with. */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "HttpError";
  }
}

export const backendSupabaseConfigured: boolean = Boolean(
  resolveSupabaseUrl() && process.env.SUPABASE_SERVICE_ROLE_KEY
);

export type VerifiedUser = {
  userId: string;
  classLevel?: number;
  role: "student" | "teacher" | "admin";
  subject?: string;
};

/** Pulls the token out of an `Authorization: Bearer <token>` header. */
export function bearerToken(header: string | null | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return match ? match[1] : null;
}

const EXPIRED = "Your sign-in has expired. Please sign in again.";

/** A cheap look before asking Supabase, so a flood of made-up or old tokens costs it nothing. This is not the check itself. */
function looksLive(jwt: string): boolean {
  try {
    const [, claims, signature] = jwt.split(".");
    const { exp } = JSON.parse(Buffer.from(claims, "base64url").toString("utf8"));
    return Boolean(signature) && exp * 1000 > Date.now() - 5 * 60_000; // 5 minutes of slack for a server clock that runs fast
  } catch {
    return false;
  }
}

/**
 * Verifies a JWT from a student, teacher, or admin, and looks up their profile row.
 * Uses a short server-side cache (30 s, no stale serving) so a role change or suspension
 * takes effect quickly.
 */
export async function verifyStudentToken(jwt: string | null): Promise<VerifiedUser> {
  if (!jwt) throw new HttpError(401, "Sign in to use this feature.");
  if (!looksLive(jwt)) throw new HttpError(401, EXPIRED);

  const cacheKey = `auth:token:${hashCacheToken(jwt)}`;
  return serverCache.getOrFetch<VerifiedUser>(
    cacheKey,
    async () => {
      const client = getSupabaseAdmin();
      const { data: authUser, error: authError } = await client.auth.getUser(jwt);
      if (authError || !authUser.user) {
        throw new HttpError(401, EXPIRED);
      }
      let { data: profile, error: profileError } = await client
        .from("profiles")
        .select("role, class_level, subject, is_suspended")
        .eq("id", authUser.user.id)
        .maybeSingle();

      if (profileError) {
        const fallback = await client
          .from("profiles")
          .select("role, class_level, is_suspended")
          .eq("id", authUser.user.id)
          .maybeSingle();
        if (fallback.error) throw fallback.error;
        profile = fallback.data ? { ...fallback.data, subject: null } : null;
      }

      // Suspending a user in the admin screen must actually stop their API access,
      // not just hide the row from the UI. Cached for 30 s only (see ttlMs below).
      if (profile?.is_suspended === true) {
        throw new HttpError(403, "This account is suspended. Contact your school.");
      }

      const rawRole = profile?.role;
      const role: "student" | "teacher" | "admin" =
        rawRole === "teacher" || rawRole === "admin" ? rawRole : "student";

      return {
        userId: authUser.user.id,
        classLevel: profile?.class_level ?? undefined,
        role,
        subject: profile?.subject ? String(profile.subject) : undefined,
      };
    },
    {
      // Longer than the one-minute study report, so a busy school does not re-check every token on every report.
      // Suspending or changing someone in the app clears this at once (tags below).
      ttlMs: 2 * 60 * 1000,
      staleWhileRevalidateMs: 0,
      tags: ["auth", "users"],
    }
  );
}

export const supabaseIsConfigured = backendSupabaseConfigured;
