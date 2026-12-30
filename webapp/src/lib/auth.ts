import { escapeLike } from "./escapeLike";
import type { SuspensionInfo } from "@/config/suspension";
import type { AppRole, AppSession } from "./types";
import { adoptSession, endAuthSession, getAuthSession, keepSession } from "./authSession";
import { signInClient, supabase, supabaseConfigured } from "./supabase";
import { clearClientCache, setCacheScope } from "./clientCache";
import { forgetHome, rememberHome } from "./savedHome";

/*
 * Sign-in. The school registration number is checked against the school's list, Supabase emails a 6-digit code,
 * and the code is verified by Supabase Auth. We never write our own OTP logic.
 * The role, class, section (for students; ignored for teachers) and subject (for teachers; ignored for students)
 * come from the `profiles` table. See docs/security.md.
 */

const SESSION_KEY = "boardprep.session";
const PENDING_KEY = "boardprep.pending";
/** Set at sign-in; the dashboard plays the streak fire once and removes it. */
export const STREAK_FIRE_KEY = "boardprep.streakFire";
const CLASS_KEY = "boardprep.class";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_SENDS = 4;
const CODE_LENGTH = 6;

export function authIsLive(): boolean {
  return supabaseConfigured();
}

const ADMIN_KEY_USER = "admin-key";
const ADMIN_KEY_MIN = 16;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const regNoPattern = /^[A-Za-z0-9][A-Za-z0-9\-/ ]{2,19}$/;

type Result = { ok: true } | { ok: false; error: string; suspended?: SuspensionInfo; wrongCode?: boolean };
export type SignInResult =
  | { ok: true; direct?: boolean }
  | { ok: false; error: string; field?: "email" | "regNo"; suspended?: SuspensionInfo };

function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    Promise.resolve(promise)
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

function saveSession(session: AppSession): Result {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    setCacheScope(session.userId);
    rememberHome(session.admin ? "admin" : session.role);
  } catch {
    return {
      ok: false,
      error: "Your browser blocked saving the session. Allow site data and retry.",
    };
  }
  return { ok: true };
}

function validate(
  rawEmail: string,
  rawRegNo: string
):
  | { ok: true; email: string; regNo: string }
  | { ok: false; error: string; field: "email" | "regNo" } {
  const email = rawEmail.trim().toLowerCase();
  if (!emailPattern.test(email)) {
    return {
      ok: false,
      field: "email",
      error: "Enter a valid email address, like name@school.com.",
    };
  }
  const regNo = rawRegNo.trim();
  if (!regNoPattern.test(regNo)) {
    return {
      ok: false,
      field: "regNo",
      error: "Enter your school registration number (students) or Employee ID (teachers): 3 to 20 letters or numbers.",
    };
  }
  return { ok: true, email, regNo };
}

type Pending = { email: string; regNo: string; sentAt: number; sends: number };

function readPending(): Pending | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as Pending) : null;
  } catch {
    return null;
  }
}

function writePending(p: Pending) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    /* the code screen will ask the student to start again */
  }
}

/** Gives a fresh answer for the bot check (components/useHumanCheck.ts). Each one works once. */
export type GetProof = () => Promise<string>;

const CHECK_FAILED = "The security check did not finish. Reload the page and try again.";
const UNREACHABLE = "We could not reach the server. Check your connection and try again.";
const AUTH_REQUEST_TIMEOUT_MS = 30_000;

