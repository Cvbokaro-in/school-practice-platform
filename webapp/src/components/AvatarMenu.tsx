"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isLite, saveLite } from "@/lib/lite";
import type { AppRole } from "@/lib/types";
import { OPEN_GUIDE_EVENT } from "@/components/FirstLoginGuide";

export const items: Record<AppRole, { href: string; label: string }[]> = {
  student: [
    { href: "/student/profile", label: "Profile" },
    { href: "/student/results", label: "My results" },
  ],
  teacher: [
    { href: "/professor/dashboard", label: "Teacher dashboard" },
  ],
  admin: [
    { href: "/CVBKadmin/users", label: "Users & roles" },
    { href: "/CVBKadmin/curriculum", label: "Curriculum" },
    { href: "/CVBKadmin/storage", label: "Storage hub" },
  ],
};

/* Admins can look at the app as each role. These used to be big buttons in the header; they live here now. */
export const views = [
  { href: "/CVBKadmin", label: "Admin panel", match: "/CVBKadmin" },
  { href: "/professor", label: "Teacher view", match: "/professor" },
  { href: "/student/dashboard", label: "Student view", match: "/student" },
];

/* Opens on hover, and on click or keyboard for touch screens. Closes on Escape or a click outside. */
export default function AvatarMenu({
  name,
  role,
  admin,
  onLogout,
}: {
  name: string;
  role: AppRole;
  admin?: boolean;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? "";
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const isAdmin = role === "admin" || Boolean(admin);
  const menuLinks = isAdmin ? items.admin : items[role] ?? items.student;

  return (
    <div
      ref={ref}
      className="avatar-wrap"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="avatar"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${name}`}
        onClick={() => setOpen(true)}
      >
        {(name || "U").charAt(0).toUpperCase()}
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head">
            <strong style={{ color: "var(--ink)" }}>{name}</strong>
            <span className="muted" style={{ textTransform: "capitalize" }}>
              {admin ? "admin" : role}
            </span>
          </div>
          {isAdmin && (
            <div className="menu-group" role="group" aria-label="Switch view">
              <span className="menu-group-label">Switch view</span>
              {views.map((v) => {
                const here = pathname.startsWith(v.match);
                return (
                  <Link
                    key={v.href}
                    href={v.href}
                    role="menuitem"
                    aria-current={here ? "page" : undefined}
                    className={here ? "is-here" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    {v.label}
                  </Link>
                );
              })}
            </div>
          )}
          {isAdmin && <span className="menu-group-label">Admin</span>}
          {menuLinks.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              {i.label}
            </Link>
          ))}
          <div className="menu-sep" aria-hidden="true" />
          {!isAdmin && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event(OPEN_GUIDE_EVENT));
              }}
            >
              Show the guide
            </button>
          )}
          <button type="button" role="menuitemcheckbox" aria-checked={isLite()} className="menu-lite" onClick={() => saveLite(!isLite())}>
            Lite mode <span className={isLite() ? "is-on" : undefined}>{isLite() ? "On" : "Off"}</span>
          </button>
          <button type="button" role="menuitem" onClick={onLogout}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}