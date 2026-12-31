"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AppRole } from "@/lib/types";

/*
 * The guide a person sees the first time they sign in: a welcome, a choice of where to start, a short tour with Back / Next /
 * Skip buttons, then a button that takes them to the place they chose. "Guide" in the navigation bar opens it again.
 * "Seen" is remembered per person in this browser (localStorage). shortcut: a new device shows it once more; store it in the profile if that matters.
 */
type Place = { id: string; label: string; href: string; title: string; text: string };

const STUDENT: Place[] = [
  { id: "practice", label: "Practise questions", href: "/student/dashboard", title: "Practise by chapter", text: "Pick your class and subject on the dashboard, open a chapter and answer questions. You earn XP for every right answer, and weak topics are shown so you know what to revise." },
  { id: "mock", label: "Take a mock test", href: "/student/mock-tests", title: "Mock tests", text: "Timed tests set by your teachers. Your answers are saved as you go, so if the screen closes you can carry on. Hand in at the end to see your marks." },
  { id: "pyq", label: "Previous-year papers", href: "/student/pyqs", title: "Previous-year papers", text: "Real board papers by year and subject. Open the PDF, or try the practice version and get it marked." },
  { id: "revision", label: "Revise a chapter", href: "/student/revision", title: "Revision sheets", text: "Short sheets for each chapter, handy the night before a test." },
  { id: "ai", label: "Ask the AI tutor", href: "/student/ai-chat", title: "AI tutor and doubts", text: "Stuck? Ask the AI tutor, or post a doubt for your teacher to answer. The round button at the bottom of every page opens the tutor quickly." },
];

const TEACHER: Place[] = [
  { id: "mock", label: "Make a mock test", href: "/professor/mock", title: "Mock tests", text: "Build a test, set the time and release it to a class. Results appear as students hand in." },
  { id: "students", label: "See my students", href: "/professor/students", title: "Students and reports", text: "Follow each student's practice, marks and study time, and spot who needs help." },
  { id: "doubts", label: "Answer doubts", href: "/professor/doubts", title: "Doubts", text: "Students post questions here. Reply, and they are told when you do." },
  { id: "notice", label: "Post an announcement", href: "/professor/announcements", title: "Announcements", text: "Share a notice or a question of the day with your classes." },
];

const EXTRA: Record<"student" | "teacher", { title: string; text: string }[]> = {
  student: [
    { title: "Your progress", text: "The bar at the top shows your XP and streak. The leaderboard shows how your class is doing, and My results keeps every test you have taken." },
    { title: "Your menu bar", text: "The bar at the bottom of the page has your profile, results, Lite mode (lighter on slow phones) and Log out. Tap Guide there to open this guide again." },
  ],
  teacher: [{ title: "Your menu bar", text: "The bar at the bottom of the page has your dashboard, Lite mode and Log out. Tap Guide there to open this guide again." }],
};

const key = (userId: string) => `bp-guide-seen:${userId}`;
export const OPEN_GUIDE_EVENT = "bp-open-guide";

export default function FirstLoginGuide({ userId, name, role }: { userId: string; name: string; role: AppRole }) {
  const router = useRouter();
  const kind = role === "teacher" ? "teacher" : "student";
  const places = kind === "teacher" ? TEACHER : STUDENT;
  const extra = EXTRA[kind];
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0); // 0 welcome and choice, 1..n the tour, n+1 the end
  const [choice, setChoice] = useState<string | null>(null);
  const firstButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      if (!localStorage.getItem(key(userId))) setOpen(true);
    } catch {
      /* storage blocked: no first-time memory, so do not nag */
    }
    const reopen = () => {
      setStep(0);
      setChoice(null);
      setOpen(true);
    };
    window.addEventListener(OPEN_GUIDE_EVENT, reopen);
    return () => window.removeEventListener(OPEN_GUIDE_EVENT, reopen);
  }, [userId]);

  const close = useCallback(
    (to?: string) => {
      try {
        localStorage.setItem(key(userId), String(Date.now()));
      } catch {
        /* ignore */
      }
      setOpen(false);
      if (to) router.push(to);
    },
    [router, userId]
  );

  useEffect(() => {
    if (!open) return;
    firstButton.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, close]);

  if (!open) return null;

  const tour = [...places, ...extra]; // one card each
  const last = tour.length + 1;
  const chosen = places.find((p) => p.id === choice);
  const card = step >= 1 && step <= tour.length ? tour[step - 1] : null;

  return (
    <div className="modal-wrap guide-wrap" role="presentation">
      <div className="card modal guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
        <div className="guide-dots" aria-label={`Step ${step + 1} of ${last + 1}`}>
          {Array.from({ length: last + 1 }, (_, i) => (
            <span key={i} className={i === step ? "is-on" : i < step ? "is-done" : undefined} />
          ))}
        </div>

        {step === 0 && (
          <>
            <h2 id="guide-title" className="guide-title">Welcome to BoardPrep, {name.split(" ")[0] || "friend"}!</h2>
            <p className="guide-text">This takes about a minute. Where would you like to start?</p>
            <div className="guide-options" role="radiogroup" aria-label="Where to start">
              {places.map((p, i) => (
                <button
                  key={p.id}
                  ref={i === 0 ? firstButton : undefined}
                  type="button"
                  role="radio"
                  aria-checked={choice === p.id}
                  className={`guide-option${choice === p.id ? " is-chosen" : ""}`}
                  onClick={() => setChoice(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </>
        )}

        {card && (
          <>
            <h2 id="guide-title" className="guide-title">{card.title}</h2>
            <p className="guide-text">{card.text}</p>
          </>
        )}

        {step === last && (
          <>
            <h2 id="guide-title" className="guide-title">You are ready!</h2>
            <p className="guide-text">
              {chosen ? `Let's open "${chosen.title}", the place you chose.` : "Open the dashboard whenever you like."} You can read this guide again from Guide in the bar at the bottom.
            </p>
          </>
        )}

        <div className="guide-actions">
          <button type="button" className="btn btn-ghost" onClick={() => close()}>
            {step === last ? "Close" : "Skip guide"}
          </button>
          <span className="guide-spacer" />
          {step > 0 && (
            <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          {step < last ? (
            <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>
              {step === 0 ? (choice ? "Start the tour" : "Show me around") : "Next"}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => close(chosen?.href ?? places[0].href)}>
              {chosen ? "Take me there" : "Go to the dashboard"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
