"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, requestOtp, type LoginPortal } from "@/lib/auth";
import AuthShell from "@/components/AuthShell";

const copy: Record<LoginPortal, { eyebrow: string; title: string; intro: string }> = {
  student: {
    eyebrow: "Student portal",
    title: "Student sign in",
    intro: "We email you a 6-digit code. No password to remember.",
  },
  teacher: {
    eyebrow: "Teacher portal",
    title: "Teacher sign in",
    intro: "Use your school email. We send a 6-digit code, so there is no password to remember.",
  },
};

export default function PortalLogin({ portal }: { portal: LoginPortal }) {
  const router = useRouter();
  const text = copy[portal];
  const [email, setEmail] = useState("");
  const [regNo, setRegNo] = useState("");
  const [error, setError] = useState<{ field?: "email" | "regNo"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await requestOtp(email, regNo, portal);
    setBusy(false);
    if (!result.ok) {
      setError({ field: result.field, text: result.error });
      return;
    }
    if (result.direct) {
      const session = getSession();
      router.replace(session?.role === "teacher" ? "/teacher/dashboard" : "/student/dashboard");
      return;
    }
    router.push("/verify-otp");
  }

  const emailError = error && error.field !== "regNo" ? error.text : "";
  const regNoError = error?.field === "regNo" ? error.text : "";

  return (
    <AuthShell title={text.title} eyebrow={text.eyebrow} tone={portal} onSubmit={submit}>
      <p>{text.intro}</p>

      <label className="field">
        <span className="sr-only">Email address</span>
        <input
          className="input"
          type="text"
          inputMode="email"
          autoComplete="email"
          placeholder={portal === "teacher" ? "School email address" : "Email, like name@school.com"}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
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
        <span className="sr-only">School registration number</span>
        <input
          className="input"
          type="text"
          autoComplete="off"
          placeholder="School registration number"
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

      <button className="auth-btn" type="submit" disabled={busy}>
        {busy ? "Checking" : "Send code"}
      </button>

      <div className="auth-foot">
        <p>
          <Link href="/terms">Terms of Service</Link> and <Link href="/privacy">Privacy Policy</Link>
        </p>
      </div>
    </AuthShell>
  );
}
