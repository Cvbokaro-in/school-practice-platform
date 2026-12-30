"use client";

import { useEffect, useRef, useState } from "react";
import GsapNumber from "@/components/GsapNumber";
import type { LeaderEntry } from "@/functions/leaderboard";
import Icon from "@/components/Icon";
import { apiCall } from "@/lib/apiAuth";
import { getCached } from "@/lib/clientCache";
import type { LeaderboardData } from "@/functions/leaderboard";
import gsap from "gsap";
import AnimatedFireStreak from "@/components/AnimatedFireStreak";
import { hasPostLoginFlag } from "@/components/PanelLoadingScreen";
import { STUDENT_HOME } from "@/lib/routes";
import { STREAK_FIRE_KEY } from "@/lib/auth";

const FIRE_SEEN_KEY = "boardprep.streakFireSeen";

/*
 * Two dark "cutouts" in the top bar for students:
 *  - the streak card: a flame, "7 days", "streak". The flame turns orange once today's 15 minutes are done.
 *  - two rank steppers, one for your section and one for your class: [up] [your rank] [down]. Up opens a list with how many
 *    people are above you there and the nearest of them, down the same for below. You are in both lists.
 *
 * For teachers and admins it is used with trackOnly: it shows nothing and only reports their time for the admin's activity view.
 *
 * The streak grows by one for every day the student spends at least 15 minutes on the platform. This component also does the
 * counting: while the page is visible and the student is actually using it (touched or typed within the last minute), it adds up
 * the seconds and reports them to the server a little at a time. The flame turns orange once today's 15 minutes are done.
 */
const IDLE_MS = 60_000;
const REPORT_EVERY = 15; // seconds
const FIRST_REPORT = 3; // a newly opened screen is reported early, so the admin's panel shows it straight away
// A test, paper or sheet is read and thought about without touching anything, so it gets longer before counting as idle.
const READING_IDLE_MS = 15 * 60_000;
const SCREENS: Record<string, string> = {
  dashboard: "Dashboard", "ai-chat": "AI Tutor", pyqs: "PYQ list", "mock-tests": "Mock test list", tests: "Mock test",
  revision: "Revision", books: "Books", doubts: "Doubts", results: "Results", leaderboard: "Leaderboard",
  profile: "Profile", announcements: "Announcements", mock: "Mock tests", qotd: "Question of the Day", reports: "Reports",
  students: "Students", users: "Users & Roles", curriculum: "Curriculum", storage: "Storage", logging: "Logging Panel",
  "login-log": "Login Log", "activity-log": "Activity Log",
};
/** What the student has open, for the admin's activity view. A test, paper or sheet names itself with data-activity. */
const openItem = () => document.querySelector("[data-activity]")?.getAttribute("data-activity") ?? null;
const STAFF_AREAS: Record<string, string> = { professor: "Teacher", CVBKadmin: "Admin" };
const screenName = () => {
  const item = openItem();
  if (item) return item;
  const [, area, page = "dashboard"] = window.location.pathname.split("/");
  const name = SCREENS[page] ?? "Other";
  return STAFF_AREAS[area] ? `${STAFF_AREAS[area]} · ${name}` : name;
};

type Scope = "section" | "class";

