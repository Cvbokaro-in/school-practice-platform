import { useEffect, useRef } from "react";

/*
 * The sign-in screen's pendant lamp. Drag the knob to stretch the pull chain (a good tug switches the light), or drag
 * the shade to swing and stretch the whole lamp; it springs back. The beam below swings with it. Positions are in the
 * SVG's own units and written straight to the DOM, so dragging never re-renders the form.
 */
type Grab = "chain" | "shade";

const STIFFNESS = 170;
const DAMPING = 8;
const PIVOT = -300; // where the ceiling cord hangs from
/** Rubber band: follows the finger at first, resists more the further it is pulled. */
const give = (value: number, limit: number) => limit * Math.tanh(value / limit);
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function PendantLamp({ lit, onToggle }: { lit: boolean; onToggle: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const swing = useRef<SVGGElement>(null);
  const body = useRef<SVGGElement>(null);
  const cord = useRef<SVGLineElement>(null);
  const chain = useRef<SVGLineElement>(null);
  const knob = useRef<SVGGElement>(null);
  const beam = useRef<HTMLSpanElement>(null);
  // [chain x, chain y, lamp x, lamp y]
  const pos = useRef([0, 0, 0, 0]);
  const vel = useRef([0, 0, 0, 0]);
  const drag = useRef<{ grab: Grab; x: number; y: number; moved: boolean } | null>(null);
  const frame = useRef(0);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function draw() {
    const [cx, cy, x, y] = pos.current;
    const angle = (-Math.atan((x + cx * 0.15) / (110 - PIVOT)) * 180) / Math.PI;
    swing.current?.setAttribute("transform", `rotate(${angle} 130 ${PIVOT})`);
    body.current?.setAttribute("transform", `translate(0 ${y})`);
    cord.current?.setAttribute("y2", String(32 + y));
    chain.current?.setAttribute("x2", String(130 + cx));
    chain.current?.setAttribute("y2", String(196 + cy));
    knob.current?.setAttribute("transform", `translate(${cx} ${cy})`);
    const px = (svg.current?.clientWidth ?? 260) / 260;
    if (beam.current) beam.current.style.transform = `translateY(${y * px}px) rotate(${angle}deg)`;
  }

  function settle() {
    cancelAnimationFrame(frame.current);
    if (calm()) {
      pos.current = [0, 0, 0, 0];
      vel.current = [0, 0, 0, 0];
      draw();
      return;
    }
    let last = 0;
    const step = (now: number) => {
      const dt = last ? Math.min(0.032, (now - last) / 1000) : 0.016;
      last = now;
      let moving = false;
      for (let i = 0; i < 4; i++) {
        vel.current[i] += (-STIFFNESS * pos.current[i] - DAMPING * vel.current[i]) * dt;
        pos.current[i] += vel.current[i] * dt;
        if (Math.abs(pos.current[i]) > 0.1 || Math.abs(vel.current[i]) > 1) moving = true;
      }
      if (!moving) pos.current = [0, 0, 0, 0];
      draw();
      if (moving) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }

  function onPointerDown(e: React.PointerEvent<SVGGElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    cancelAnimationFrame(frame.current);
    vel.current = [0, 0, 0, 0];
    drag.current = { grab: e.currentTarget.dataset.grab as Grab, x: e.clientX, y: e.clientY, moved: false };
  }

  function onPointerMove(e: React.PointerEvent<SVGGElement>) {
    const d = drag.current;
    if (!d) return;
    const unit = 260 / (svg.current?.clientWidth || 260);
    const dx = (e.clientX - d.x) * unit;
    const dy = (e.clientY - d.y) * unit;
    if (Math.hypot(dx, dy) > 4) d.moved = true;
    if (d.grab === "chain") {
      pos.current[0] = give(dx, 70);
      pos.current[1] = give(dy, dy > 0 ? 90 : 14);
    } else {
      pos.current[2] = give(dx, 140);
      pos.current[3] = give(dy, dy > 0 ? 70 : 20);
    }
    draw();
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (d?.grab === "chain" && (!d.moved || pos.current[1] > 24)) onToggle();
    settle();
  }

  function onPointerCancel() {
    drag.current = null;
    settle();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onToggle();
    vel.current[1] = 320;
    settle();
  }

  return (
    <>
      <span className="lamp-beam" ref={beam} aria-hidden="true" />
      <div className="lamp">
        <svg className="lamp-svg" viewBox="0 0 260 222" ref={svg}>
          <defs>
            <linearGradient id="lamp-enamel">
              <stop offset="0" style={{ stopColor: "var(--enamel-edge)" }} />
              <stop offset="0.3" style={{ stopColor: "var(--enamel-hi)" }} />
              <stop offset="0.55" style={{ stopColor: "var(--enamel-mid)" }} />
              <stop offset="1" style={{ stopColor: "var(--enamel-edge)" }} />
            </linearGradient>
            <linearGradient id="lamp-brass">
              <stop offset="0" stopColor="#6e5228" />
              <stop offset="0.35" stopColor="#f9e4b3" />
              <stop offset="0.6" stopColor="#c19a58" />
              <stop offset="1" stopColor="#553e1c" />
            </linearGradient>
            <radialGradient id="lamp-inside">
              <stop offset="0" stopColor="#fffaf0" />
              <stop offset="0.3" stopColor="#ffe2a8" />
              <stop offset="0.75" stopColor="#d0933f" />
              <stop offset="1" stopColor="#6b4418" />
            </radialGradient>
            <radialGradient id="lamp-glass" cx="0.5" cy="0.6">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.55" stopColor="#fff0c4" />
              <stop offset="1" stopColor="#ffbe55" />
            </radialGradient>
          </defs>
          <g ref={swing}>
            <line ref={cord} x1="130" y1="-700" x2="130" y2="32" style={{ stroke: "var(--cord)" }} strokeWidth="3" />
            <g ref={body}>
              <g className="lamp-grab" aria-hidden="true" data-grab="shade" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
                <g fill="url(#lamp-brass)">
                  <rect x="122" y="28" width="16" height="10" rx="2" />
                  <circle cx="130" cy="42" r="7" />
                  <rect x="113" y="48" width="34" height="13" rx="3" />
                  <rect x="105" y="61" width="50" height="8" rx="4" />
                </g>
                <path d="M118 49v11M126 49v11M134 49v11M142 49v11" stroke="rgba(60,40,10,0.45)" />
                <path d="M112 69C112 78 98 81 84 87C48 102 26 120 22 150H238C234 120 212 102 176 87C162 81 148 78 148 69Z" fill="url(#lamp-enamel)" stroke="rgba(255,236,204,0.2)" />
                <path d="M100 87C72 99 50 115 40 136" fill="none" stroke="rgba(255,240,215,0.34)" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M117 76C114 80 110 83 105 85" fill="none" stroke="rgba(255,240,215,0.3)" strokeWidth="2.5" strokeLinecap="round" />
                <ellipse cx="130" cy="150" rx="108" ry="13" fill="#2a231a" />
                <ellipse className="lamp-glow" cx="130" cy="150" rx="108" ry="13" fill="url(#lamp-inside)" />
              </g>
              <circle cx="130" cy="165" r="15" fill="rgba(255,245,225,0.18)" stroke="rgba(255,240,215,0.35)" />
              <circle className="lamp-glow lamp-bulb" cx="130" cy="165" r="15" fill="url(#lamp-glass)" />
              <path d="M124 160v7l3 4 3-7 3 7 3-4v-7" fill="none" stroke="#c9822f" strokeWidth="1.2" strokeLinejoin="round" />
              <path d="M22 150A108 13 0 0 0 238 150" fill="none" stroke="url(#lamp-brass)" strokeWidth="4.5" strokeLinecap="round" />
              <g
                className="lamp-switch"
                role="button"
                tabIndex={0}
                aria-label="Pull the lamp chain"
                aria-pressed={lit}
                onKeyDown={onKeyDown}
                data-grab="chain"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
              >
                <line ref={chain} x1="130" y1="181" x2="130" y2="196" stroke="#c9a262" strokeWidth="3.6" strokeLinecap="round" strokeDasharray="0.1 5" />
                <g ref={knob}>
                  {/* hints that this is the switch: a ring that ripples out, a tug, and words while the light is off */}
                  <g className="lamp-tug">
                    <circle className="lamp-ring" cx="130" cy="208" r="12" fill="none" />
                    <path d="M130 195c3 6 8 9 8 15a8 8 0 1 1-16 0c0-6 5-9 8-15z" fill="url(#lamp-brass)" />
                  </g>
                  {!lit && (
                    <text className="lamp-words" x="156" y="213" aria-hidden="true">
                      Pull to light
                    </text>
                  )}
                  <circle cx="130" cy="208" r="20" fill="transparent" />
                </g>
              </g>
            </g>
          </g>
        </svg>
      </div>
    </>
  );
}
