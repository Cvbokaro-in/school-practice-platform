import { useEffect, useRef } from "react";
import { atRest, stepLamp } from "@/lib/lampPhysics";

/*
 * The sign-in screen's pendant lamp. Drag the shade to swing and throw it, tap it to give it a push, and tug the pull
 * chain to switch the light. The beam and the light on the card swing with it. Positions are written straight to the
 * DOM, so moving the lamp never re-renders the form.
 */
type Grab = "chain" | "shade";

const PIVOT = -300; // where the ceiling cord hangs from, in the drawing's units
const SWAY = 0.055; // radians: the lamp keeps swinging this much on its own
/** Rubber band: follows the finger at first, resists more the further it is pulled. */
const give = (value: number, limit: number) => limit * Math.tanh(value / limit);
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const degrees = (radians: number) => (radians * 180) / Math.PI;

export default function PendantLamp({ lit, onToggle }: { lit: boolean; onToggle: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const swing = useRef<SVGGElement>(null);
  const body = useRef<SVGGElement>(null);
  const cord = useRef<SVGLineElement>(null);
  const pull = useRef<SVGGElement>(null);
  const chain = useRef<SVGLineElement>(null);
  const knob = useRef<SVGGElement>(null);
  const beam = useRef<HTMLSpanElement>(null);
  const lamp = useRef(atRest());
  const drag = useRef<{ grab: Grab; x: number; y: number; a: number; s: number; moved: boolean } | null>(null);
  const frame = useRef(0);

  function draw() {
    const { a, s, c, cs } = lamp.current;
    const turn = -degrees(a);
    swing.current?.setAttribute("transform", `rotate(${turn} 130 ${PIVOT})`);
    body.current?.setAttribute("transform", `translate(0 ${s})`);
    cord.current?.setAttribute("y2", String(32 + s));
    pull.current?.setAttribute("transform", `rotate(${-degrees(c - a)} 130 181)`);
    chain.current?.setAttribute("y2", String(196 + cs));
    knob.current?.setAttribute("transform", `translate(0 ${cs})`);
    const px = (svg.current?.clientWidth ?? 260) / 260;
    if (beam.current) beam.current.style.transform = `translateY(${s * px}px) rotate(${turn}deg)`;
    svg.current?.closest<HTMLElement>(".auth-lit")?.style.setProperty("--light-x", `${Math.sin(a) * 500 * px}px`);
  }

  function run() {
    if (calm()) {
      if (!drag.current) lamp.current = atRest();
      draw();
      return;
    }
    if (frame.current) return;
    let last = 0;
    let lastA = lamp.current.a;
    const step = (now: number) => {
      const dt = last ? Math.max(0.001, Math.min(0.032, (now - last) / 1000)) : 0.016;
      last = now;
      const moving = stepLamp(lamp.current, dt, drag.current?.grab ?? null, lastA, SWAY);
      lastA = lamp.current.a;
      draw();
      frame.current = moving ? requestAnimationFrame(step) : 0;
    };
    frame.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    lamp.current.va = 0.5; // arrives gently swinging, so it is clear it can be moved
    run();
    const stage = svg.current?.closest<HTMLElement>(".auth-lit");
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      stage?.style.removeProperty("--light-x");
    };
    // run only reads refs, so starting it once is enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onPointerDown(e: React.PointerEvent<SVGGElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { a, s } = lamp.current;
    drag.current = { grab: e.currentTarget.dataset.grab as Grab, x: e.clientX, y: e.clientY, a, s, moved: false };
    run();
  }

  function onPointerMove(e: React.PointerEvent<SVGGElement>) {
    const d = drag.current;
    if (!d) return;
    const unit = 260 / (svg.current?.clientWidth || 260);
    const dx = (e.clientX - d.x) * unit;
    const dy = (e.clientY - d.y) * unit;
    if (Math.hypot(dx, dy) > 4) d.moved = true;
    const l = lamp.current;
    if (d.grab === "chain") {
      const down = 27 + Math.max(-10, dy); // the knob hangs 27 units below where the chain starts
      l.c = l.a + Math.max(-1, Math.min(1, Math.atan2(dx, down)));
      l.cs = give(Math.hypot(dx, down) - 27, 80);
      l.vc = l.vcs = 0;
    } else {
      l.a = d.a + give(dx, 240) / (110 - PIVOT);
      l.s = d.s + give(dy, dy > 0 ? 70 : 20);
      l.vs = 0;
    }
    if (calm()) draw();
  }

  function onPointerUp(e: React.PointerEvent<SVGGElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const l = lamp.current;
    if (d.grab === "chain") {
      if (!d.moved || l.cs > 24) {
        onToggle();
        l.vs += 170; // the tug bobs the lamp
      }
    } else if (!d.moved) {
      // a tap is a push, away from the side that was tapped
      const box = svg.current!.getBoundingClientRect();
      l.va += e.clientX < box.left + box.width / 2 ? 1.6 : -1.6;
    }
    run();
  }

  function onPointerCancel() {
    drag.current = null;
    run();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onToggle();
    lamp.current.vs += 320;
    run();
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
            <radialGradient id="lamp-halo">
              <stop offset="0" stopColor="#ffe6b0" stopOpacity="0.75" />
              <stop offset="1" stopColor="#ffb84d" stopOpacity="0" />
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
              <circle className="lamp-glow" cx="130" cy="165" r="54" fill="url(#lamp-halo)" pointerEvents="none" />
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
                <g ref={pull}>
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
          </g>
        </svg>
      </div>
    </>
  );
}