export default function TopStats({ trackOnly = false }: { trackOnly?: boolean }) {
  const newScreen = useRef(true); // nothing reported for this screen yet
  const [data, setData] = useState<LeaderboardData | null>(null);
  const [today, setToday] = useState(0); // seconds spent today, including those not yet reported
  const todayRef = useRef(0);
  const unsent = useRef(0);
  const screenRef = useRef(""); // where the unsent seconds were spent
  const lastInput = useRef(Date.now());
  const countedAtLoad = useRef(false);
  const [pop, setPop] = useState<{ scope: Scope; dir: "up" | "down" | "top" } | null>(null);
  const stepRef = useRef<HTMLDivElement>(null);
  const streakRef = useRef<HTMLSpanElement>(null);
  const [fire, setFire] = useState(false);

  useEffect(() => {
    if (trackOnly) return;
    let alive = true;
    const apply = (d: LeaderboardData | null) => {
      if (!alive || !d) return;
      setData(d);
      todayRef.current = Math.max(todayRef.current, d.todaySeconds);
      countedAtLoad.current = d.todaySeconds >= d.goalSeconds;
      setToday(todayRef.current);
    };
    const cached = getCached<LeaderboardData>("api:/api/leaderboard");
    if (cached) apply(cached);
    apiCall<LeaderboardData>("/api/leaderboard", undefined, {
      ttlMs: 60 * 1000,
      onUpdate: apply,
    })
      .then(apply)
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [trackOnly]);

  useEffect(() => {
    const touch = () => {
      lastInput.current = Date.now();
    };
    const flush = async () => {
      const seconds = unsent.current;
      if (seconds <= 0) return;
      unsent.current = 0;
      newScreen.current = false;
      try {
        const r = await apiCall<{ todaySeconds: number }>("/api/activity/time", undefined, { method: "POST", body: { seconds, screen: screenRef.current } });
        if (r && typeof r.todaySeconds === "number" && r.todaySeconds > todayRef.current) {
          todayRef.current = r.todaySeconds;
          setToday(r.todaySeconds);
        }
      } catch {
        // One failed report (an expired login mid-refresh, a busy moment) must not stop the rest: the next one goes out as usual.
      }
    };
    const tick = window.setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - lastInput.current > (openItem() ? READING_IDLE_MS : IDLE_MS)) return;
      const screen = screenName();
      if (screen !== screenRef.current) {
        void flush(); // send the old screen's seconds before moving on
        screenRef.current = screen;
        newScreen.current = true;
      }
      unsent.current += 1;
      todayRef.current += 1;
      if (todayRef.current % 5 === 0) setToday(todayRef.current);
      if (unsent.current >= (newScreen.current ? FIRST_REPORT : REPORT_EVERY)) void flush();
    }, 1000);
    const hide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const events = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.clearInterval(tick);
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", hide);
      void flush();
    };
  }, []);

  // The streak fire plays once per sign-in and once per browser session: on the dashboard, after the post-login loader has gone. A reload or a data
  // refresh does not play it again because the flag is removed as soon as it starts.
  const loaded = data !== null;
  useEffect(() => {
    if (trackOnly || !loaded) return;
    const id = window.setInterval(() => {
      try {
        // also once per browser session, so reopening the site while still signed in plays it too
        if (!sessionStorage.getItem(STREAK_FIRE_KEY) && sessionStorage.getItem(FIRE_SEEN_KEY)) return window.clearInterval(id);
        if (window.location.pathname !== STUDENT_HOME || hasPostLoginFlag()) return;
        sessionStorage.removeItem(STREAK_FIRE_KEY);
        sessionStorage.setItem(FIRE_SEEN_KEY, "1");
      } catch {
        return window.clearInterval(id);
      }
      window.clearInterval(id);
      setFire(true);
    }, 250);
    return () => window.clearInterval(id);
  }, [trackOnly, loaded]);

  // close the people list on a tap outside or Escape
  useEffect(() => {
    if (!pop) return;
    const out = (e: PointerEvent) => {
      if (!stepRef.current?.contains(e.target as Node)) setPop(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPop(null);
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [pop]);

  const goal = data?.goalSeconds ?? 900;
  const done = today >= goal;
  const base = data?.me?.streak ?? 0;
  // The server's streak already includes today if the goal was reached before this page opened; otherwise add today as soon as it is reached.
  const streak = base + (!countedAtLoad.current && done ? 1 : 0);
  const mins = Math.min(Math.floor(today / 60), Math.floor(goal / 60));
  const tip = done ? `${streak} day streak. Today counted.` : `${streak} day streak. ${mins} of ${Math.floor(goal / 60)} minutes today`;
  const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

  const stepper = (scope: Scope) => {
    const inSection = scope === "section";
    const board = (inSection ? data?.sectionBoard : data?.classBoard) ?? [];
    const size = (inSection ? data?.sectionSize : data?.classSize) ?? 0;
    const where = inSection ? `section ${data?.classLevel}-${data?.section}` : `Class ${data?.classLevel}`;
    const found = board.findIndex((e) => e.isMe);
    // Someone with no activity yet is not on the board: show them just after the last ranked student.
    const me: LeaderEntry | null = data
      ? found >= 0
        ? board[found]
        : { rank: size + 1, id: "me", name: "You", points: 0, avg: 0, streak, attempts: 0, activeDays: 0, section: data.section, isMe: true }
      : null;
    const meIdx = found >= 0 ? found : board.length;
    const above = board.slice(Math.max(0, meIdx - 5), meIdx);
    const below = found >= 0 ? board.slice(meIdx + 1, meIdx + 6) : [];
    const rank = me?.rank ?? 0;
    const open = pop?.scope === scope ? pop.dir : null;
    const list = open === "up" ? above : below;
    const count = open === "up" ? meIdx : found >= 0 ? Math.max(0, size - meIdx - 1) : 0;
    const youRow = me && (
      <li className="me">
        <span>#{me.rank}</span>
        <b>You</b>
        <em>{me.points}</em>
      </li>
    );
    const arrow = (dir: "up" | "down") => (
      <button
        type="button"
        className={`tb-arrow ${dir}${open === dir ? " on" : ""}`}
        aria-label={`Show the people ranked ${dir === "up" ? "above" : "below"} you in your ${scope}`}
        aria-expanded={open === dir}
        disabled={!data}
        onClick={() => setPop(open === dir ? null : { scope, dir })}
      >
        <Icon name="chevron" size={18} />
      </button>
    );

    return (
      <div className="tb-step">
        {arrow("up")}
        <span className="tb-rank" title={rank ? `Your rank in ${where}` : ""}>
          {rank ? <GsapNumber to={rank} duration={1.2} /> : "–"}
          {data && <small>{inSection ? `Sec ${data.section}` : `Class ${data.classLevel}`}</small>}
        </span>
        {arrow("down")}

        {open && data && (
          <div className="tb-pop" role="dialog" aria-label={open === "top" ? "Top 50" : open === "up" ? "People above you" : "People below you"}>
            <p className="tb-pop-h">
              <b>{open === "top" ? "Top 50" : people(count)}</b> {open === "top" ? "" : open === "up" ? "above you " : "below you "}in {where}
            </p>
            <ol className={open === "top" ? "tb-pop-top" : undefined}>
              {open === "down" && youRow}
              {(open === "top" ? board.slice(0, 50) : list).map((e) => (
                <li key={e.id} className={e.isMe ? "me" : undefined}>
                  <span>#{e.rank}</span>
                  <b>{e.isMe ? "You" : e.name}</b>
                  <em>{e.points}</em>
                </li>
              ))}
              {open === "up" && youRow}
            </ol>
            {open !== "top" && count === 0 && <p className="tb-pop-none">{open === "up" ? "You are at the top." : "Nobody is below you yet."}</p>}
            {open !== "top" && count > list.length && <p className="tb-pop-none">and {people(count - list.length)} more</p>}
            <button type="button" className="tb-pop-all" onClick={() => setPop({ scope, dir: open === "top" ? "down" : "top" })}>
              {open === "top" ? "Back to people near you" : "View top 50"}
            </button>
          </div>
        )}
      </div>
    );
  };

  if (trackOnly) return null;

  return (
    <div className="top-stats" aria-label="Your streak and rank">
      <span ref={streakRef} className={`tb-streak${done ? " done" : ""}`} title={tip} aria-label={tip} role="img">
        <Icon name="flame" size={17} />
        <span className="tb-streak-txt">
          <span className="tb-streak-num">
            <b><GsapNumber to={streak} duration={1.2} /></b>
            <em>{streak === 1 ? "day" : "days"}</em>
          </span>
          <small>streak</small>
        </span>
      </span>

      {fire && (
        <AnimatedFireStreak
          previousCount={Math.max(0, streak - 1)}
          newCount={streak}
          targetRef={streakRef}
          onImpact={() => gsap.fromTo(streakRef.current, { y: 0, scale: 1 }, { y: -3, scale: 1.12, duration: 0.14, yoyo: true, repeat: 1, ease: "power2.out" })}
          onComplete={() => setFire(false)}
        />
      )}

      <div className="tb-steps" ref={stepRef}>
        {stepper("section")}
        {stepper("class")}
      </div>
    </div>
  );
}
