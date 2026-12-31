"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, refreshSession, signOut } from "@/lib/auth";
import { onSignedOut } from "@/lib/authSession";
import type { AppRole, AppSession } from "@/lib/types";
import Icon from "@/components/Icon";
import ResumeBar from "@/components/ResumeBar";
import AvatarMenu from "@/components/AvatarMenu";
import NavDock from "@/components/NavDock";
import ThemeButton from "@/components/ThemeButton";
import TopStats from "@/components/TopStats";
import AnnouncementPopup from "@/components/AnnouncementPopup";
import FirstLoginGuide from "@/components/FirstLoginGuide";
import Logo from "@/components/Logo";
import SkeletonList from "@/components/SkeletonList";
import PanelLoadingScreen, { hasPostLoginFlag } from "@/components/PanelLoadingScreen";
import { useRealtimeProvider } from "@/components/RealtimeSync";

const AskAiDock = dynamic(() => import("@/components/AskAiDock"), { ssr: false });

const SessionContext = createContext<AppSession | null>(null);

let cachedVerifiedSession: { session: AppSession; expiresAt: number } | null = null;
let inFlightSessionRefresh: Promise<AppSession | null> | null = null;
const SESSION_MEMO_TTL_MS = 45 * 1000;

export function useSession(): AppSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside AppShell");
  return session;
}

function canAccessRoute(
  user: AppSession,
  layoutRole: AppRole,
  pathname: string
): boolean {
  // Admins can open every area (they preview teacher and student screens)
  if (user.role === "admin" || user.admin) return true;
  // Teachers: teacher screens only
  if (user.role === "teacher") {
    return (
      layoutRole === "teacher" &&
      !pathname.startsWith("/CVBKadmin") &&
      !pathname.startsWith("/student")
    );
  }
  // Students: student screens only
  if (
    layoutRole === "teacher" ||
    layoutRole === "admin" ||
    pathname.startsWith("/professor") ||
    pathname.startsWith("/CVBKadmin")
  ) {
    return false;
  }
  return true;
}

/*
 * Wraps signed-in pages.
 * Starts with null session on SSR & initial client render to guarantee 100% hydration matching,
 * renders a themed full-viewport hydration backdrop immediately so dark mode never flashes white,
 * then mounts from sessionStorage in useEffect and memoizes session verification.
 */
