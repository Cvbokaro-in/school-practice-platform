import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import "@/styles/arc.css";
import Icon from "@/components/Icon";
import Logo from "@/components/Logo";
import ArcFx from "@/components/landing/ArcFx";
import ArcHeader from "@/components/landing/ArcHeader";
import ArcBlocks from "@/components/landing/ArcBlocks";
import LandingThemeToggle from "@/components/landing/LandingThemeToggle";
import ShotViewer from "@/components/landing/ShotViewer";
import HomeLink from "@/components/landing/HomeLink";
import PresencePing from "@/components/landing/PresencePing";
import LandingHeart from "@/components/landing/LandingHeart";

// Cloudflare keeps this page for as long as this says (cache rule "use cache-control header"), so a deploy shows within 2 minutes.
export const revalidate = 120;

const SCHOOL = "Chinmaya Vidyalaya, Bokaro Steel City";

export const metadata: Metadata = {
  description:
    "Built for CVians at Chinmaya Vidyalaya, Bokaro Steel City: CBSE previous-year papers, timed mock tests and revision for Class 10 and 12.",
};

const features = [
  {
    title: "Real CBSE papers",
    desc: "Previous-year papers for Class 10 and 12, organised by year and subject, ready on any phone.",
    img: "pyqs",
    w: 1200,
    h: 750,
    alt: "BoardPrep Previous-year papers screen showing CBSE year folders, the 2023 subjects and Class 10 papers",
    tag: "PYQs",
  },
  {
    title: "Timed mock tests",
    desc: "Full papers under exam conditions with a live countdown timer, marked the moment you submit.",
    img: "mock-test",
    w: 1200,
    h: 750,
    alt: "BoardPrep Mock tests screen with subject folders and the Science tests, each showing questions, marks and time",
    tag: "Exam mode",
  },
  {
    title: "Ask the AI tutor",
    desc: "Stuck on a concept or numerical? Type it, or send a photo or PDF of the page, and get a step-by-step explanation.",
    img: "ai-tutor",
    w: 1517,
    h: 948,
    alt: "BoardPrep Ask AI tutor panel open over the Previous-year papers page, with a glowing particle orb and prompt bar",
    tag: "AI tutor",
  },
  {
    title: "Doubts, answered by teachers",
    desc: "Pick your subject, post where you got stuck, and your teacher replies right there, so nothing gets lost.",
    img: "doubts",
    w: 1200,
    h: 750,
    alt: "BoardPrep Doubts screen with subject selector pills and doubt submission form",
    tag: "Teacher Q&A",
  },
];

const steps = [
  { n: "1", h: "Teachers publish", p: "A mock test, a revision sheet or the question of the day, for a class, in minutes. AI can draft questions from a photo or PDF." },
  { n: "2", h: "CVians practise", p: "Real papers and timed tests on any phone, with a daily streak and a class rank that reward showing up." },
  { n: "3", h: "The school sees progress", p: "Class averages, active students and weak chapters, as they happen." },
];

const chai = [
  { h: "Simple", p: "One menu and nothing to work out. A student opens it and knows where to start." },
  { h: "Always open", p: "Papers and tests wait for the student, on any evening or holiday before the exam." },
  { h: "Within everyone\u2019s reach", p: "It runs on the phone or laptop a student already has. Nothing to install." },
];

/* A clay kulhad of chai: steam rises, the chai shimmers, and the cup bobs gently. Still for reduced motion. */
function Kulhad() {
  return (
    <svg className="kulhad" viewBox="0 0 220 240" aria-hidden="true">
      <defs>
        <linearGradient id="kl-clay" x1="0" x2="1">
          <stop offset="0" stopColor="#8f3b22" />
          <stop offset="0.45" stopColor="#c4643d" />
          <stop offset="0.7" stopColor="#b2532f" />
          <stop offset="1" stopColor="#7a311b" />
        </linearGradient>
        <radialGradient id="kl-chai" cx="0.45" cy="0.4" r="0.7">
          <stop offset="0" stopColor="#e3a467" />
          <stop offset="1" stopColor="#a9652f" />
        </radialGradient>
        <radialGradient id="kl-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="rgba(234,90,21,0.45)" />
          <stop offset="1" stopColor="rgba(234,90,21,0)" />
        </radialGradient>
      </defs>
      <ellipse className="kl-glow" cx="110" cy="150" rx="105" ry="80" fill="url(#kl-glow)" />
      <g className="kl-steam">
        <path className="s1" d="M86 78c-12-14 12-22 0-38s10-24 2-36" />
        <path className="s2" d="M110 74c-12-14 12-22 0-38s10-24 2-36" />
        <path className="s3" d="M134 78c-12-14 12-22 0-38s10-24 2-36" />
      </g>
      <g className="kl-cup">
        <ellipse cx="110" cy="214" rx="58" ry="9" fill="rgba(0,0,0,0.45)" />
        <path d="M52 96 L70 204 Q110 216 150 204 L168 96 Z" fill="url(#kl-clay)" />
        <path d="M58 132 Q110 142 162 132 L160 142 Q110 152 60 142 Z" fill="rgba(0,0,0,0.18)" />
        <path d="M66 176 Q110 184 154 176" stroke="rgba(255,220,190,0.18)" strokeWidth="2" fill="none" />
        <path d="M74 104 L84 196" stroke="rgba(255,230,210,0.22)" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="110" cy="96" rx="58" ry="13" fill="#9a4426" />
        <ellipse className="kl-chai" cx="110" cy="97" rx="50" ry="9.5" fill="url(#kl-chai)" />
        <ellipse className="kl-foam" cx="98" cy="95" rx="16" ry="3" fill="rgba(255,240,220,0.45)" />
      </g>
    </svg>
  );
}

