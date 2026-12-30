"use client";

import { homeForRole } from "@/lib/routes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getChallenge, getSession, requestOtp, STREAK_FIRE_KEY, verifyOtp, withAuthTimeout } from "@/lib/auth";
import type { SuspensionInfo } from "@/config/suspension";
import AuthShell from "@/components/AuthShell";
import SuspendedNotice from "@/components/SuspendedNotice";
import { useHumanCheck } from "@/components/useHumanCheck";
import { OtpDomino } from "@/components/otp-domino";

// The sign-in gate allows 5 code tries per email every 10 minutes (api/auth/otp), so the field counts the same.
const TRIES = 5;

const watchTheme = (changed: () => void) => {
  const watcher = new MutationObserver(changed);
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => watcher.disconnect();
};
const pageTheme = () => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

export default function VerifyOtpPage() {
  const router = useRouter();
  const getProof = useHumanCheck();
  const theme = useSyncExternalStore(watchTheme, pageTheme, () => "dark" as const);
  const [info, setInfo] = useState<ReturnType<typeof getChallenge>>(null);
  const [error, setError] = useState("");
  const [suspended, setSuspended] = useState<SuspensionInfo | null>(null);
  const wrongTries = useRef(0);

  useEffect(() => {
    const current = getChallenge();
    if (!current) {
      router.replace("/login");
      return;
    }
    setInfo(current);
  }, [router]);

  // A wrong code knocks the row over; anything else (suspended, too many tries, offline) is said below the field and
  // thrown, which keeps the code and offers "Try again".
  async function verify(code: string) {
    setError("");
    const result = await withAuthTimeout(verifyOtp(code, getProof));
    if (result.ok) return { ok: true, attemptsLeft: TRIES };
    if (result.wrongCode) {
      wrongTries.current++;
      return { ok: false, attemptsLeft: Math.max(0, TRIES - wrongTries.current) };
    }
    if (result.suspended) setSuspended(result.suspended);
    setError(result.error);
    throw new Error(result.error);
  }

  async function resend() {
    if (!info) return;
    setError("");
    const result = await withAuthTimeout(requestOtp(info.email, info.regNo, getProof));
    if (!result.ok) {
      setError(result.error);
      throw new Error(result.error);
    }
    wrongTries.current = 0; // the field gives the tries back with a new code
  }

  function enter() {
    try {
      sessionStorage.setItem("showPostLoginLoader", "true");
          sessionStorage.setItem(STREAK_FIRE_KEY, "1");
    } catch {}
    router.replace(homeForRole(getSession()?.role));
  }

  if (!info) {
    return (
      <div className="center-page" aria-busy="true">
        <div className="skeleton" style={{ width: 320, height: 220 }} />
      </div>
    );
  }

  return (
    <AuthShell title="Enter your code" bare mustShow={!!suspended}>
      {suspended && (
        <SuspendedNotice info={suspended} email={info.email} regNo={info.regNo} onForgiven={() => setSuspended(null)} />
      )}
      {/* resendAfter keeps its default of 30 s, the same wait the sign-in code has (RESEND_COOLDOWN_MS in lib/auth) */}
      <OtpDomino
        theme={theme}
        accent="#ff7d42"
        destination={info.email}
        attempts={TRIES}
        autoFocus
        verify={verify}
        resend={resend}
        onFeedback={(kind) => navigator.vibrate?.(kind === "success" ? [12, 60, 18] : [30, 50, 30])}
        onVerified={enter}
        onContinue={enter}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="auth-foot">
        <Link href="/login">Use a different email</Link>
      </p>
    </AuthShell>
  );
}
