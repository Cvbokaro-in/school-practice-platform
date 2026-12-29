"use client";

import { useState } from "react";
import type { SuspensionInfo } from "@/config/suspension";
import { appealSuspension, type AppealResult } from "@/lib/auth";

const MAX_APPEAL = 300;

/* The message a suspended student sees at sign-in: that the account is suspended, why, and who did it — with a way to appeal. */
export default function SuspendedNotice({
  info,
  email,
  regNo,
  onForgiven,
}: {
  info: SuspensionInfo;
  email: string;
  regNo: string;
  onForgiven: () => void;
}) {
  const when = info.at ? new Date(info.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AppealResult | null>(null);

  async function sendAppeal(e: React.FormEvent) {
    e.preventDefault();
    if (busy || text.trim().length < 5) return;
    setBusy(true);
    setError("");
    try {
      const r = await appealSuspension(email, regNo, text);
      setResult(r);
      if (r.forgiven) onForgiven();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your appeal. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="suspended-notice" role="alert" aria-live="assertive">
      <h2>Your account is suspended</h2>
      {info.reason ? (
        <>
          <p className="suspended-why">Reason:</p>
          <blockquote>{info.reason}</blockquote>
        </>
      ) : (
        <p>Your school has paused this account.</p>
      )}
      {(info.by || when) && (
        <p className="suspended-by">
          {info.by ? <>Suspended by {info.by}</> : null}
          {info.by && when ? " on " : null}
          {!info.by && when ? <>Suspended on </> : null}
          {when}
        </p>
      )}
      <p className="suspended-help">You cannot sign in until it is restored. Please speak to your class teacher or the school office.</p>

      {result ? (
        <p className="suspended-appeal-result" role="status">
          {result.note}{" "}
          {result.forgiven
            ? "Your account is active again — send the code once more."
            : result.officialEmail
              ? `If you still think this is wrong, email ${result.officialEmail} with your name and reg. no.`
              : null}
        </p>
      ) : (
        <form className="suspended-appeal" onSubmit={sendAppeal}>
          <label>
            <span>Think this is a mistake? Write an appeal — an AI reads it along with the reason above and decides at once.</span>
            <textarea
              rows={3}
              maxLength={MAX_APPEAL}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Explain what happened, in your own words"
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-ghost" disabled={busy || text.trim().length < 5}>
            {busy ? "An AI is reading your appeal..." : "Send appeal"}
          </button>
        </form>
      )}
    </section>
  );
}
