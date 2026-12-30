"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { apiCall, getAccessToken } from "@/lib/apiAuth";
import { swrFetch } from "@/lib/clientCache";
import { getSession } from "@/lib/auth";
import { loadAllAnnouncements, loadStudentAnnouncements } from "@/lib/announcements";
import { loadAllDoubts, loadDoubts } from "@/lib/doubts";
import { fetchMocks, fetchResults } from "@/lib/mocks";
import { fetchPapers } from "@/lib/papers";
import { loadStudentSection } from "@/lib/profile";
import { fetchRevisionSheets } from "@/lib/revisionClient";
import { loadStudentQotd, loadTeacherQotd } from "@/lib/qotd";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

type PanelLoadingScreenProps = {
  panel: "student" | "teacher" | "admin";
  pathname: string;
  ready?: boolean;
  onBlockingChange?: (blocking: boolean) => void;
};

export const POST_LOGIN_LOADER_KEY = "showPostLoginLoader";

const MINIMUM_DISPLAY_MS = 1050;
const MAXIMUM_DISPLAY_MS = 9000;
const EXIT_FADE_MS = 260;

const PANEL_PREFETCH_ROUTES: Record<PanelLoadingScreenProps["panel"], string[]> = {
  student: [
    "/student/dashboard",
    "/student/pyqs",
    "/student/mock-tests",
    "/student/revision",
    "/student/results",
    "/student/announcements",
    "/student/doubts",
    "/student/ai-chat",
    "/student/leaderboard",
    "/student/profile",
  ],
  teacher: [
    "/professor",
    "/professor/dashboard",
    "/professor/mock",
    "/professor/revision",
    "/professor/pyqs",
    "/professor/doubts",
    "/professor/announcements",
    "/professor/reports",
    "/professor/qotd",
    "/professor/students",
    "/professor/ai-chat",
  ],
  admin: [
    "/CVBKadmin",
    "/CVBKadmin/users",
    "/CVBKadmin/announcements",
    "/CVBKadmin/doubts",
    "/CVBKadmin/curriculum",
    "/CVBKadmin/storage",
  ],
};

function readStoredClassLevel(): 10 | 12 {
  try {
    return localStorage.getItem("boardprep.class") === "12" ? 12 : 10;
  } catch {
    return 10;
  }
}

export function hasPostLoginFlag(): boolean {
  try {
    return sessionStorage.getItem(POST_LOGIN_LOADER_KEY) === "true";
  } catch {
    return false;
  }
}

function clearPostLoginFlag() {
  try {
    sessionStorage.removeItem(POST_LOGIN_LOADER_KEY);
  } catch {
    // Ignore storage access errors in privacy modes.
  }
}

function preloadPanelAssets(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const srcs = ["/logo-owl-anim.webp", "/logo-owl.webp", "/fire-sprite-6f.png"];
  return Promise.allSettled([
    document.fonts?.ready ?? Promise.resolve(),
    ...srcs.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = src;
        })
    ),
  ]).then(() => undefined);
}

