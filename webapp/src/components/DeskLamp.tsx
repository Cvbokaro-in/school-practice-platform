/*!
 * The laptop and desktop sign-in lamp: the drawing, pull cord, animations and hum from "Lamp Login"
 * by Muhammad Ahmad, https://github.com/MuhammadAhmad67889/lamp-login (commit f026f8e), moved to React.
 * Changed for BoardPrep: the cord stretches and swings from a fixed anchor, more shading, a desk with books, and
 * owl-and-book doodles that draw themselves when the light comes on.
 * Copyright (c) 2026 Muhammad Ahmad. MIT License, full text in public/licenses/lamp-login-MIT.txt.
 */
import { useEffect, useRef } from "react";
import { gsap } from "gsap";

const stillness = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const seconds = (s: number) => (stillness() ? 0 : s);
const pressed = (e: React.KeyboardEvent) => {
  if (e.key !== "Enter" && e.key !== " ") return false;
  e.preventDefault();
  return true;
};

let audio: AudioContext | null = null;
function playHum() {
  try {
    audio ??= new AudioContext(); // made on a gesture: browsers block sound before one
    if (audio.state === "suspended") void audio.resume();
    const now = audio.currentTime;
    const hum = audio.createOscillator();
    const gain = audio.createGain();
    hum.type = "sine";
    hum.frequency.setValueAtTime(120, now + 0.05);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    hum.connect(gain);
    gain.connect(audio.destination);
    hum.start(now + 0.05);
    hum.stop(now + 0.38);
  } catch {
    // Sound is a garnish: the lamp works without it.
  }
}

