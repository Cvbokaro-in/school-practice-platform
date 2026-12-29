import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getAuthSession } from "./authSession";
import { resolveSupabaseUrl } from "./supabaseUrl";

declare global {
  interface Window {
    __BOARDPREP_ENV__?: Record<string, string>;
  }
}

/*
 * The one place the app talks to Supabase client-side.
 * Reads from build-time public variables, root .env, or live in-memory
 * variables exposed via window.__BOARDPREP_ENV__ (for Railway deployments).
 * The `service_role` key must never appear anywhere in client code.
 */
function readPublicEnv(
  key: "NEXT_PUBLIC_SUPABASE_URL" | "SUPABASE_ANON_KEY",
  fallbackKey?: "SUPABASE_URL"
): string {
  const fromBuild =
    key === "NEXT_PUBLIC_SUPABASE_URL"
      ? process.env.NEXT_PUBLIC_SUPABASE_URL
      : process.env.SUPABASE_ANON_KEY;
  if (fromBuild && fromBuild.trim() !== "") {
    return fromBuild.trim();
  }
  if (typeof window !== "undefined" && window.__BOARDPREP_ENV__) {
    const fromWindow =
      window.__BOARDPREP_ENV__[key] ||
      (fallbackKey ? window.__BOARDPREP_ENV__[fallbackKey] : "");
    if (fromWindow && fromWindow.trim() !== "") {
      return fromWindow.trim();
    }
  }
  if (fallbackKey && process.env[fallbackKey] && process.env[fallbackKey]!.trim() !== "") {
    return process.env[fallbackKey]!.trim();
  }
  return "";
}

export function getPublicSupabaseConfig(): { url: string; anonKey: string } {
  const configuredUrl = readPublicEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL");
  return {
    url: resolveSupabaseUrl(
      configuredUrl,
      typeof window !== "undefined" ? window.location.origin : undefined,
      typeof window === "undefined" ? process.env.SUPABASE_URL : undefined
    ),
    anonKey: readPublicEnv("SUPABASE_ANON_KEY"),
  };
}

export function supabaseConfigured(): boolean {
  const config = getPublicSupabaseConfig();
  return config.url !== "" && config.anonKey !== "";
}

let clientInstance: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!url || !anonKey) {
    throw new Error(
      "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_ANON_KEY to the root .env file or your Railway environment variables."
    );
  }
  clientInstance ??= createClient(url, anonKey, {
    // Queries and live updates run as the signed-in person. The token comes from memory, never from localStorage.
    accessToken: async () => (await getAuthSession())?.accessToken ?? null,
  });
  return clientInstance;
}

/** Only for asking for and checking sign-in codes. It stores nothing: lib/authSession.ts takes over the session it returns. */
export function signInClient(): SupabaseClient {
  const { url, anonKey } = getPublicSupabaseConfig();
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Function callable as supabase()
function supabaseFn(): SupabaseClient {
  return getClient();
}

// Proxy allowing both `supabase()` AND `supabase.auth`, `supabase.from()`, etc.
export const supabase = new Proxy(supabaseFn, {
  get(_target, prop) {
    // React and the bundler peek at exports (for example "$$typeof"); never throw for that when Supabase is not set up
    const { url, anonKey } = getPublicSupabaseConfig();
    if (!url || !anonKey) return undefined;
    const instance = getClient();
    const value = (instance as any)[prop];
    return typeof value === "function" ? value.bind(instance) : value;
  },
}) as unknown as (() => SupabaseClient) & SupabaseClient;

export default supabase;