/** Loads an admin screen's data into the same cache slot that screen reads, so it opens already filled in. */
async function preloadAdmin(key: string, path: string, pick: (json: any) => unknown = (json) => json) {
  return swrFetch(
    key,
    async () => {
      const token = await getAccessToken();
      const res = await fetch(path, {
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Preload failed.");
      return pick(await res.json());
    },
    { ttlMs: 180 * 1000, staleTtlMs: 30 * 60 * 1000 }
  );
}

/** The class filter the admin chose last time (AdminShell keeps it under this key). */
function readAdminClassFilter(): string {
  try {
    const saved = JSON.parse(localStorage.getItem("boardprep.admin.class") ?? '"all"');
    return saved === "10" || saved === "12" ? saved : "all";
  } catch {
    return "all";
  }
}

function buildPreloadTasks(panel: PanelLoadingScreenProps["panel"]): Array<() => Promise<unknown>> {
  const session = getSession();
  const warmHealth = () =>
    fetch("/api/health", { credentials: "same-origin", cache: "no-store" }).catch(() => undefined);

  const baseTask = () => Promise.allSettled([preloadPanelAssets(), warmHealth()]);
  if (!session) return [baseTask];

  if (panel === "student") {
    const classLevel = readStoredClassLevel();
    return [
      baseTask,
      () => Promise.allSettled([fetchMocks({ classLevel }), fetchResults()]),
      () => Promise.allSettled([loadStudentAnnouncements(classLevel), loadStudentQotd(classLevel)]),
      () => Promise.allSettled([fetchPapers(), fetchRevisionSheets()]),
      () =>
        Promise.allSettled([
          loadStudentSection(session.userId),
          loadDoubts(session.userId),
          apiCall("/api/leaderboard", undefined, { ttlMs: 120 * 1000 }),
        ]),
    ];
  }

  if (panel === "teacher") {
    return [
      baseTask,
      () => Promise.allSettled([apiCall("/api/teacher/overview", undefined, { ttlMs: 120 * 1000 })]),
      () => Promise.allSettled([fetchMocks({ type: "mock" }), loadTeacherQotd(), fetchRevisionSheets({ onlyCustom: true })]),
      () => Promise.allSettled([loadAllDoubts(), loadAllAnnouncements()]),
    ];
  }

  const filter = readAdminClassFilter();
  const classParam = filter === "all" ? "" : `class_level=${filter}`;
  // The storage check compares every file and takes seconds. Start it, but do not keep the panel waiting for it.
  void preloadAdmin(`admin:storage:${filter}`, `/api/admin/storage?${classParam}`).catch(() => undefined);
  return [
    baseTask,
    () =>
      Promise.allSettled([
        preloadAdmin("admin:dashboard:metrics", "/api/admin/dashboard", (json) => ({
          totalUsers: json.totalUsers,
          aiQueriesToday: json.aiQueriesToday,
          dateUtc: json.dateUtc,
        })),
      ]),
    () =>
      Promise.allSettled([
        preloadAdmin(`admin:users::all:all:${filter}`, `/api/admin/users?${classParam}`),
        preloadAdmin("admin:curriculum", "/api/admin/curriculum", (json) => json.subjects ?? []),
      ]),
    () =>
      Promise.allSettled([
        preloadAdmin("admin:doubts", "/api/admin/doubts"),
        loadAllAnnouncements(),
      ]),
  ];
}

/**
 * Minimal, theme-aware post-login loading screen.
 * Silently preloads all panel data, routes, fonts, and assets into the client cache
 * before revealing the dashboard so zero skeletons flash after exit.
 */
export default function PanelLoadingScreen({
  panel,
  pathname,
  ready = true,
  onBlockingChange,
}: PanelLoadingScreenProps) {
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [active, setActive] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [displayProgress, setDisplayProgress] = useState(8);

  const readyRef = useRef(ready);
  readyRef.current = ready;
  const onBlockingChangeRef = useRef(onBlockingChange);
  onBlockingChangeRef.current = onBlockingChange;

  const targetProgressRef = useRef(14);
  const checkedRef = useRef(false);
  const startedAtRef = useRef(0);
  const preloadedRef = useRef(false);
  const finishedRef = useRef(false);
  const previousOverflow = useRef("");
  const scrollLocked = useRef(false);

  const lockScroll = () => {
    if (scrollLocked.current || typeof document === "undefined") return;
    previousOverflow.current = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    scrollLocked.current = true;
  };

  const unlockScroll = () => {
    if (!scrollLocked.current || typeof document === "undefined") return;
    document.body.style.overflow = previousOverflow.current;
    scrollLocked.current = false;
  };

  useIsomorphicLayoutEffect(() => {
    setMounted(true);
    if (!checkedRef.current) {
      checkedRef.current = true;
      if (hasPostLoginFlag()) {
        startedAtRef.current = performance.now();
        finishedRef.current = false;
        preloadedRef.current = false;
        targetProgressRef.current = 14;
        setExiting(false);
        setDisplayProgress(8);
        setActive(true);
        onBlockingChangeRef.current?.(true);
      } else {
        onBlockingChangeRef.current?.(false);
      }
    }
    return () => {
      unlockScroll();
      onBlockingChangeRef.current?.(false);
    };
  }, [panel]);

  useEffect(() => {
    if (!mounted || !active) return;

    lockScroll();

    let cancelled = false;
    let frame = 0;
    let completionTimer = 0;
    let hardTimer = 0;
    let revealFrame = 0;
    let exitTimer = 0;

    if (startedAtRef.current <= 0) {
      startedAtRef.current = performance.now();
    }
    const startedAt = startedAtRef.current;

    const triggerExit = (force = false) => {
      if (cancelled || finishedRef.current) return;
      if (!force && !readyRef.current) {
        targetProgressRef.current = Math.max(targetProgressRef.current, 94);
        return;
      }
      finishedRef.current = true;
      clearPostLoginFlag();
      targetProgressRef.current = 100;
      setDisplayProgress(100);

      onBlockingChangeRef.current?.(false);
      revealFrame = window.requestAnimationFrame(() => {
        if (cancelled) return;
        setExiting(true);
        exitTimer = window.setTimeout(() => {
          if (cancelled) return;
          setActive(false);
          setExiting(false);
          unlockScroll();
        }, EXIT_FADE_MS);
      });
    };

    const tick = () => {
      if (cancelled || finishedRef.current) return;
      setDisplayProgress((prev) => {
        const target = targetProgressRef.current;
        if (prev < target) {
          const delta = Math.max(0.65, (target - prev) * 0.14);
          return Math.min(target, prev + delta);
        }
        const ceiling = Math.min(94, target + 4);
        if (prev < ceiling) return Math.min(ceiling, prev + 0.08);
        return prev;
      });
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);

    const remainingHard = Math.max(0, MAXIMUM_DISPLAY_MS - (performance.now() - startedAt));
    hardTimer = window.setTimeout(() => triggerExit(true), remainingHard);

    if (ready && !preloadedRef.current) {
      preloadedRef.current = true;

      const routes = new Set<string>([...PANEL_PREFETCH_ROUTES[panel], pathname]);
      routes.forEach((href) => {
        try {
          router.prefetch(href);
        } catch {
          // Best-effort prefetch
        }
      });

      // The AI chat is the largest piece of code. Start it now, but do not keep the dashboard waiting for it.
      void import("@/components/TutorChat").catch(() => undefined);

      const tasks = buildPreloadTasks(panel);
      const total = tasks.length;
      let done = 0;
      targetProgressRef.current = 20;

      const wrapped = tasks.map((run) =>
        run()
          .catch(() => undefined)
          .finally(() => {
            if (cancelled) return;
            done += 1;
            const pct = Math.round(18 + (done / total) * 78);
            targetProgressRef.current = Math.max(targetProgressRef.current, Math.min(96, pct));
          })
      );

      void Promise.allSettled(wrapped).then(() => {
        if (cancelled) return;
        targetProgressRef.current = 100;
        const elapsed = performance.now() - startedAt;
        const remaining = Math.max(0, MINIMUM_DISPLAY_MS - elapsed);
        completionTimer = window.setTimeout(() => triggerExit(false), remaining);
      });
    } else if (ready && preloadedRef.current) {
      const elapsed = performance.now() - startedAt;
      const remaining = Math.max(0, MINIMUM_DISPLAY_MS - elapsed);
      completionTimer = window.setTimeout(() => triggerExit(false), remaining);
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(revealFrame);
      window.clearTimeout(hardTimer);
      window.clearTimeout(completionTimer);
      window.clearTimeout(exitTimer);
    };
  }, [active, mounted, panel, pathname, ready, router]);

  if (!mounted || !active) return null;

  const pctRounded = Math.round(Math.max(0, Math.min(100, displayProgress)));

  const screen = (
    <div
      className="panel-loading-screen bp-loader"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading BoardPrep"
      style={{
        opacity: exiting ? 0 : 1,
        transition: `opacity ${EXIT_FADE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100dvh",
        zIndex: 99999,
        display: "grid",
        placeItems: "center",
      }}
    >
      <div className="panel-loading-ambient" aria-hidden="true" />
      <div
        className={`panel-loading-card${exiting ? " is-exiting" : ""}`}
      >
        <div className="panel-loading-head">
          <div className="panel-loading-logo">
            <span className="panel-loading-halo" aria-hidden="true" />
            <Logo size="splash" words={false} />
          </div>
          <span className="panel-loading-wordmark">
            Board<em>Prep</em>
          </span>
        </div>

        <div className="panel-loading-progress-wrap">
          <div
            className="panel-loading-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pctRounded}
            aria-label="Loading"
          >
            <div
              className="panel-loading-bar"
              style={{
                transform: `scaleX(${Math.max(0.02, Math.min(1, displayProgress / 100))})`,
              }}
            />
          </div>
          <span className="panel-loading-simple-label">Loading…</span>
        </div>
      </div>
    </div>
  );

  return createPortal(screen, document.body);
}
