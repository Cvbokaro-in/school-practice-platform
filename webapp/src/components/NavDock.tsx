"use client";

import { useEffect, useRef, type RefObject } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { items, views } from "@/components/AvatarMenu";
import { OPEN_GUIDE_EVENT } from "@/components/FirstLoginGuide";
import { isLite, saveLite, shouldSkipMotion } from "@/lib/lite";
import type { AppRole } from "@/lib/types";
import "@/styles/nav-dock.css";

const PEAK = 0.3; // extra scale of the item under the cursor
const RADIUS = 130; // px around the cursor that feels the pull

/* The items swell towards the mouse on a spring and push each other apart. Mouse only; off in lite mode and reduced motion. */
function useMagnet(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const dock = ref.current;
    if (!dock || shouldSkipMotion() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const pulled = Array.from(dock.querySelectorAll<HTMLElement>("[data-magnet]"));
    const end = dock.querySelector<HTMLElement>(".navdock-end");
    const scale = pulled.map(() => 1);
    const speed = pulled.map(() => 0);
    let x: number | null = null;
    let frame = 0;

    const step = () => {
      frame = 0;
      let moving = false;
      // offsetLeft ignores transforms, so these are always the resting positions
      const centres = pulled.map((el) => el.offsetLeft + el.offsetWidth / 2);
      const extra = pulled.map((el, i) => {
        const distance = x === null ? RADIUS : Math.min(Math.abs(x - centres[i]), RADIUS);
        const target = 1 + PEAK * Math.pow(0.5 * (1 + Math.cos((Math.PI * distance) / RADIUS)), 1.1);
        speed[i] = (speed[i] + (target - scale[i]) * 0.2) * 0.74;
        scale[i] += speed[i];
        if (Math.abs(target - scale[i]) > 0.0006 || Math.abs(speed[i]) > 0.0006) moving = true;
        else {
          scale[i] = target;
          speed[i] = 0;
        }
        return el.offsetWidth * (scale[i] - 1);
      });
      const total = extra.reduce((a, b) => a + b, 0);
      const span = Math.max(1, centres[centres.length - 1] - centres[0]);
      const anchor = x === null ? 0.5 : Math.max(0, Math.min(1, (x - centres[0]) / span));
      let before = 0;
      pulled.forEach((el, i) => {
        const shift = (before + extra[i] / 2 - total * anchor) * 0.45;
        before += extra[i];
        el.style.transform = x === null && !moving ? "" : `translateX(${shift}px) scale(${scale[i]})`;
      });
      if (end) end.style.transform = x === null && !moving ? "" : `translateX(${total * (1 - anchor) * 0.22}px)`;
      if (moving) kick();
    };
    const kick = () => {
      if (!frame) frame = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => {
      const box = dock.getBoundingClientRect();
      x = e.clientX - box.left + dock.scrollLeft;
      dock.style.setProperty("--mx", `${e.clientX - box.left}px`);
      dock.style.setProperty("--my", `${e.clientY - box.top}px`);
      kick();
    };
    const leave = () => {
      x = null;
      dock.style.removeProperty("--mx");
      dock.style.removeProperty("--my");
      kick();
    };
    dock.addEventListener("pointermove", move);
    dock.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      dock.removeEventListener("pointermove", move);
      dock.removeEventListener("pointerleave", leave);
    };
  }, [ref]);
}

/* The dock at the bottom of every signed-in page. */
export default function NavDock({ role, admin, onLogout }: { role: AppRole; admin?: boolean; onLogout: () => void }) {
  const pathname = usePathname() ?? "";
  const ref = useRef<HTMLElement>(null);
  useMagnet(ref);

  const isAdmin = role === "admin" || Boolean(admin);
  const links = isAdmin ? items.admin : items[role];
  const lite = isLite();
  const onPage = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const link = (href: string, label: string, here: boolean) => (
    <Link
      key={href}
      href={href}
      data-magnet
      className={here ? "navdock-item is-active" : "navdock-item"}
      aria-current={here ? "page" : undefined}
    >
      {label}
    </Link>
  );

  return (
    <div className="navdock-row">
      <nav className="navdock" ref={ref} aria-label="Account">
        {isAdmin && (
          <>
            <span className="navdock-group" role="group" aria-label="Switch view">
              {views.map((v) => link(v.href, v.label, pathname.startsWith(v.match) && !links.some((i) => onPage(i.href))))}
            </span>
            <span className="navdock-divider" aria-hidden="true" />
          </>
        )}
        {links.map((i) =>
          link(
            i.href,
            i.label,
            onPage(i.href) || (i.href === "/professor/dashboard" && pathname === "/professor")
          )
        )}
        {!isAdmin && (
          <button
            type="button"
            data-magnet
            className="navdock-item"
            aria-label="Show the guide"
            onClick={() => window.dispatchEvent(new Event(OPEN_GUIDE_EVENT))}
          >
            Guide
          </button>
        )}
        <span className="navdock-end">
          <span className="navdock-divider" aria-hidden="true" />
          <button
            type="button"
            role="switch"
            aria-checked={lite}
            aria-label="Lite mode"
            className="navdock-item navdock-chip"
            onClick={() => saveLite(!lite)}
          >
            Lite <b>{lite ? "On" : "Off"}</b>
          </button>
          <button type="button" className="navdock-item navdock-out" onClick={onLogout}>
            Log out
          </button>
        </span>
      </nav>
    </div>
  );
}
