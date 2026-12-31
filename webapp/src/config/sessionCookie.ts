import "server-only";
import "./rootEnv";
import { LOGIN_MAX_AGE_SECONDS } from "./loginCookie";
import { timedFetch } from "./supabaseAdmin";

/*
 * The Supabase sign-in, kept where scripts on the page cannot read it. The browser used to hold it in localStorage, where any
 * injected script could copy the long-lived refresh token and use it elsewhere for weeks.
 *
 * Both cookies are HttpOnly and are only ever sent to /api/auth/session. That route hands the page a short-lived access token,
 * which lives in memory (lib/authSession.ts). The refresh token never reaches the page again after sign-in.
 */
const ACCESS = "bp_at";
const REFRESH = "bp_rt";
const PATH = "/api/auth/session";
/** Browsers drop cookies over 4096 bytes. A larger access token is simply fetched again when needed. */
const MAX_COOKIE = 3800;

export type Tokens = { access_token: string; refresh_token: string };

const options = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: PATH,
  maxAge,
});

type CookieOptions = ReturnType<typeof options>;
type CookieJar = { cookies: { set(name: string, value: string, options: CookieOptions): unknown } };

export function writeTokens(res: CookieJar, tokens: Tokens) {
  const fits = tokens.access_token.length <= MAX_COOKIE;
  res.cookies.set(ACCESS, fits ? tokens.access_token : "", options(fits ? LOGIN_MAX_AGE_SECONDS : 0));
  res.cookies.set(REFRESH, tokens.refresh_token, options(LOGIN_MAX_AGE_SECONDS));
}

export function clearTokens(res: CookieJar) {
  res.cookies.set(ACCESS, "", options(0));
  res.cookies.set(REFRESH, "", options(0));
}

function read(header: string | null, name: string): string | null {
  const value = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(header ?? "")?.[1];
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export const readTokens = (cookieHeader: string | null) => ({ access: read(cookieHeader, ACCESS), refresh: read(cookieHeader, REFRESH) });

/** What the page needs to know about a token. Not a security check: every API route verifies the token with Supabase. */
export function describeToken(jwt: string | null): { expiresAt: number; user: { id: string; email: string } } | null {
  try {
    const claims = JSON.parse(Buffer.from(jwt!.split(".")[1], "base64url").toString("utf8"));
    if (typeof claims.sub !== "string" || typeof claims.exp !== "number") return null;
    return { expiresAt: claims.exp, user: { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" } };
  } catch {
    return null;
  }
}

async function authApi(path: string, init: RequestInit) {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_ANON_KEY || "";
  if (!url || !key) throw new Error("Supabase is not configured.");
  return timedFetch(`${url}/auth/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: { apikey: key, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(8_000),
  });
}

/** New tokens, "ended" when Supabase says the sign-in is over, or an exception when it could not be asked. */
export async function renewTokens(refreshToken: string): Promise<Tokens | "ended"> {
  const res = await authApi("token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: refreshToken }) });
  if ([400, 401, 403, 404].includes(res.status)) return "ended";
  if (!res.ok) throw new Error(`Supabase Auth answered ${res.status}.`);
  const json = (await res.json()) as Partial<Tokens>;
  if (!json.access_token || !json.refresh_token) throw new Error("Supabase Auth sent no tokens.");
  return { access_token: json.access_token, refresh_token: json.refresh_token };
}

export async function tokenIsGood(accessToken: string): Promise<boolean> {
  const res = await authApi("user", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status >= 500 || res.status === 429) throw new Error(`Supabase Auth answered ${res.status}.`);
  return res.ok;
}

/** Ends the sign-in at Supabase too, so a copied refresh token stops working. */
export async function revoke(accessToken: string) {
  await authApi("logout?scope=global", { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
}
