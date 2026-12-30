"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import gsap from "gsap";

/*
 * The streak fire after a fresh sign-in: a 6-frame fire sprite (public/fire-sprite-6f.png, frames cross-faded) burns in the
 * middle of the screen with smoke and embers, the card under it counts the streak up, then the fire flies along an arc into
 * the streak card in the top bar (targetRef) and onImpact fires there.
 */
const SPRITE = "/fire-sprite-6f.png";
const FRAMES = 6;
const FW = 200;
const FH = 240;
const FPS = 13;

type Ember = { x: number; y: number; px: number; py: number; vx: number; vy: number; size: number; life: number; max: number; seed: number };
type Smoke = { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; seed: number };

export default function AnimatedFireStreak({
  previousCount: from,
  newCount: to,
  targetRef,
  onImpact,
  onComplete,
}: {
  previousCount: number;
  newCount: number;
  targetRef: RefObject<HTMLElement | null>;
  onImpact: () => void;
  onComplete: () => void;
}) {
  // the counts as they were at the start: a data refresh while it plays must not restart the animation
  const [[previousCount, newCount]] = useState([from, to]);
  const backdropRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  // the parent re-renders while this plays; keep the latest callbacks without restarting the animation
  const cb = useRef({ onImpact, onComplete });
  cb.current = { onImpact, onComplete };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !targetRef.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cb.current.onComplete();
      return;
    }

    const sprite = new Image();
    sprite.src = SPRITE;

    let dpr = 1;
    let vw = window.innerWidth;
    let vh = window.innerHeight;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      vw = window.innerWidth;
      vh = window.innerHeight;
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const getTarget = () => {
      const r = targetRef.current?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: vw - 60, y: 30 };
    };

    const embers: Ember[] = [];
    const smokes: Smoke[] = [];
    const sim = { t: 0, scaleX: 0.72, scaleY: 0.25, yOffset: 22, alpha: 0, count: previousCount };
    let prevX = vw * 0.5;
    let prevY = vh * 0.45;
    let emitActive = true;
    let rafId = 0;
    let doneTimer = 0;
    const t0 = performance.now();

    const render = (now: number) => {
      const tSec = (now - t0) * 0.001;
      const startX = vw * 0.5;
      const startY = vh * 0.45;
      const end = getTarget();
      const dx = end.x - startX;
      const dy = end.y - startY;
      const ctrlX = startX + dx * 0.78;
      const ctrlY = startY - Math.abs(dy) * 0.18;

      const ft = sim.t;
      const inv = 1 - ft;
      const curX = inv * inv * startX + 2 * inv * ft * ctrlX + ft * ft * end.x;
      const curY = inv * inv * startY + 2 * inv * ft * ctrlY + ft * ft * end.y + sim.yOffset;
      const vx = curX - prevX;
      const vy = curY - prevY;
      prevX = curX;
      prevY = curY;

      ctx.clearRect(0, 0, vw, vh);

      if (emitActive && sim.alpha > 0.22) {
        if (Math.random() < (ft > 0.01 ? 0.94 : 0.46)) {
          embers.push({
            x: curX + (Math.random() - 0.5) * 24 * sim.scaleX,
            y: curY + (Math.random() - 0.5) * 18 * sim.scaleY,
            px: curX,
            py: curY,
            vx: (Math.random() - 0.5) * 1.0 - vx * 0.18,
            vy: -1.1 - Math.random() * 1.7 - vy * 0.08,
            size: 1.3 + Math.random() * 1.7,
            life: 0.52 + Math.random() * 0.4,
            max: 0.92,
            seed: Math.random() * 10,
          });
        }
        if (Math.random() < 0.2) {
          smokes.push({
            x: curX + (Math.random() - 0.5) * 14 * sim.scaleX,
            y: curY - 26 * sim.scaleY,
            vx: (Math.random() - 0.5) * 0.35 - vx * 0.05,
            vy: -0.65 - Math.random() * 0.5,
            r: (10 + Math.random() * 10) * Math.max(0.4, sim.scaleX),
            life: 0.8,
            max: 0.8,
            seed: Math.random() * 10,
          });
        }
      }

      // smoke behind the fire
      for (let i = smokes.length - 1; i >= 0; i--) {
        const s = smokes[i];
        s.life -= 0.016;
        if (s.life <= 0) {
          smokes.splice(i, 1);
          continue;
        }
        const r = s.life / s.max;
        s.x += s.vx + Math.sin(tSec * 2.4 + s.seed) * 0.2;
        s.y += s.vy;
        s.r += 0.28;
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
        g.addColorStop(0, `rgba(38,24,18,${r * 0.16})`);
        g.addColorStop(1, "rgba(38,24,18,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // the fire: two neighbouring sprite frames cross-faded
      if (sim.alpha > 0.01 && sprite.complete && sprite.naturalWidth > 0) {
        const baseW = Math.min(vw, vh) < 520 ? 124 : 152;
        const drawW = baseW * sim.scaleX;
        const drawH = baseW * (FH / FW) * sim.scaleY;
        const framePos = tSec * FPS;
        const f0 = Math.floor(framePos) % FRAMES;
        const f1 = (f0 + 1) % FRAMES;
        const blend = framePos - Math.floor(framePos);

        ctx.save();
        ctx.translate(curX, curY);
        ctx.rotate(Math.max(-0.24, Math.min(0.24, vx * 0.008)));
        const haloR = drawW * 0.62;
        const halo = ctx.createRadialGradient(0, -drawH * 0.05, 4, 0, -drawH * 0.05, haloR);
        halo.addColorStop(0, `rgba(255,160,38,${0.42 * sim.alpha})`);
        halo.addColorStop(1, "rgba(255,80,0,0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, -drawH * 0.05, haloR, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = sim.alpha * (1 - blend);
        ctx.drawImage(sprite, f0 * FW, 0, FW, FH, -drawW / 2, -drawH * 0.56, drawW, drawH);
        ctx.globalAlpha = sim.alpha * blend;
        ctx.drawImage(sprite, f1 * FW, 0, FW, FH, -drawW / 2, -drawH * 0.56, drawW, drawH);
        ctx.restore();
      }

      // embers in front
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.life -= 0.016;
        if (e.life <= 0) {
          embers.splice(i, 1);
          continue;
        }
        const r = e.life / e.max;
        e.px = e.x;
        e.py = e.y;
        e.x += e.vx + Math.sin(tSec * 6 + e.seed) * 0.34;
        e.y += e.vy;
        e.vy -= 0.02;
        ctx.strokeStyle = `rgba(255,${Math.round(135 + r * 110)},46,${r * 0.92})`;
        ctx.lineWidth = Math.max(0.7, e.size * r);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(e.px, e.py);
        ctx.lineTo(e.x, e.y);
        ctx.stroke();
      }
      ctx.restore();
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);

    const gsapCtx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => {
          emitActive = false;
          doneTimer = window.setTimeout(() => cb.current.onComplete(), 340);
        },
      });
      tl.to(backdropRef.current, { opacity: 1, duration: 0.28, ease: "power2.out" })
        .to(sim, { scaleX: 1, scaleY: 1, yOffset: 0, alpha: 1, duration: 0.42, ease: "power3.out" }, 0.04)
        .to(cardRef.current, { y: 0, opacity: 1, duration: 0.32, ease: "power2.out" }, 0.14)
        .to(sim, {
          count: newCount,
          duration: 0.38,
          ease: "power2.out",
          onUpdate: () => {
            if (countRef.current) countRef.current.textContent = String(Math.round(sim.count));
          },
        }, 0.24)
        .to([cardRef.current, backdropRef.current], { opacity: 0, duration: 0.22, ease: "power2.in" }, "+=0.55")
        .to(sim, { t: 1, scaleX: 0.14, scaleY: 0.14, duration: 0.66, ease: "power2.inOut" }, "-=0.1")
        .call(() => {
          emitActive = false;
          cb.current.onImpact();
        })
        .to(sim, { alpha: 0, duration: 0.12, ease: "power2.out" });
    });

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(doneTimer);
      window.removeEventListener("resize", resize);
      gsapCtx.revert();
    };
  }, [previousCount, newCount, targetRef]);

  // on the body: the top bar's blur would otherwise trap a fixed overlay inside the bar
  return createPortal(
    <div className="fire-streak" aria-live="polite">
      <div ref={backdropRef} className="fire-streak-dim" />
      <canvas ref={canvasRef} className="fire-streak-canvas" />
      <div className="fire-streak-center">
        <div ref={cardRef} className="fire-streak-card">
          <div className="fire-streak-count">
            <span ref={countRef}>{previousCount}</span> <em>{newCount === 1 ? "day" : "days"}</em>
          </div>
          <p>Welcome back</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
