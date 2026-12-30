/*!
 * The laptop and desktop sign-in lamp: the drawing, pull cord, animations and hum from "Lamp Login"
 * by Muhammad Ahmad, https://github.com/MuhammadAhmad67889/lamp-login (commit f026f8e), moved to React.
 * Changed for BoardPrep: the cord stretches and swings from a fixed anchor.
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
          <linearGradient id="desk-dome" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#33383e" />
            <stop offset="0.55" stopColor="#1d2024" />
            <stop offset="1" stopColor="#101215" />
          </linearGradient>
          <linearGradient id="desk-brass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e8c877" />
            <stop offset="0.5" stopColor="#b98f3e" />
            <stop offset="1" stopColor="#8a6a2a" />
          </linearGradient>
          <filter id="desk-soft" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
        </defs>

        <g aria-hidden="true">
          <ellipse cx="180" cy="432" rx="96" ry="13" fill="#000" opacity="0.55" />
          <polygon className="desk-cone" points="186,198 260,178 332,434 108,434" fill="url(#desk-cone)" filter="url(#desk-soft)" opacity="0" />

          <line x1="180" y1="404" x2="140" y2="286" stroke="#22262b" strokeWidth="10" strokeLinecap="round" />
          <line x1="180" y1="404" x2="140" y2="286" stroke="#3a4046" strokeWidth="3" strokeLinecap="round" />
          <line x1="140" y1="286" x2="205" y2="166" stroke="#22262b" strokeWidth="10" strokeLinecap="round" />
          <line x1="140" y1="286" x2="205" y2="166" stroke="#3a4046" strokeWidth="3" strokeLinecap="round" />

          <ellipse cx="180" cy="424" rx="72" ry="14" fill="#14161a" />
          <ellipse cx="180" cy="419" rx="60" ry="10" fill="#202329" />
          <ellipse cx="180" cy="417" rx="44" ry="6" fill="#2a2e33" opacity="0.7" />

          <circle cx="180" cy="406" r="12" fill="url(#desk-brass)" />
          <circle cx="180" cy="406" r="5" fill="#2a2113" />
          <circle cx="140" cy="286" r="12" fill="url(#desk-brass)" />
          <circle cx="140" cy="286" r="5" fill="#2a2113" />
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
          <path d="M -58 -8 C -52 -52 -24 -70 0 -70" fill="none" stroke="#4a5058" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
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
