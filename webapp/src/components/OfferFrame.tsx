"use client";

import { useEffect, useState, type PointerEvent, type ReactNode } from "react";
import { isLite } from "@/lib/lite";
import StarBorder from "@/components/reactbits/StarBorder/StarBorder";

/* The glow colours as real values. The canvas in StarBorder cannot read var(--x), so we read them
   from the page and read them again whenever the theme switches. */
function useGlow() {
  const [glow, setGlow] = useState({ head: "#ea5a15", tail: "#e9bc8d", isLight: false });
  useEffect(() => {
    const read = () => {
      const cs = getComputedStyle(document.documentElement);
      const isLight = document.documentElement.dataset.theme === "light";
      setGlow({
        head: cs.getPropertyValue("--yellow").trim() || (isLight ? "#8a5440" : "#ea5a15"),
        tail: cs.getPropertyValue("--sand-tone").trim() || (isLight ? "#e6c7b3" : "#e9bc8d"),
        isLight,
      });
    };
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return glow;
}

/* React Bits "Spotlight Card" + "Tilted Card" style: a soft light follows the pointer and the tile leans a few degrees toward it.
   Only CSS variables change (--mx, --my, --rx, --ry), so nothing re-renders. */
function track(e: PointerEvent<HTMLDivElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
  el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
  el.style.setProperty("--rx", `${((0.5 - y) * 7).toFixed(2)}deg`);
  el.style.setProperty("--ry", `${((x - 0.5) * 9).toFixed(2)}deg`);
}
function untrack(e: PointerEvent<HTMLDivElement>) {
  e.currentTarget.style.setProperty("--rx", "0deg");
  e.currentTarget.style.setProperty("--ry", "0deg");
}

/* Compact Arclight-tuned StarBorder frame around interactive dashboard cards. */
export default function OfferFrame({ children }: { children: ReactNode }) {
  const glow = useGlow();
  const [fancy, setFancy] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setFancy(window.matchMedia("(hover: hover)").matches && !isLite() && !reduced);
  }, []);
  if (!fancy) return <div className="star-border offer-frame">{children}</div>;
  return (
    <StarBorder
      as="div"
      className="offer-frame"
      hover="reveal"
      clickPulse={false}
      radius={18}
      thickness={2}
      duration={3.4}
      trailLength={0.32}
      glow={glow.isLight ? 0.45 : 0.65}
      sparkle={false}
      color={glow.head}
      trailColor={glow.tail}
      backgroundColor="transparent"
      borderColor="transparent"
    >
      <div className="offer-tilt" onPointerMove={track} onPointerLeave={untrack}>{children}</div>
    </StarBorder>
  );
}
