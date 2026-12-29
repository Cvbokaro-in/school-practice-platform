"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/components/session";
import Icon, { type IconName } from "@/components/Icon";
import LiteToggle from "@/components/LiteToggle";
import SplitText from "@/components/reactbits/SplitText/SplitText";
import TextType from "@/components/reactbits/TextType/TextType";
import { useDashboardIntro } from "@/components/useDashboardIntro";
import { useStored } from "@/components/teacher/teacher";

export type AdminClassFilter = "all" | "10" | "12";

type AdminClassContextValue = {
  classFilter: AdminClassFilter;
  setClassFilter: (val: AdminClassFilter) => void;
};

const AdminClassContext = createContext<AdminClassContextValue>({
  classFilter: "all",
  setClassFilter: () => undefined,
});

export function useAdminClass() {
  return useContext(AdminClassContext);
}

type NavItem = {
  href: string;
  label: string;
  shortLabel: string;
  intro: string;
  icon: IconName;
  /** This page's own content is limited by the "All classes / 10 / 12" choice. */
  byClass?: boolean;
};

const ADMIN_NAV_ITEMS: NavItem[] = [
  {
    href: "/CVBKadmin",
    label: "Admin Dashboard",
    shortLabel: "Dashboard",
    intro: "Accounts and AI tutor activity at a glance.",
    icon: "sparkle",
  },
  {
    href: "/CVBKadmin/doubts",
    label: "Doubts & AI Audit",
    shortLabel: "Doubts & AI",
    intro: "Follow up on student doubts and review AI tutor conversations.",
    icon: "doubt",
    byClass: true,
  },
  {
    href: "/CVBKadmin/users",
    label: "Users & Roles",
    shortLabel: "Users",
    intro: "Add people, change their role or class, and suspend or restore accounts.",
    icon: "users",
    byClass: true,
  },
  {
    href: "/CVBKadmin/logging",
    label: "Logging Panel",
    shortLabel: "Logging",
    intro: "When students came online, what they did, and anything the AI flagged.",
    icon: "results",
  },
  {
    href: "/CVBKadmin/login-log",
    label: "Login Log",
    shortLabel: "Login Log",
    intro: "Review successful sign-ins, account emails, IP addresses and timestamps.",
    icon: "results",
  },
  {
    href: "/CVBKadmin/practice-pyq",
    label: "Practice PYQ",
    shortLabel: "Practice PYQ",
    intro: "Upload a question PDF and an answer PDF for students to practise.",
    icon: "questions",
  },
  {
    href: "/CVBKadmin/curriculum",
    label: "Curriculum",
    shortLabel: "Curriculum",
    intro: "Edit the chapters of each subject and the keywords the AI tutor matches.",
    icon: "book",
  },
  {
    href: "/CVBKadmin/announcements",
    label: "Announcements",
    shortLabel: "Announcements",
    intro: "Post updates for Class 10, Class 12 or both.",
    icon: "megaphone",
    byClass: true,
  },
  {
    href: "/CVBKadmin/storage",
    label: "Storage & Content",
    shortLabel: "Storage",
    intro: "Check that every uploaded PDF and mock test is in place.",
    icon: "mock",
    byClass: true,
  },
];

function isRouteActive(pathname: string, item: NavItem): boolean {
  if (item.href === "/CVBKadmin") {
    return pathname === "/CVBKadmin" || pathname === "/CVBKadmin/";
  }
  return (
    pathname === item.href ||
    pathname.startsWith(`${item.href}/`)
  );
}

/*
 * Shared layout shell for every Admin Panel page (/CVBKadmin/*), modeled after TeacherShell.tsx
 * with a class filter on the pages that use it, and quick view switchers.
 */