export async function withAuthTimeout<T>(request: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Sign-in request timed out.")),
          AUTH_REQUEST_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

/** Runs the bot check and asks the server whether this email may go on (see app/api/auth/otp). Returns an error text or null. */
async function passGate(step: "request" | "verify", email: string, getProof: GetProof): Promise<string | null> {
  let proof: string;
  try {
    proof = await getProof();
  } catch {
    return CHECK_FAILED;
  }
  try {
    const res = await fetch("/api/auth/otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step, email, proof }),
    });
    if (res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    return json.error ?? "Something went wrong. Please try again.";
  } catch {
    return UNREACHABLE;
  }
}

export async function requestOtp(
  rawEmail: string,
  rawRegNo: string,
  getProof: GetProof
): Promise<SignInResult> {
  const email = rawEmail.trim();
  const regNo = rawRegNo.trim();
  // These accounts are ranking data only (scripts/test-students.mjs): nobody signs in as one.
  if (/@boardprep\.local$/i.test(email)) {
    return { ok: false, field: "email", error: "This email cannot be used to sign in." };
  }
  const typed = rawEmail.trim();
  if (
    !emailPattern.test(typed) &&
    typed.length >= ADMIN_KEY_MIN &&
    !/\s/.test(typed)
  ) {
    return adminKeySignIn(typed, getProof);
  }
  const checked = validate(rawEmail, rawRegNo);
  if (!checked.ok) return checked;
  if (!authIsLive()) {
    return {
      ok: false,
      error:
        "BoardPrep is not connected to its database. Please tell the person who manages it.",
    };
  }
  return requestLive(checked.email, checked.regNo, getProof);
}

async function adminKeySignIn(key: string, getProof: GetProof): Promise<SignInResult> {
  let proof: string;
  try {
    proof = await getProof();
  } catch {
    return { ok: false, error: CHECK_FAILED };
  }
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, proof }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        field: "email",
        error: json.error ?? "That admin key is not right.",
      };
    }
  } catch {
    return {
      ok: false,
      error: "We could not reach the server. Check your connection and try again.",
    };
  }
  const saved = saveSession({
    userId: ADMIN_KEY_USER,
    role: "admin",
    displayName: "Admin",
    email: "admin",
    section: "A",
    admin: true,
  });
  return saved.ok ? { ok: true, direct: true } : saved;
}

const SUSPENDED_KEY = "boardprep.suspendedNotice";
const SUSPENDED_CHECK_KEY = "boardprep.suspendedCheck";

/** Keeps the reason so the sign-in screen can show it after the person is sent back there. */
function rememberSuspension(info: SuspensionInfo) {
  try {
    sessionStorage.setItem(SUSPENDED_KEY, JSON.stringify(info));
  } catch {
    /* the sign-in screen will simply not have the reason */
  }
}

export type AppealResult = { forgiven: boolean; note: string; officialEmail?: string };

/** A suspended student's appeal, judged by AI at once: restores the account, or explains why not. */
export async function appealSuspension(email: string, regNo: string, appealText: string): Promise<AppealResult> {
  const res = await fetch("/api/suspension/appeal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, regNo, appealText }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : "Could not send your appeal. Please try again.");
  return json as AppealResult;
}

/** The suspension notice waiting for the sign-in screen, shown once. */
export function takeSuspendedNotice(): SuspensionInfo | null {
  try {
    const raw = sessionStorage.getItem(SUSPENDED_KEY);
    sessionStorage.removeItem(SUSPENDED_KEY);
    return raw ? (JSON.parse(raw) as SuspensionInfo) : null;
  } catch {
    return null;
  }
}

/** Asks the server whether an account is suspended (null = could not ask, which must never block a sign-in). */
async function fetchSuspension(who: { token: string } | { email: string; regNo: string }): Promise<SuspensionInfo | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url =
      "token" in who
        ? "/api/suspension"
        : `/api/suspension?email=${encodeURIComponent(who.email)}&regNo=${encodeURIComponent(who.regNo)}`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: "token" in who ? { Authorization: `Bearer ${who.token}` } : undefined,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as Partial<SuspensionInfo>;
    return { suspended: json.suspended === true, reason: json.reason ?? null, by: json.by ?? null, at: json.at ?? null };
  } catch {
    return null;
  }
}