/* A picture that opens in the full-screen preview (ShotViewer). Each image inside carries its original file in data-full. */
function Shot({ title, className = "", children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`arc-shot ${className}`}
      data-shot={title}
      title="Click to expand preview"
      aria-label={`Expand ${title} preview`}
      aria-haspopup="dialog"
    >
      {children}
    </button>
  );
}

const shotHint = (
  <span className="arc-shot-hint" aria-hidden="true">
    <Icon name="expand" size={15} />
    <span className="arc-shot-hint-label">Click to expand</span>
  </span>
);

export default function HomePage() {
  return (
    <main className="arc">
      <ArcFx />
      <PresencePing />
      <ArcHeader />

      {/* hero */}
      <section id="top" className="arc-hero" aria-labelledby="hero-h">
        <div className="arc-grid" aria-hidden="true" />
        <ArcBlocks />
        <div className="arc-wrap arc-hero-in">
          <a className="arc-badge" href="#ai-tutor">
            <em>New</em>
            <span>Ask the AI tutor with a photo or PDF</span>
            <Icon name="chevron" size={14} />
          </a>
          <h1 id="hero-h">Get ready for your board exam</h1>
          <p className="arc-lead">
            BoardPrep is one platform where CVians in Class 10 and 12 practise real CBSE papers every day, teachers publish
            tests in minutes, and school leaders see where every class stands.
          </p>
          <div className="arc-cta">
            <HomeLink className="arc-pill big" label="Get started" />
            <a className="arc-ghost" href="#how">See how it works</a>
          </div>
        </div>

        <figure className="arc-app arc-wrap" aria-label="BoardPrep student study dashboard">
          <div className="arc-app-shot">
            <Shot title="Student dashboard">
              {(["dark", "light"] as const).map((t) => (
                <Image
                  key={`phone-${t}`}
                  className={`shot-${t} for-phone`}
                  src={`/landing/dashboard-phone-${t}-v3.webp`}
                  data-full={`/landing/dashboard-phone-${t}-v3.webp`}
                  width={780}
                  height={1240}
                  quality={90}
                  fetchPriority="high"
                  sizes="300px"
                  alt="BoardPrep student dashboard on a phone, with Question of the Day and practice cards"
                />
              ))}
              {(["dark", "light"] as const).map((t) => (
                <Image
                  key={t}
                  className={`shot-${t} for-desktop`}
                  src={`/landing/dashboard-preview-${t}-v3.webp`}
                  data-full={`/landing/dashboard-preview-${t}-v3.webp`}
                  width={1890}
                  height={945}
                  quality={90}
                  fetchPriority="high"
                  sizes="(max-width: 960px) 100vw, 1150px"
                  alt="BoardPrep student dashboard showing Question of the Day, practice cards, and Ask AI"
                />
              ))}
              {shotHint}
            </Shot>
          </div>
        </figure>
      </section>

      {/* features */}
      <section id="features" className="arc-sec" aria-labelledby="feat-h">
        <div className="arc-wrap">
          <div className="arc-head" data-arc>
            <h2 id="feat-h">The core of BoardPrep</h2>
            <p>Four things, done simply.</p>
          </div>
          <div className="arc-bento">
            {features.map((f) => (
              <article key={f.title} id={f.img} className="arc-card" data-arc>
                <div className="arc-viz shot">
                  <Shot title={f.title}>
                    {(["dark", "light"] as const).map((t) => (
                      <Image
                        key={t}
                        className={`shot-${t}`}
                        src={`/landing/${f.img}-preview-${t}-v3.webp`}
                        data-full={`/landing/${f.img}-preview-${t}-v3.webp`}
                        width={f.w}
                        height={f.h}
                        quality={90}
                        sizes="(max-width: 960px) 100vw, 640px"
                        alt={f.alt}
                      />
                    ))}
                    {shotHint}
                  </Shot>
                </div>
                <div className="arc-card-foot">
                  <div>
                    <span className="arc-card-tag">{f.tag}</span>
                    <h3>{f.title}</h3>
                    <p>{f.desc}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="arc-sec" aria-labelledby="how-h">
        <div className="arc-wrap">
          <div className="arc-head" data-arc>
            <h2 id="how-h">How it works</h2>
          </div>
          <ol className="arc-steps3">
            {steps.map((s) => (
              <li key={s.n} data-arc>
                <div className="arc-step-card">
                  <span className="arc-num">{s.n}</span>
                  <h3>{s.h}</h3>
                  <p>{s.p}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* the chai pitch */}
      <section id="chai" className="arc-sec" aria-labelledby="chai-h">
        <div className="arc-wrap">
          <div className="arc-chai" data-arc>
            <div className="arc-chai-text">
              <span className="arc-num">Our pitch</span>
              <h2 id="chai-h">The chai stall of board-exam practice</h2>
              <p>
                Think of the chai stall at the corner of your street. No appointment, no membership, no manual. You walk up,
                get what you came for, and carry on with your day. Board-exam practice should feel the same.
              </p>
              <ul>
                {chai.map((q) => (
                  <li key={q.h}><b>{q.h}</b><span>{q.p}</span></li>
                ))}
              </ul>
            </div>
            <Kulhad />
          </div>
        </div>
      </section>

      {/* proof: it is running at our school */}
      <section id="school" className="arc-sec" aria-labelledby="school-h">
        <div className="arc-wrap">
          <div className="arc-school-card" data-arc>
            <Shot title="Chinmaya Vidyalaya crest" className="is-crest">
              <Image src="/chinmaya-crest.webp" data-full="/chinmaya-crest.webp" width={560} height={960} sizes="(max-width: 700px) 72px, 100px" alt="Chinmaya Vidyalaya crest" />
            </Shot>
            <div>
              <h2 id="school-h">Already in use at {SCHOOL}</h2>
              <p>Class 10 and 12 students and teachers sign in with their school email and registration number or Employee ID.</p>
              <p>Made by CVians, for CVians, right here in Bokaro.</p>
              <p className="arc-school-server">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="3.5" width="18" height="7" rx="2" />
                  <rect x="3" y="13.5" width="18" height="7" rx="2" />
                  <path d="M7 7h.01M7 17h.01M11 7h6M11 17h6" />
                </svg>
                <span>Runs on our own indigenous server, set up by the developer team.</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* closing call to action */}
      <section className="arc-wrap arc-end" aria-label="Get started">
        <div className="arc-cta-card" data-arc>
          <h2>Want to see it working?</h2>
          <p>BoardPrep is free for the school&rsquo;s students and teachers.</p>
          <div className="arc-cta center">
            <HomeLink className="arc-pill big white" />
            <Link className="arc-ghost" href="/team">Meet the team</Link>
          </div>
        </div>
      </section>

      {/* phones: sits here, after the last section. Wider screens: pinned to the top right corner (arc.css) */}
      <LandingHeart />

      <footer className="arc-foot">
        <div className="arc-wrap arc-foot-in">
          <div className="arc-foot-brand">
            <div className="arc-foot-logo">
              <span aria-hidden="true"><Logo words={false} /></span>
              <b>BoardPrep</b>
            </div>
            <p>Board exam practice for Class 10 and Class 12.</p>
          </div>
          <nav aria-label="Footer">
            <div><h4>Product</h4><a href="#features">Features</a><a href="#how">How it works</a></div>
            <div><h4>School</h4><a href="#school">Our school</a><Link href="/team">Team</Link></div>
            <div><h4>Legal</h4><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link></div>
            <div><h4>Account</h4><Link href="/login">Log in</Link></div>
          </nav>
        </div>
        <div className="arc-wrap arc-copy">© 2026 BoardPrep by CVians, {SCHOOL}.</div>
      </footer>

      <LandingThemeToggle />
      <ShotViewer />
    </main>
  );
}