export default function DeskLamp({ lit, onToggle, onColour }: { lit: boolean; onToggle: () => void; onColour: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const cord = useRef<SVGLineElement>(null);
  const knob = useRef<SVGGElement>(null);
  const tip = useRef({ x: 0, y: 0 }); // how far the knob is from where it hangs, in the drawing's units
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const q = gsap.utils.selector(svg);
    const fade = { duration: seconds(0.8) };
    gsap.to(q(".desk-shade"), { rotation: lit ? -22 : -30, svgOrigin: "205 165", duration: seconds(0.6), ease: "elastic.out(1, 0.55)" });
    gsap.to(q(".desk-cone"), { opacity: lit ? 0.7 : 0, ...fade });
    gsap.to(q(".desk-bulb-glow"), { opacity: lit ? 0.9 : 0, ...fade });
    gsap.to(q(".desk-mouth-hot"), { attr: { "stop-opacity": lit ? 0.95 : 0 }, ...fade });
  }, [lit]);

  const flip = () => {
    if (!lit) playHum();
    onToggle();
  };
  const changeColour = () => {
    onColour();
    const rest = lit ? -22 : -30;
    gsap.fromTo(
      gsap.utils.selector(svg)(".desk-shade"),
      { rotation: rest - 2 },
      { rotation: rest, svgOrigin: "205 165", duration: seconds(0.5), ease: "elastic.out(1, 0.5)" }
    );
  };
  const drawCord = () => {
    const { x, y } = tip.current;
    cord.current?.setAttribute("x2", String(238 + x));
    cord.current?.setAttribute("y2", String(292 + y));
    knob.current?.setAttribute("transform", `translate(${x} ${y})`);
  };
  const letGo = () => {
    drag.current = null;
    // sideways and down spring back at different speeds, so a let-go knob loops and swings like a real one
    gsap.to(tip.current, { x: 0, duration: seconds(1.8), ease: "elastic.out(1.3, 0.22)", onUpdate: drawCord });
    gsap.to(tip.current, { y: 0, duration: seconds(1), ease: "elastic.out(1.2, 0.3)", onUpdate: drawCord });
    if (stillness()) drawCord();
  };

  return (
    <div className="desk">
      <svg ref={svg} className="desk-svg" viewBox="0 0 360 460" role="group" aria-label="Desk lamp">
        <defs>
          <linearGradient id="desk-cone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0.5" />
            <stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0" />
          </linearGradient>
          <radialGradient id="desk-bulb" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0.9" />
            <stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0" />
          </radialGradient>
          <radialGradient id="desk-mouth" cx="0.5" cy="0.5" r="0.65">
            <stop className="desk-mouth-hot" offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0" />
            <stop offset="0.7" stopColor="#8a6a2f" />
            <stop offset="1" stopColor="#3a2f18" />
          </radialGradient>
          {/* lit from the upper left, so the dome reads as round */}
          <radialGradient id="desk-dome" cx="0.34" cy="0.26" r="0.85">
            <stop offset="0" stopColor="#6a737f" />
            <stop offset="0.35" stopColor="#343a43" />
            <stop offset="0.75" stopColor="#181b20" />
            <stop offset="1" stopColor="#0a0c0e" />
          </radialGradient>
          <linearGradient id="desk-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4a515b" />
            <stop offset="1" stopColor="#121418" />
          </linearGradient>
          <linearGradient id="desk-wood" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4a3424" />
            <stop offset="1" stopColor="#1d130c" />
          </linearGradient>
          <radialGradient id="desk-pool" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0.75" />
            <stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="desk-brass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e8c877" />
            <stop offset="0.5" stopColor="#b98f3e" />
            <stop offset="1" stopColor="#8a6a2a" />
          </linearGradient>
          <filter id="desk-soft" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
        </defs>

        {/* a warm patch on the wall behind the shade */}
        <circle className="desk-on" cx="212" cy="160" r="150" fill="url(#desk-pool)" opacity="0.35" aria-hidden="true" />

        {/* the logo's world, sketched by the light: the owl with its book, a cap, a pencil and sparkles */}
        <g className="desk-doodles" aria-hidden="true">
          <g transform="translate(12 128) rotate(-6)">
            <path pathLength={1} d="M14 24 L17 5 L29 15 C36 12 44 12 51 15 L63 5 L66 24" />
            <path pathLength={1} d="M14 24 C9 32 9 44 11 53 M66 24 C71 32 71 44 69 53" />
            <circle pathLength={1} cx="28" cy="33" r="11.5" />
            <circle pathLength={1} cx="52" cy="33" r="11.5" />
            <path pathLength={1} d="M36 43 L40 50 L44 43 Z" />
            <path pathLength={1} d="M2 55 C16 50 30 53 40 62 C50 53 64 50 78 55 L78 79 C64 75 50 77 40 85 C30 77 16 75 2 79 Z M40 62 L40 85" />
            <circle className="desk-eye" cx="30" cy="34" r="4" />
            <circle className="desk-eye" cx="50" cy="34" r="4" />
          </g>
          <g transform="translate(288 46) rotate(10)">
            <path pathLength={1} d="M0 18 L32 4 L64 18 L32 32 Z" />
            <path pathLength={1} d="M13 24 L13 40 C22 49 42 49 51 40 L51 24 M58 21 L58 42 M55 42 L61 42 L61 50 L55 50 Z" />
          </g>
          <g transform="translate(18 318) rotate(8)">
            <path pathLength={1} d="M0 6 C14 0 27 3 34 12 C41 3 54 0 68 6 L68 36 C54 31 41 33 34 42 C27 33 14 31 0 36 Z M34 12 L34 42" />
            <path pathLength={1} d="M8 13 C15 11 21 12 27 16 M8 22 C15 20 21 21 27 25 M41 16 C47 12 53 11 60 13 M41 25 C47 21 53 20 60 22" />
          </g>
          <g transform="translate(318 214) rotate(24)">
            <path pathLength={1} d="M0 0 H16 V50 L8 66 L0 50 Z M0 10 H16 M0 50 H16" />
          </g>
          {(
            [
              [50, 62, 1.1],
              [116, 42, 0.7],
              [330, 140, 0.9],
              [96, 232, 0.6],
              [334, 330, 0.7],
            ] as const
          ).map(([x, y, k]) => (
            <path key={`${x}-${y}`} className="desk-spark" transform={`translate(${x} ${y}) scale(${k})`} d="M0 -12 C1 -3 3 -1 12 0 C3 1 1 3 0 12 C-1 3 -3 1 -12 0 C-3 -1 -1 -3 0 -12 Z" />
          ))}
        </g>

        <g aria-hidden="true">
          {/* the desk top and what the light falls on */}
          <rect x="14" y="434" width="332" height="14" rx="5" fill="url(#desk-wood)" />
          <line x1="20" y1="435.5" x2="340" y2="435.5" stroke="#a97c50" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          <ellipse className="desk-on" cx="212" cy="434" rx="150" ry="22" fill="url(#desk-pool)" />
          <ellipse cx="180" cy="433" rx="92" ry="7" fill="#000" opacity="0.55" />
          <polygon className="desk-cone" points="186,198 260,178 332,434 108,434" fill="url(#desk-cone)" filter="url(#desk-soft)" opacity="0" />

          {/* two school books: navy and orange, the logo's colours */}
          <g transform="translate(262 402)">
            <ellipse cx="36" cy="32" rx="44" ry="4" fill="#000" opacity="0.45" />
            <rect x="0" y="17" width="72" height="15" rx="3" fill="#1c2a55" />
            <rect x="6" y="20" width="66" height="9" rx="1.5" fill="#efe6d2" />
            <path d="M10 23.5 H70 M10 26.5 H70" stroke="#c9bc9d" strokeWidth="0.8" />
            <rect x="8" y="2" width="58" height="15" rx="3" fill="#e2722a" />
            <rect x="13" y="5" width="53" height="9" rx="1.5" fill="#f6eedc" />
            <path d="M17 8.5 H63 M17 11.5 H63" stroke="#cdbf9f" strokeWidth="0.8" />
            <path d="M9 4 H62" stroke="#ffb06a" strokeWidth="1.2" strokeLinecap="round" />
          </g>

          {/* arms: a dark tube, its body and one thin highlight */}
          {["M180 404 L140 286", "M140 286 L205 166"].map((d) => (
            <g key={d} fill="none" strokeLinecap="round">
              <path d={d} stroke="#0b0d10" strokeWidth="13" />
              <path d={d} stroke="#2b3037" strokeWidth="9" />
              <path d={d} stroke="#737d89" strokeWidth="1.8" transform="translate(-2.4 -0.8)" />
              <path className="desk-on" d={d} stroke="var(--accent)" strokeWidth="1.4" transform="translate(3 0.6)" />
            </g>
          ))}
          {/* the spring that holds the arm up */}
          <path d="M163 278 L198 214" stroke="#8d96a1" strokeWidth="7" strokeDasharray="1.6 2.6" fill="none" />
          <circle cx="163" cy="278" r="3" fill="url(#desk-brass)" />
          <circle cx="198" cy="214" r="3" fill="url(#desk-brass)" />

          {/* weighted base: side wall, top, brass trim */}
          <path d="M108 420 A72 13 0 0 0 252 420 L252 427 A72 13 0 0 1 108 427 Z" fill="#0c0e11" />
          <ellipse cx="180" cy="420" rx="72" ry="13" fill="url(#desk-metal)" />
          <path d="M108 420 A72 13 0 0 0 252 420" fill="none" stroke="#c9a24b" strokeWidth="1.6" opacity="0.8" />
          <ellipse cx="180" cy="416" rx="46" ry="8" fill="url(#desk-metal)" stroke="#59626d" strokeWidth="0.8" />
          <ellipse cx="164" cy="415" rx="17" ry="3" fill="#aab4c0" opacity="0.25" />

          {[[180, 406], [140, 286]].map(([x, y]) => (
            <g key={y}>
              <circle cx={x} cy={y} r="13" fill="url(#desk-brass)" stroke="#5c4517" strokeWidth="1" />
              <circle cx={x} cy={y} r="5.5" fill="#2a2113" />
              <path d={`M${x - 3.5} ${y + 3.5} L${x + 3.5} ${y - 3.5}`} stroke="#c9a24b" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx={x - 5} cy={y - 6} r="2" fill="#fff3cf" opacity="0.85" />
            </g>
          ))}
        </g>

        <g
          className="desk-shade"
          transform="translate(205 165) rotate(-30)"
          role="button"
          tabIndex={0}
          aria-label="Change the light colour"
          onKeyDown={(e) => pressed(e) && changeColour()}
          onPointerDown={(e) => {
            press.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            const from = press.current;
            press.current = null;
            if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) changeColour();
          }}
        >
          <path d="M -72 18 C -72 -48 -38 -80 0 -80 C 38 -80 72 -48 72 18 Z" fill="url(#desk-dome)" />
          <path d="M -58 -8 C -52 -52 -24 -70 0 -70" fill="none" stroke="#b9c3cf" strokeWidth="4" strokeLinecap="round" opacity="0.35" />
          <circle cx="-46" cy="-40" r="3" fill="#dfe6ee" opacity="0.5" />
          <path className="desk-on" d="M 66 -12 C 71 -2 72 8 72 16" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
          {/* brass cap on top and a trim band above the mouth */}
          <rect x="-13" y="-90" width="26" height="12" rx="4" fill="url(#desk-brass)" />
          <circle cx="0" cy="-93" r="5" fill="url(#desk-brass)" />
          <path d="M -71 4 C -40 16 40 16 71 4" fill="none" stroke="#c9a24b" strokeWidth="2" opacity="0.75" />
          <ellipse cx="0" cy="18" rx="72" ry="13" fill="url(#desk-mouth)" stroke="#c9a24b" strokeWidth="2.5" />
          <circle className="desk-bulb-glow" cx="0" cy="34" r="30" fill="url(#desk-bulb)" opacity="0" />
          <circle cx="0" cy="32" r="10" fill={lit ? "#fff3cf" : "#3a3a3a"} />
          <circle cx="0" cy="0" r="11" fill="url(#desk-brass)" />
          <circle cx="0" cy="0" r="4.5" fill="#2a2113" />
        </g>

        <g
          className="lamp-grab"
          role="button"
          tabIndex={0}
          aria-label="Pull the cord to turn the lamp on or off"
          aria-pressed={lit}
          onKeyDown={(e) => pressed(e) && flip()}
          onPointerDown={(e) => {
            e.preventDefault(); // no text selection or image drag while pulling
            e.currentTarget.setPointerCapture(e.pointerId);
            gsap.killTweensOf(tip.current);
            drag.current = { x: e.clientX - tip.current.x, y: e.clientY - tip.current.y, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const box = svg.current!.getBoundingClientRect();
            const unit = 1 / Math.min(box.width / 360, box.height / 460); // screen pixels to drawing units
            const dx = (e.clientX - d.x) * unit;
            const dy = (e.clientY - d.y) * unit;
            if (Math.hypot(dx, dy) > 4) d.moved = true;
            // rubber band: follows the pointer at first, resists more the further it goes
            const limit = dy > 0 ? 110 : 16;
            tip.current.x = 70 * Math.tanh(dx / 70);
            tip.current.y = limit * Math.tanh(dy / limit);
            drawCord();
          }}
          onPointerUp={() => {
            const d = drag.current;
            if (!d) return;
            const pulled = tip.current.y;
            letGo();
            if (!d.moved || pulled >= 24) flip(); // a real pull, or a plain click
          }}
          onPointerCancel={letGo}
        >
          <circle cx="238" cy="180" r="4" fill="url(#desk-brass)" />
          <line ref={cord} x1="238" y1="182" x2="238" y2="292" stroke="#d8c08a" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="238" y1="186" x2="238" y2="280" stroke="transparent" strokeWidth="22" />
          <g ref={knob}>
            <circle className="lamp-ring" cx="238" cy="292" r="12" fill="none" />
            <circle cx="238" cy="292" r="9" fill="url(#desk-brass)" />
            <circle cx="238" cy="292" r="3.5" fill="#2a2113" />
            <circle cx="238" cy="292" r="24" fill="transparent" />
          </g>
        </g>

        {!lit && (
          <g aria-hidden="true" pointerEvents="none">
            <rect x="256" y="279" width="98" height="26" rx="7" fill="#20262d" stroke="#3a444e" />
            <text x="265" y="296" fill="#d5dce2" fontSize="12.5">
              Pull to turn on
            </text>
          </g>
        )}
      </svg>
      <p className="desk-hint">Pull the cord to switch the lamp · click the shade to change its colour</p>
    </div>
  );
}
