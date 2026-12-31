/* The background of the student, teacher and admin pages: glass blobs in two corners, contour lines with a warm glow in the other two,
   and paper planes in the light theme. Drawn as SVG, coloured for both themes in styles/dash-backdrop.css. Each part that moves is its
   own layer, so only transforms and opacity are animated. */

const v = (name: string) => ({ stopColor: `var(--${name})` });

/* The contour lines are evenly spaced steps between an outer and an inner curve. */
const OUTER = [131, 0, 120, 75, 165, 113, 220, 121, 285, 130, 318, 150, 326, 215, 334, 285, 372, 323, 420, 323];
const INNER = [277, 0, 272, 48, 300, 62, 325, 75, 352, 90, 352, 110, 357, 130, 365, 160, 390, 172, 420, 172];
const contour = (t: number) => {
  const p = OUTER.map((o, i) => (o + (INNER[i] - o) * t).toFixed(1));
  return `M${p[0]} -70V0C${p.slice(2).join(" ")}h70`; /* the ends run past the screen edge, so floating never uncovers them */
};
const LINES = Array.from({ length: 11 }, (_, i) => i / 10);

/* x, y, radius */
const SPARKS = [
  [[108, 128, 1.6], [216, 197, 2.6], [367, 60, 2.2], [270, 160, 1.4], [207, 234, 1.2], [392, 161, 1.4]],
  [[147, 180, 1.6], [186, 147, 1.3], [244, 210, 1.5], [278, 232, 1.5], [363, 118, 2.4], [393, 43, 1.4], [252, 158, 1.3]],
];

const BLOB = "M310 -70V0C313 60 276 96 216 112C160 127 141 165 126 215C107 280 60 319 0 320H-70V-70Z";
const STREAK = "M108 294C136 226 142 176 192 152C230 134 266 126 296 98";
const STRAND = "M-40 58C40 40 130 70 215 88C290 96 330 110 345 175C358 235 385 262 440 268L500 270";
const STAR = "M0-9C1-2 2-1 9 0C2 1 1 2 0 9C-1 2-2 1-9 0C-2-1-1-2 0-9Z";

function Blobs({ at }: { at: "tl" | "br" }) {
  return (
    <div className={`corner blobs ${at}`}>
      <svg className="art drift-a" viewBox="0 0 420 400" focusable="false">
        <defs>
          <linearGradient id={`${at}-back`} x1="0" y1="0" x2="0.7" y2="0.8"><stop offset="0" style={v("blob-in")} /><stop offset="1" style={v("blob-out")} /></linearGradient>
          <radialGradient id={`${at}-warm`} gradientUnits="userSpaceOnUse" cx="158" cy="158" r="120"><stop offset="0" style={v("warm")} /><stop offset="1" style={v("warm")} stopOpacity="0" /></radialGradient>
          <linearGradient id={`${at}-streak`} gradientUnits="userSpaceOnUse" x1="108" y1="294" x2="296" y2="98">
            <stop offset="0" style={v("streak")} stopOpacity="0" /><stop offset="0.5" style={v("streak")} /><stop offset="1" style={v("streak")} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="light-only wander" d="M-40 455L0 428C78 372 52 300 84 212C116 124 200 116 280 108C382 98 462 58 510 -20" />
        <path className="rim" d={BLOB} fill={`url(#${at}-back)`} />
        <path d={BLOB} fill={`url(#${at}-warm)`} />
        <g fill="none" stroke={`url(#${at}-streak)`} strokeLinecap="round">
          <path d={STREAK} strokeWidth="12" opacity="0.1" /><path d={STREAK} strokeWidth="5" opacity="0.25" /><path d={STREAK} strokeWidth="1.6" />
        </g>
      </svg>
      <svg className="art drift-b" viewBox="0 0 420 400" focusable="false">
        <defs>
          <radialGradient id={`${at}-front`} cx="0.42" cy="0.4" r="0.62"><stop offset="0" style={v("orb-in")} /><stop offset="0.6" style={v("orb-mid")} /><stop offset="1" style={v("orb-out")} /></radialGradient>
        </defs>
        <circle className="rim" cx="40" cy="45" r="160" fill={`url(#${at}-front)`} />
      </svg>
    </div>
  );
}

function Contours({ at }: { at: "tr" | "bl" }) {
  return (
    <div className={`corner contours ${at}`}>
      <svg className="art drift-b" viewBox="0 0 420 400" focusable="false">
        <defs>
          <radialGradient id={`${at}-glow`}><stop offset="0" style={v("glow")} /><stop offset="1" style={v("glow")} stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx="300" cy="130" r="270" fill={`url(#${at}-glow)`} />
        <circle className="disc" cx="366" cy="78" r="152" />
      </svg>
      <svg className="art drift-a" viewBox="0 0 420 400" focusable="false">
        <defs>
          <linearGradient id={`${at}-strand`} gradientUnits="userSpaceOnUse" x1="-40" y1="0" x2="440" y2="0">
            <stop offset="0" style={v("strand")} stopOpacity="0" /><stop offset="0.45" style={v("strand")} /><stop offset="1" style={v("strand")} stopOpacity="0.5" />
          </linearGradient>
        </defs>
        <g className="lines">{LINES.map((t) => <path key={t} d={contour(t)} opacity={1 - t * 0.55} />)}</g>
        <g className="light-only" fill="none" stroke={`url(#${at}-strand)`} strokeLinecap="round">
          <path d={STRAND} strokeWidth="13" opacity="0.18" /><path d={STRAND} strokeWidth="6" opacity="0.35" /><path d={STRAND} strokeWidth="1.8" />
        </g>
      </svg>
      {SPARKS.map((set, i) => (
        <svg key={i} className={`art sparks s${i + 1}`} viewBox="0 0 420 400" focusable="false">
          {set.map(([x, y, r]) => <g key={x}><circle cx={x} cy={y} r={r * 3} opacity="0.2" /><circle cx={x} cy={y} r={r} /></g>)}
          <path className="light-only" d={STAR} transform={i ? "translate(300 268)" : "translate(66 118)"} />
        </svg>
      ))}
    </div>
  );
}

function Plane({ n, trail }: { n: 1 | 2; trail: string }) {
  return (
    <svg className={`plane p${n} light-only`} viewBox="0 0 310 130" focusable="false">
      <path className="trail" d={trail} />
      <path d="M252 21L303 9L266 41L263 29L303 9M252 21L263 29L264 41L271 36" />
    </svg>
  );
}

export default function DashBackdrop() {
  return (
    <div className="dash-bg" aria-hidden="true">
      <Contours at="tr" /><Contours at="bl" />
      <Blobs at="tl" /><Blobs at="br" />
      <Plane n={1} trail="M5 46C70 92 170 112 254 48" />
      <Plane n={2} trail="M120 128C165 112 185 84 172 72C158 60 142 80 156 90C185 104 225 78 258 46" />
    </div>
  );
}
