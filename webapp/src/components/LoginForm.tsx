"use client";

import { homeForRole } from "@/lib/routes";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, requestOtp, STREAK_FIRE_KEY, takeSuspendedNotice, withAuthTimeout } from "@/lib/auth";
import LoginPreloader from "@/components/LoginPreloader";
import type { SuspensionInfo } from "@/config/suspension";
import AuthShell from "@/components/AuthShell";
import SuspendedNotice from "@/components/SuspendedNotice";
import { useHumanCheck } from "@/components/useHumanCheck";
import ShinyButton from "@/components/ui/shiny-button";

export default function LoginForm() {
  const router = useRouter();
  const getProof = useHumanCheck();
  const [email, setEmail] = useState("");
  const [regNo, setRegNo] = useState("");
  const [error, setError] = useState<{ field?: "email" | "regNo"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [suspended, setSuspended] = useState<SuspensionInfo | null>(null);

  // Sent back here because the account was suspended while signed in? Show why.
  useEffect(() => {
    const notice = takeSuspendedNotice();
    if (notice) setSuspended(notice); // never overwrite with null: React runs this effect twice in development
  }, []);

  const handlePreloadSession = (s: ReturnType<typeof getSession>) => {
    if (!s) {
      setSuspended((now) => now ?? takeSuspendedNotice());
    }
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await withAuthTimeout(requestOtp(email, regNo, getProof));
      if (!result.ok && result.suspended) {
        setSuspended(result.suspended);
        return;
      }
      if (!result.ok) {
        setError({ field: result.field, text: result.error });
        return;
      }
      if (result.direct) {
        try {
          sessionStorage.setItem("showPostLoginLoader", "true");
          sessionStorage.setItem(STREAK_FIRE_KEY, "1");
        } catch {}
        router.replace(homeForRole(getSession()?.role));
        return;
      }
      router.push("/verify-otp");
    } catch (error) {
      console.error("Sign-in request failed:", error);
      setError({
        text: "Could not complete sign-in. Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  const emailError = error && error.field !== "regNo" ? error.text : "";
  const regNoError = error?.field === "regNo" ? error.text : "";

  return (
    <>
      <LoginPreloader onSessionChecked={handlePreloadSession} />
      <AuthShell title="Sign in" onSubmit={submit} mustShow={Boolean(suspended)}>
      {suspended && <SuspendedNotice info={suspended} email={email} regNo={regNo} onForgiven={() => setSuspended(null)} />}
      <p>We email you a 6-digit code. No password to remember.</p>

      <label className="field">
        <span className="sr-only">Email address</span>
        <input
          className="input auth-input"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="Email, like name@school.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
            setSuspended(null);
          }}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? "email-error" : undefined}
        />
        {emailError && (
          <p id="email-error" className="error" role="alert">
            {emailError}
          </p>
        )}
      </label>

      <label className="field">
        <span className="sr-only">School registration number / Employee ID</span>
        <input
          className="input auth-input"
          name="regNo"
          type="text"
          autoComplete="off"
          placeholder="Reg. no. / Emp. ID"
          value={regNo}
          onChange={(e) => {
            setRegNo(e.target.value);
            setError(null);
          }}
          aria-invalid={regNoError ? true : undefined}
          aria-describedby={regNoError ? "regno-error" : undefined}
        />
        {regNoError && (
          <p id="regno-error" className="error" role="alert">
            {regNoError}
          </p>
        )}
      </label>

      <ShinyButton
        type="submit"
        className="auth-shiny"
        label={busy ? "Checking" : "Send code"}
        disabled={busy}
        cornerRadius={14}
        fillColor="var(--auth-btn-bg, #0d0c0b)"
        labelColor="var(--auth-btn-ink, #ffffff)"
      />

      <div className="auth-foot">
        <p>
          <Link href="/terms">Terms of Service</Link> and <Link href="/privacy">Privacy Policy</Link>
        </p>
      </div>
      </AuthShell>
    </>
  );
}
