"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, refreshSession, signOut } from "@/lib/auth";
import type { AppRole, AppSession } from "@/lib/types";
import Icon from "@/components/Icon";
import ResumeBar from "@/components/ResumeBar";
import AskAiDock from "@/components/AskAiDock";
import AvatarMenu from "@/components/AvatarMenu";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/Logo";
import LatticeLoader from "@/components/reactbits/LatticeLoader/LatticeLoader";

const SessionContext = createContext<AppSession | null>(null);

export function useSession(): AppSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside AppShell");
  return session;
}

function canAccessRoute(user: AppSession, layoutRole: AppRole, pathname: string): boolean {
  // Admins keep full access. Students and teachers stay in their own areas.
  if (user.admin || user.role === "admin") return true;
  if (user.role === "teacher") {
    return layoutRole === "teacher" || pathname.startsWith("/teacher");
  }
  if (
    layoutRole === "teacher" ||
    layoutRole === "admin" ||
    pathname.startsWith("/teacher") ||
    pathname.startsWith("/admin")
  ) {
    return false;
  }
  return true;
}

function homeFor(user: AppSession): string {
  if (user.role === "teacher") return "/teacher/dashboard";
  if (user.admin) return "/admin";
  return "/student/dashboard";
}

/*
 * Wraps signed-in pages. The redirects here are for a smooth experience only.
 * Real protection comes from Supabase RLS. See docs/security.md.
 */
export default function AppShell({ role, children }: { role: AppRole; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const isTeacherRoute = pathname.startsWith("/teacher");
  const isAdminRoute = pathname.startsWith("/admin");
  const loginHref = role === "teacher" ? "/teacher/login" : role === "student" ? "/student/login" : "/login";

  // Start empty so the server and the first client render agree. The effect below reads the cached session.
  const [session, setSession] = useState<AppSession | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = getSession();
    if (cached && canAccessRoute(cached, role, pathname)) {
      setSession(cached);
    }

    (async () => {
      const current = await refreshSession();
      if (cancelled) return;
      const active = current ?? getSession();
      if (!active) {
        router.replace(loginHref);
      } else if (!canAccessRoute(active, role, pathname)) {
        router.replace(homeFor(active));
      } else {
        setSession(active);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [role, pathname, router, loginHref]);

  if (!session) {
    return (
      <div className="center-page" aria-busy="true">
        <LatticeLoader label="Loading" pattern="spiral" color="var(--yellow)" />
      </div>
    );
  }

  const logout = () => {
    const back = session.role === "teacher" ? "/teacher/login" : session.admin ? "/login" : "/student/login";
    signOut();
    router.replace(back);
  };

  const isTeacherUser = session.role === "teacher";
  const homeHref = homeFor(session);
  const isDashboardHome =
    pathname === `/${role}/dashboard` ||
    pathname === "/student/dashboard" ||
    pathname === "/teacher" ||
    pathname === "/teacher/dashboard";

  return (
    <SessionContext.Provider value={session}>
      <div className="app" data-role={isTeacherRoute ? "teacher" : session.role}>
        <header className="topbar">
          <Link href={homeHref} className="logo-link" aria-label="BoardPrep, back to Home">
            <Logo />
          </Link>
          <div className="top-right">
            {session.admin && !isAdminRoute && (
              <Link href="/admin" className="btn btn-ghost small" style={{ fontSize: "0.82rem", padding: "0.25rem 0.6rem", textDecoration: "none" }}>
                Admin Doubts
              </Link>
            )}
            <span className="hi">Hi, {session.displayName}</span>
            <ThemeToggle />
            <AvatarMenu
              name={session.displayName}
              role={session.role}
              admin={session.admin}
              onLogout={logout}
            />
          </div>
        </header>

        <div className="app-body">
          <main className="main">
            {!isDashboardHome && !isTeacherRoute && (
              <Link href={isTeacherUser ? "/teacher/dashboard" : "/student/dashboard"} className="back">
                <span style={{ display: "inline-flex", transform: "rotate(180deg)" }}>
                  <Icon name="chevron" size={16} />
                </span>
                Back to {isTeacherUser ? "Teacher Hub" : "Study"}
              </Link>
            )}
            {children}
          </main>
          {session.role === "student" && !session.admin && <AskAiDock />}
        </div>

        {session.role === "student" && !isTeacherRoute && <ResumeBar userId={session.userId} />}
      </div>
    </SessionContext.Provider>
  );
}