async function requestLive(email: string, regNo: string, getProof: GetProof): Promise<SignInResult> {
  const now = Date.now();
  const before = readPending();
  const same = before?.email === email ? before : null;
  if (same) {
    const wait = Math.ceil((same.sentAt + RESEND_COOLDOWN_MS - now) / 1000);
    if (wait > 0) {
      return {
        ok: false,
        field: "email",
        error: `Wait ${wait} seconds before asking for a new code.`,
      };
    }
    if (same.sends >= MAX_SENDS) {
      return {
        ok: false,
        field: "email",
        error: "Too many codes requested. Try again later.",
      };
    }
  }
  const refused = await passGate("request", email, getProof);
  if (refused) return { ok: false, field: "email", error: refused };
  // A suspended account is told why, instead of getting a code it could not use.
  const suspension = await fetchSuspension({ email, regNo });
  if (suspension?.suspended) {
    return { ok: false, error: "This account is suspended.", suspended: suspension };
  }
  const sb = supabase();
  const listed = await sb.rpc("can_sign_in", { p_email: email, p_reg_no: regNo });
  if (listed.error) {
    const notSetUp =
      listed.error.code === "PGRST202" ||
      /could not find the function/i.test(listed.error.message ?? "");
    return {
      ok: false,
      error: notSetUp
        ? "BoardPrep's database is not set up yet. Please tell the person who manages it."
        : "We could not check your details. Check your connection and try again.",
    };
  }
  if (!listed.data) {
    return {
      ok: false,
      field: "regNo",
      error:
        "We could not match that email and registration number / Employee ID. Check both, or ask your school.",
    };
  }
  const { auth } = signInClient();
  const send = (shouldCreateUser: boolean) =>
    auth.signInWithOtp({ email, options: { shouldCreateUser, data: { reg_no: regNo } } });
  let sent = await send(false);
  if (sent.error && sent.error.status !== 429) sent = await send(true);
  if (sent.error) {
    return {
      ok: false,
      error:
        sent.error.status === 429
          ? "Too many codes requested. Wait a few minutes and try again."
          : "We could not send the code. Try again in a moment.",
    };
  }
  writePending({ email, regNo, sentAt: now, sends: (same?.sends ?? 0) + 1 });
  return { ok: true };
}

/** Called when the server reports the account was just suspended (for example by the third mock-test warning). */
export function signOutSuspended(info: SuspensionInfo) {
  rememberSuspension(info);
  signOut();
}

export function getChallenge() {
  const p = readPending();
  if (!p) return null;
  return {
    email: p.email,
    regNo: p.regNo,
    codeLength: CODE_LENGTH,
    resendInSeconds: Math.max(
      0,
      Math.ceil((p.sentAt + RESEND_COOLDOWN_MS - Date.now()) / 1000)
    ),
  };
}

function nameFromEmail(email: string) {
  const local = email
    .split("@")[0]
    .replace(/[^a-zA-Z]+/g, " ")
    .trim();
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "Student";
}

export async function verifyOtp(code: string, getProof: GetProof): Promise<Result> {
  if (!authIsLive()) {
    return {
      ok: false,
      error:
        "BoardPrep is not connected to its database. Please tell the person who manages it.",
    };
  }
  return verifyLive(code, getProof);
}

async function verifyLive(code: string, getProof: GetProof): Promise<Result> {
  const pending = readPending();
  if (!pending) return { ok: false, error: "Start again and request a new code." };
  const refused = await passGate("verify", pending.email, getProof);
  if (refused) return { ok: false, error: refused };
  const { data, error } = await signInClient().auth.verifyOtp({
    email: pending.email,
    token: code.trim(),
    type: "email",
  });
  if (error || !data.user || !data.session) {
    return {
      ok: false,
      error: "That code is not right, or it has expired. Check it, or request a new one.",
      wrongCode: true,
    };
  }
  adoptSession(data.session);
  const session = await loadSession(data.user.id, pending.email);
  if (!session) {
    // A suspended account cannot read its own profile, so say why instead of "not set up".
    const suspension = await fetchSuspension({ token: data.session.access_token });
    await keepSession(data.session); // so that signing out can also end it at Supabase
    await endAuthSession();
    if (suspension?.suspended) {
      return { ok: false, error: "This account is suspended.", suspended: suspension };
    }
    return {
      ok: false,
      error: "Your account is not set up yet. Please ask your school.",
    };
  }
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing to clear */
  }
  await Promise.all([keepSession(data.session), rememberDevice(data.session.access_token)]);
  const saved = saveSession(session);
  if (saved.ok) await recordLoginAudit(data.session.access_token);
  return saved;
}

