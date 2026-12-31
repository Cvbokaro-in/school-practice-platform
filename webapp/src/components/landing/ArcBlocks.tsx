"use client";

import { useEffect, useRef } from "react";
import { shouldSkipMotion } from "@/lib/lite";

/*
 * Arclight-style pixel light for the landing hero and auth pages: a soft round cluster of grid tiles that glides after a
 * moving mouse and fades away when it rests or leaves, each tile shimmering at its own strength. Reads its RGB tint from the CSS custom property
 * `--arc-block-rgb` so dark and light themes stay token-driven. Lite mode and prefers-reduced-motion stay static.
 */
const CELL = 30; // matches the .arc-grid lines
const RADIUS = 200;
const MAX_DPR = 1.5;
const FRAME_MS = 33; // 30 fps is plenty
const REST_MS = 350; // the pointer has stopped: fade out

const hash = (c: number, r: number) => {
  const s = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export default function ArcBlocks() {
  const fieldRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const field = fieldRef.current;
    const canvas = canvasRef.current;
    if (!field || !canvas || shouldSkipMotion()) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let raf = 0;
    let last = 0;
    let mouse = { x: 0, y: 0 };
    let movedAt = -Infinity;
    let level = 0; // 0 hidden, 1 fully shown
    let cx = 0;
    let cy = 0;

    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < FRAME_MS) return;
      last = t;

      const moving = t - movedAt < REST_MS;
      level += ((moving ? 1 : 0) - level) * 0.18;
      const w = field.clientWidth;
      const h = field.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const light = document.documentElement.dataset.theme === "light";
      const rgb = getComputedStyle(field).getPropertyValue("--arc-block-rgb").trim() || (light ? "241, 96, 31" : "255, 125, 66");
      const peak = light ? 0.36 : 0.3;

      // nothing left to show: stop drawing until the mouse moves again
      if (!moving && level < 0.03) {
        level = 0;
        cancelAnimationFrame(raf);
        raf = 0;
        return;
      }

      const rect = field.getBoundingClientRect();
      const x = mouse.x - rect.left;
      const y = mouse.y - rect.top;
      // ease toward the target so it glides instead of jumping
      cx = level > 0.2 ? cx + (x - cx) * 0.22 : x; // appear under the pointer, then glide
      cy = level > 0.2 ? cy + (y - cy) * 0.22 : y;

      for (let r = Math.max(0, Math.floor((cy - RADIUS) / CELL)); r <= (cy + RADIUS) / CELL; r++) {
        for (let c = Math.max(0, Math.floor((cx - RADIUS) / CELL)); c <= (cx + RADIUS) / CELL; c++) {
          const fall = 1 - Math.hypot(c * CELL + CELL / 2 - cx, r * CELL + CELL / 2 - cy) / RADIUS;
          if (fall <= 0) continue;
          const seed = hash(c, r);
          const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t / 320 + seed * 43));
          const alpha = level * peak * Math.min(1, fall * 1.6) * twinkle;
          ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
          ctx.fillRect(c * CELL + 1, r * CELL + 1, CELL - 2, CELL - 2);
        }
      }
    };

    // the field sits behind the content and takes no events, so listen on the whole hero
    const host = field.closest<HTMLElement>(".arc-hero, .auth-page") ?? field;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mouse = { x: e.clientX, y: e.clientY };
      movedAt = performance.now();
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const onLeave = () => {
      movedAt = -Infinity;
    };
    host.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerleave", onLeave, { passive: true });

    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={fieldRef} className="arc-field" aria-hidden="true">
      <canvas ref={canvasRef} className="arc-blocks" />
    </div>
  );
}