export default function AdminShell({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const pathname = usePathname() ?? "/CVBKadmin";
  const [classFilter, setClassFilter] = useStored<AdminClassFilter>(
    "boardprep.admin.class",
    "all"
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useDashboardIntro(rootRef);

  // On a phone the tabs are one sliding row: bring the current one into view.
  useEffect(() => {
    const row = navRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.clientWidth) / 2;
  }, [pathname]);

  const isAllowed = session.role === "admin" || Boolean(session.admin);

  if (!isAllowed) {
    return (
      <div className="stack sd tch">
        <div className="card tch-block" style={{ textAlign: "center", padding: "2rem" }}>
          <h2 style={{ marginTop: 0 }}>Admin Access Required</h2>
          <p className="muted">
            Sign in with an admin account or the admin access key to open the CBSE Class 10 &amp; 12 Admin Panel.
          </p>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: "0.75rem",
              marginTop: "1.25rem",
              flexWrap: "wrap",
            }}
          >
            <Link href="/student/dashboard" className="btn btn-primary" style={{ textDecoration: "none" }}>
              Go to Student View
            </Link>
            <Link href="/login" className="btn btn-secondary" style={{ textDecoration: "none" }}>
              Sign In as Admin
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeNav =
    ADMIN_NAV_ITEMS.find((item) => isRouteActive(pathname, item)) ??
    ADMIN_NAV_ITEMS[0];

  const isHome = activeNav === ADMIN_NAV_ITEMS[0];

  return (
    <AdminClassContext.Provider value={{ classFilter, setClassFilter }}>
      <div className="stack sd tch adm-shell" ref={rootRef}>
        {/* Top Status Pill Banner + Quick Switch Links */}
        <div className="tch-banner-note adm-banner" role="status">
          <div className="adm-banner-left">
            <span className="tch-banner-dot" aria-hidden="true" />
            <span>
              <strong>Admin Control Center</strong> · Signed in as{" "}
              {session.displayName || "Admin"} ({session.role.toUpperCase()})
            </span>
          </div>

          <div className="adm-banner-links">
            <Link
              href="/professor"
              className="adm-quick-switch adm-quick-switch--teacher"
            >
              <span className="tch-nav-label">Teacher View</span>
              <span className="tch-nav-arrow" aria-hidden="true">→</span>
            </Link>
            <Link
              href="/student/dashboard"
              className="adm-quick-switch adm-quick-switch--student"
            >
              <span className="tch-nav-label">Student View</span>
              <span className="tch-nav-arrow" aria-hidden="true">→</span>
            </Link>
          </div>
        </div>

        {!isHome && (
          <div className="tch-back-wrap">
            <Link href="/CVBKadmin" className="tch-back adm-back-dashboard">
              <span style={{ display: "inline-flex", transform: "rotate(180deg)" }}>
                <Icon name="chevron" size={16} />
              </span>
              Back to Admin Dashboard
            </Link>
          </div>
        )}

        {/* Page title and what the page is for */}
        <header className="sd-head tch-head">
          <div className="tch-head-text">
            <SplitText
              key={activeNav.href}
              text={activeNav.label}
              tag="h1"
              className="sd-title tch-title"
              splitType="chars"
              effect="rise"
              trigger="load"
              textAlign="left"
            />
            <TextType
              as="p"
              className="muted sd-sub tch-subline"
              text={activeNav.intro}
              typingSpeed={18}
              initialDelay={300}
              showCursor={false}
              loop={false}
            />
          </div>
        </header>

        {/* Primary Module Navigation Bar with Active-Route Highlighting */}
        <nav
          ref={navRef}
          className="tch-chips adm-module-nav"
          aria-label="Admin Panel Modules"
        >
          {ADMIN_NAV_ITEMS.map((item) => {
            const active = isRouteActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="tch-chip"
                aria-current={active ? "page" : undefined}
              >
                <Icon name={item.icon} size={17} />
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>

        {activeNav.byClass && (
          <div className="tch-chips adm-class-filter" role="group" aria-label="Show one class or both">
            {(
              [
                { id: "all", label: "All classes" },
                { id: "10", label: "Class 10" },
                { id: "12", label: "Class 12" },
              ] as const
            ).map((c) => (
              <button
                key={c.id}
                type="button"
                className="tch-chip"
                aria-pressed={classFilter === c.id}
                onClick={() => setClassFilter(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        {/* Active Module Content */}
        <div className="tch-content">{children}</div>
        {isHome && (
          <section id="lite-mode" className="card" aria-label="Appearance">
            <LiteToggle />
          </section>
        )}
      </div>
    </AdminClassContext.Provider>
  );
}