/*
 * "Keep me signed in" for 3 days: the server sets a signed HttpOnly cookie (bp_login). While it is valid this device
 * opens straight into the app; after 3 days the person signs in again. See config/loginCookie.ts.
 */
async function rememberDevice(accessToken: string | undefined) {
  if (!accessToken) return;
  try {
    await fetch("/api/auth/remember", { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
  } catch {
    /* offline: the next sign-in check will simply ask for the code again after 3 days */
  }
}

async function recordLoginAudit(accessToken: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch("/api/auth/login-audit", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      console.error("Could not record successful sign-in:", body.error ?? response.statusText);
    }
  } catch (error) {
    console.error("Could not record successful sign-in:", error);
  } finally {
    clearTimeout(timer);
  }
}

/** true = still inside the 3 days, false = expired or missing, null = could not ask (offline). */
async function rememberStillValid(userId: string): Promise<boolean | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`/api/auth/remember?uid=${encodeURIComponent(userId)}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { valid?: boolean };
    return json.valid === true;
  } catch {
    return null;
  }
}

async function loadSession(
  userId: string,
  email: string
): Promise<AppSession | null> {
  const sb = supabase();
  const { data: initialData, error } = await sb
    .from("profiles")
    .select("full_name, role, class_level, reg_no, section, subject")
    .eq("id", userId)
    .maybeSingle();
  let data = initialData;

  if (error) {
    const fallback = await sb
      .from("profiles")
      .select("full_name, role, class_level, reg_no")
      .eq("id", userId)
      .maybeSingle();
    data = fallback.data
      ? { ...fallback.data, section: "A", subject: null }
      : null;
  }

  if (!data && email) {
    const byEmail = await sb
      .from("profiles")
      .select("full_name, role, class_level, reg_no, section, subject")
      .ilike("email", escapeLike(email.trim()))
      .maybeSingle();
    if (byEmail.data) {
      data = byEmail.data;
    }
  }

  if (!data) return null;

  try {
    if (data.class_level === 10 || data.class_level === 12) {
      localStorage.setItem(CLASS_KEY, String(data.class_level));
    }
  } catch {
    /* the picker falls back to Class 10 */
  }

  const isTeacher = data.role === "teacher";
  const isAdmin = data.role === "admin";
  const role: AppRole = isAdmin ? "admin" : isTeacher ? "teacher" : "student";

  return {
    userId,
    role,
    displayName: data.full_name || nameFromEmail(email),
    email,
    regNo: data.reg_no ?? undefined,
    section: !isTeacher ? data.section?.trim() || "A" : undefined,
    subject: isTeacher ? data.subject?.trim() || "Mathematics" : undefined,
    admin: isAdmin || undefined,
  };
}

export function getSession(): AppSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const session = raw ? (JSON.parse(raw) as AppSession) : null;
    setCacheScope(session?.userId ?? null);
    return session;
  } catch {
    return null;
  }
}

export async function refreshSession(): Promise<AppSession | null> {
  const keyed = getSession();
  if (keyed?.userId === ADMIN_KEY_USER) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch("/api/admin/login", {
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = (await res.json()) as { admin?: boolean };
      if (json.admin) return keyed.section ? keyed : { ...keyed, section: "A" };
    } catch {
      return keyed.section ? keyed : { ...keyed, section: "A" };
    }
    clearLocal();
    return null;
  }
  if (!authIsLive()) {
    const s = getSession();
    if (s && s.role === "student" && !s.section) {
      return { ...s, section: "A" };
    }
    return s;
  }
  const local = getSession();
  if (local && local.userId === "admin") {
    // A demo admin session is only real if the server minted the admin cookie. This
    // keeps a build deployed without the demo flag from showing an admin UI forever.
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch("/api/admin/login", {
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = (await res.json()) as { admin?: boolean };
      if (json.admin) return local.section ? local : { ...local, section: "A" };
    } catch {
      return local.section ? local : { ...local, section: "A" };
    }
    clearLocal();
    return null;
  }
  const cached = getSession();
  // A browser still holding the old no-code login is signed out.
  if (cached && /@boardprep\.local$/i.test(cached.userId)) {
    clearLocal();
    return null;
  }
  // A slow or unreachable server must not sign anyone out.
  const auth = await withTimeout(getAuthSession({ ask: true }).then((value) => ({ value })), 8000);
  if (!auth || auth.value === undefined) {
    return cached;
  }
  if (!auth.value) {
    // Local test accounts have no Supabase sign-in.
    if (cached && !UUID.test(cached.userId)) return cached;
    if (!cached) return null;
    forgetHome();
    // The sign-in is over. Ask for a code again, but leave unsent test answers in place for when this person is back.
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* nothing to clear */
    }
    setCacheScope(null);
    return null;
  }
  const { user, accessToken: token } = auth.value;
  // Signed in for more than 3 days (or no sign-in cookie on this device): ask for the code again.
  if ((await rememberStillValid(user.id)) === false) {
    signOut();
    return null;
  }
  // Suspended while signed in? Sign out now and show the reason on the sign-in screen. Asked at most once a minute.
  let lastCheck = 0;
  try {
    lastCheck = Number(sessionStorage.getItem(SUSPENDED_CHECK_KEY) ?? 0);
  } catch {
    /* ask again */
  }
  if (Date.now() - lastCheck > 60_000) {
    const info = await fetchSuspension({ token });
    try {
      sessionStorage.setItem(SUSPENDED_CHECK_KEY, String(Date.now()));
    } catch {
      /* ask again next time */
    }
    if (info?.suspended) {
      rememberSuspension(info);
      signOut();
      return null;
    }
  }
  if (
    cached &&
    cached.userId === user.id &&
    (cached.section !== undefined || cached.subject !== undefined)
  ) {
    return cached;
  }
  const session = await withTimeout(loadSession(user.id, user.email), 3000);
  if (!session) return cached;
  saveSession(session);
  return session;
}

const LOCAL_STORAGE_WIPE_PREFIXES = [
  "boardprep.attempts.",
  "boardprep.progress.",
  "boardprep.tutor.",
  "boardprep.qotd.",
  "boardprep.custom_mocks.",
  "boardprep.custom_revision_sheets.",
  "boardprep.announcements.",
];

function clearLocal() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    sessionStorage.removeItem(SUSPENDED_CHECK_KEY);
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (
        k &&
        (k.startsWith("boardprep.annPopup.") ||
          k.startsWith("boardprep.panel-route.") ||
          k === "boardprep.panel-login-transition" ||
          k === "showPostLoginLoader" ||
          k === STREAK_FIRE_KEY)
      ) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    /* nothing to clear */
  }
  setCacheScope(null);
  forgetHome();
  clearClientCache();
  try {
    localStorage.removeItem(CLASS_KEY);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (
        k &&
        k !== "boardprep.theme" &&
        k !== "boardprep.lite" &&
        LOCAL_STORAGE_WIPE_PREFIXES.some((prefix) => k.startsWith(prefix))
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    /* nothing to clear */
  }
}

export function signOut() {
  const current = getSession();
  if (
    current?.userId === ADMIN_KEY_USER ||
    current?.userId === "admin" ||
    current?.admin ||
    current?.role === "admin"
  ) {
    void fetch("/api/admin/login", { method: "DELETE" }).catch(() => undefined);
  }
  clearLocal();
  void fetch("/api/auth/remember", { method: "DELETE" }).catch(() => undefined);

  // Service-worker caches are separate from the in-memory/localStorage cache.
  if (typeof window !== "undefined" && "caches" in window) {
    void caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("boardprep-")).map((k) => caches.delete(k))
        )
      )
      .catch(() => undefined);
  }

  if (authIsLive()) void endAuthSession();
}