export default function AppShell({
  role,
  children,
}: {
  role: AppRole;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const isTeacherRoute = pathname.startsWith("/professor");
  const isAdminRoute = pathname.startsWith("/CVBKadmin");
  const isTeacherView = isTeacherRoute;

  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<AppSession | null>(null);
  const [preloaderBlocking, setPreloaderBlocking] = useState<boolean>(() =>
    typeof window !== "undefined" ? hasPostLoginFlag() : false
  );
  useRealtimeProvider(Boolean(session));

  useEffect(
    () =>
      onSignedOut(() => {
        cachedVerifiedSession = null;
      }),
    []
  );

  useEffect(() => {
    let cancelled = false;
    setMounted(true);
    const cached = getSession();
    if (cached && canAccessRoute(cached, role, pathname)) {
      setSession(cached);
    }

    const now = Date.now();
    if (
      cachedVerifiedSession &&
      now < cachedVerifiedSession.expiresAt &&
      cached &&
      cachedVerifiedSession.session.userId === cached.userId
    ) {
      if (!canAccessRoute(cachedVerifiedSession.session, role, pathname)) {
        router.replace(
          cachedVerifiedSession.session.role === "teacher"
            ? "/professor/dashboard"
            : "/student/dashboard"
        );
      } else {
        setSession(cachedVerifiedSession.session);
      }
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      if (!inFlightSessionRefresh) {
        inFlightSessionRefresh = refreshSession().finally(() => {
          inFlightSessionRefresh = null;
        });
      }
      const current = await inFlightSessionRefresh;
      if (cancelled) return;
      const active = current ?? getSession();
      if (!active) {
        cachedVerifiedSession = null;
        router.replace("/login");
      } else {
        cachedVerifiedSession = {
          session: active,
          expiresAt: Date.now() + SESSION_MEMO_TTL_MS,
        };
        if (!canAccessRoute(active, role, pathname)) {
          router.replace(
            active.role === "teacher" ? "/professor/dashboard" : "/student/dashboard"
          );
        } else {
          setSession(active);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [role, pathname, router]);

  const isSessionReady = mounted && Boolean(session);

  const logout = () => {
    cachedVerifiedSession = null;
    signOut();
    router.replace("/login");
  };

  const isAdminUser = session ? session.role === "admin" || Boolean(session.admin) : false;
  const isTeacherUser = session ? session.role === "teacher" : false;
  const homeHref = isAdminUser
    ? "/CVBKadmin"
    : isTeacherUser
    ? "/professor/dashboard"
    : "/student/dashboard";

  const isDashboardHome =
    pathname === "/student/dashboard" ||
    pathname === "/professor" ||
    pathname === "/professor/dashboard" ||
    pathname === "/CVBKadmin";

  return (
    <>
      <PanelLoadingScreen
        panel={role}
        pathname={pathname}
        ready={isSessionReady}
        onBlockingChange={setPreloaderBlocking}
      />
      {!isSessionReady || !session || preloaderBlocking ? (
        <div className="panel-hydration-shell" aria-busy="true">
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "5rem 1rem" }}>
            <SkeletonList rows={4} />
          </div>
        </div>
      ) : (
        <SessionContext.Provider value={session}>
          <div className="app">
            <header className="topbar">
              <Link
                href={homeHref}
                className="logo-link"
                aria-label="BoardPrep, back to Home"
              >
                <Logo />
              </Link>
              <div className="top-right">
                {/* Admins only, and only in the admin and teacher areas: the student pages stay exactly as students see them */}
                {isAdminUser && (isAdminRoute || isTeacherView) && (
                  <span
                    className={`view-badge ${isAdminRoute ? "is-admin" : "is-teacher"}`}
                    title={isAdminRoute ? "You can switch views from your account menu" : "You can switch views from the bar below"}
                  >
                    <span className="view-badge-dot" aria-hidden="true" />
                    <span className="view-badge-kicker">Viewing as</span>
                    <span className="view-badge-role">{isAdminRoute ? "Admin" : "Teacher"}</span>
                  </span>
                )}
                <span className="hi">Hi, {session.displayName}</span>
                {session.role === "student" ? !isTeacherRoute && !isAdminRoute && <TopStats /> : <TopStats trackOnly />}
                <ThemeButton />
                {isAdminRoute && (
                  <AvatarMenu
                    name={session.displayName}
                    role={session.role}
                    admin={session.admin}
                    onLogout={logout}
                  />
                )}
              </div>
            </header>

            {!isAdminRoute && <NavDock role={session.role} admin={session.admin} onLogout={logout} />}

            <div className="app-body">
              <main className="main">
                {!isDashboardHome && !isTeacherRoute && !isAdminRoute && (
                  <Link
                    href={isTeacherUser ? "/professor/dashboard" : "/student/dashboard"}
                    className="back"
                  >
                    <span
                      style={{ display: "inline-flex", transform: "rotate(180deg)" }}
                    >
                      <Icon name="chevron" size={16} />
                    </span>
                    Back to {isTeacherUser ? "Teacher Hub" : "Study"}
                  </Link>
                )}
                {children}
              </main>
              <AskAiDock />
            </div>

            {(session.role === "student" || session.role === "teacher") && !session.admin && (
              <AnnouncementPopup userId={session.userId} role={session.role} />
            )}

            {(session.role === "student" || session.role === "teacher") && !session.admin && (
              <FirstLoginGuide userId={session.userId} name={session.displayName} role={session.role} />
            )}

            {session.role === "student" && !isTeacherRoute && !isAdminRoute && (
              <ResumeBar userId={session.userId} />
            )}
          </div>
        </SessionContext.Provider>
      )}
    </>
  );
}
