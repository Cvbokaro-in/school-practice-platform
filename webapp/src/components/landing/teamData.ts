/* The people on /team, and where each badge hangs on the wire. */

export type TeamPerson = {
  n: number;
  name: string;
  role: string;
  label: string; // short name used on the group photo tags
  tags: readonly string[];
  mentor?: boolean;
  bio?: string; // the member's own words; the card says "Bio coming soon." until it is added
  founding?: boolean; // the back of the card says Founding Member
  zoom?: number; // enlarge the portrait around the face
  scale?: number; // card size on the rack, 1 is normal
  portfolio?: string; // a file in /public/team/ or a website address, opened from the Portfolio button
  photo?: string; // optional portrait in /public/team/, e.g. "/team/virat.jpg"
  x?: number; // position of the tag on the group photo, in percent
  y?: number;
};

/** Left to right along the wire. The manager takes the centre slot. */
export const PEOPLE: readonly TeamPerson[] = [
  {
    n: 1,
    name: "Bhargow Kumar",
    role: "Frontend & UI/UX Developer",
    label: "Frontend",
    tags: ["Student & teacher UI", "Core features", "Themes & motion"],
    bio: "Set up BoardPrep from day one and built everything students and teachers see: every screen, the mock-test flow, leaderboards, Ask AI chat and both themes.",
    photo: "/team/bhargow-portrait.webp",
    founding: true,
    zoom: 1.15,
    scale: 1.2,
    portfolio: "https://bhargow.vercel.app/",
    x: 26,
    y: 12,
  },
  {
    n: 2,
    name: "Vaidik Dev Sen",
    role: "Database Manager",
    label: "Database",
    tags: ["Database", "Schema", "SQL"],
    bio: "Designs and maintains BoardPrep's database schemas, queries, and data integrity so user progress, content, and records stay fast and reliable.",
    photo: "/team/vaidik-portrait.webp",
    portfolio: "https://vaidikdevsen.vercel.app",
    x: 40,
    y: 20,
  },
  {
    n: 3,
    name: "Sourav Sarkar",
    role: "Project Manager",
    label: "Manager",
    mentor: true,
    tags: ["Manager", "Guidance", "Review"],
    bio: "Guides the BoardPrep team with technical direction, thorough reviews, and steady mentorship to keep the platform focused, polished, and student-ready.",
    photo: "/team/sourav-portrait.webp",
    portfolio: "/team/sourav-portfolio.pdf",
    x: 50,
    y: 48,
  },
  {
    n: 4,
    name: "Aditya Kumar",
    role: "Backend & Security Developer",
    label: "Backend",
    tags: ["Backend", "APIs", "Bugs & Security"],
    bio: "Architects BoardPrep's server logic and APIs while hunting down bugs and hardening security so every request stays fast, stable, and safe.",
    photo: "/team/aditya-portrait.webp",
    portfolio: "/team/aditya-portfolio.pdf",
    x: 62,
    y: 20,
  },
  {
    n: 5,
    name: "Pragyan Prakhar",
    role: "UI/UX & Feedback",
    label: "UI/UX Feedback",
    tags: ["UI/UX", "Feedback", "Usability"],
    bio: "Reviews BoardPrep's layouts, user flows, and visual polish, providing actionable UI/UX feedback so every screen feels intuitive for students.",
    photo: "/team/pragyan-portrait-2.webp",
    portfolio: "https://pragyan-prakhar.vercel.app",
    scale: 1.2,
    x: 76,
    y: 12,
  },
  {
    n: 6,
    name: "Virat Kumar",
    role: "Performance & UI Systems",
    label: "Performance & UI",
    tags: ["Performance", "UI / Motion", "Caching"],
    bio: "Optimizes site speed, caching systems, smooth motion, and cohesive dark-mode UI across BoardPrep so every dashboard feels instant on any device.",
    photo: "/team/virat-portrait.webp",
    portfolio: "https://virat-kumar.vercel.app/",
  },
];

/** First and last initial. */
export const initialsOf = (name: string) => {
  const parts = name.split(/\s+/).filter(Boolean);
  return `${parts[0]?.[0] ?? ""}${parts.length > 1 ? parts[parts.length - 1][0] : ""}`.toUpperCase();
};

/*
 * Wire geometry. Every horizontal size is a multiple of one card width (--w in team.css), so a badge's fraction t along
 * the wire never changes when the screen does. The knot height y(t) is therefore a constant: it is right in the server
 * HTML, needs no measuring, and cannot drift away from the drawn curve.
 */
export const WIRE_PATH = "M 0,18 Q 640,68 1280,18";
/** Straight ends that carry the rope on to the edges of screens wider than the rack. */
export const WIRE_TAILS = "M -1920,-132 L 0,18 M 1280,18 L 3200,-132";
export const wireY = (t: number) => (1 - t) ** 2 * 18 + 2 * (1 - t) * t * 68 + t ** 2 * 18;

/** Thread from the wire down to each clip, in card widths. Uneven on purpose. */
const THREADS = [0.14, 0.34, 0.2, 0.37, 0.17, 0.32];

/** The same curve as points, with extra sag added: what the rope looks like while someone pulls a card. */
export function WIRE_POINTS(sag: (t: number) => number) {
  let d = "";
  for (let i = 0; i <= 64; i++) {
    const t = i / 64;
    d += `${i ? "L" : "M"}${t * 1280} ${(wireY(t) + sag(t)).toFixed(2)}`;
  }
  return d;
}

export const RESTING_TILTS = [-3.5, 2.5, -1.2, 2.8, -2.4, 3.2] as const;
export const SCALES = PEOPLE.map((p) => (p.mentor ? 1.08 : 1));

/* Space before each badge. Pairs whose tilts swing them together at the bottom get more, pairs that lean apart get less. */
const GAPS = [0, 0.12, 0.05, 0.1, 0.05, 0.11];

function hang(from: number, to: number, margin: number) {
  let x = margin;
  const centres: number[] = [];
  for (let i = from; i < to; i++) {
    if (i > from) x += GAPS[i];
    centres.push(x + SCALES[i] / 2);
    x += SCALES[i];
  }
  const total = x + margin;
  const ts = centres.map((c) => c / total);
  return { total, ts, ys: ts.map(wireY) };
}

const all = hang(0, 6, 0.14); // desktop: one wire
const rowA = hang(0, 3, 0.14); // tablet: two wires of three
const rowB = hang(3, 6, 0.14);

/** Which badges share a rope, and where along it (0 to 1) each one hangs. */
export const ONE_ROW = [{ members: [0, 1, 2, 3, 4, 5], t: all.ts }];
export const TWO_ROWS = [
  { members: [0, 1, 2], t: rowA.ts },
  { members: [3, 4, 5], t: rowB.ts },
];

/** Wire lengths in card widths, read by team.css. */
export const TOTALS = { all: all.total, row: Math.max(rowA.total, rowB.total), rowA: rowA.total, rowB: rowB.total };

export const SLOTS = PEOPLE.map((_, i) => ({
  thread: THREADS[i],
  gap: GAPS[i],
  rowGap: i % 3 === 0 ? 0 : GAPS[i],
  y: all.ys[i],
  rowY: i < 3 ? rowA.ys[i] : rowB.ys[i - 3],
}));
