"use client";

import { createPortal } from "react-dom";
import { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { motion, useMotionValue, useReducedMotionConfig, useSpring, useTransform } from "motion/react";
import type { LanyardPhysics } from "@/components/landing/lanyardPhysics";
import TeamOwl, { tileOf } from "@/components/landing/TeamOwl";
import { RESTING_TILTS, SCALES, SLOTS, type TeamPerson } from "@/components/landing/teamData";

const DROP = { type: "spring", stiffness: 120, damping: 14 } as const;
const FLIP = { type: "spring", stiffness: 150, damping: 19 } as const;
const FOLLOW = { stiffness: 220, damping: 24, mass: 0.5 };
const MAX_TILT = 6; // degrees of 3D tilt under the pointer
const MAX_LEAN = 0.075; // radians the pass leans away from the pointer
const DRAG_PX = 6; // less than this is a click
const HOLD_MS = 170; // on touch, hold this long to pick a pass up; a quicker swipe scrolls

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

type Props = { person: TeamPerson; index: number; highlighted: boolean; physics: LanyardPhysics };

/*
 * One ID pass on its thread. Grab it and it follows the pointer on an elastic lanyard; let go and it swings and bounces
 * (lanyardPhysics.ts moves the thread, the card and the rope). Hovering or tapping flips it.
 * A fixed, invisible button covers the card's resting place and takes every pointer and key event, so a card that is
 * swinging or turning edge-on never slips out from under the pointer and flickers.
 * Pointer moves never render React; it renders on enter, leave, focus, click, grab and release.
 */
function LanyardBadge({ person, index, highlighted, physics }: Props) {
  const [raised, setRaised] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [held, setHeld] = useState(false);
  const [folio, setFolio] = useState(false);
  const [folioOk, setFolioOk] = useState(true);
  const folioBtn = useRef<HTMLSpanElement>(null);
  const box = useRef<DOMRect | null>(null);
  const hit = useRef<HTMLButtonElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const thread = useRef<SVGPathElement>(null);
  const press = useRef({ id: -1, x: 0, y: 0, timer: 0, grabbed: false, dragged: false });
  const still = useReducedMotionConfig();

  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, FOLLOW);
  const sy = useSpring(py, FOLLOW);
  const rotateX = useTransform(sy, [-0.5, 0.5], [MAX_TILT, -MAX_TILT]);
  const rotateY = useTransform(sx, [-0.5, 0.5], [-MAX_TILT, MAX_TILT]);
  const foilX = useTransform(sx, [-0.5, 0.5], ["-20%", "20%"]);
  const foilBackX = useTransform(sx, [-0.5, 0.5], ["20%", "-20%"]); // the back face is mirrored
  const foilY = useTransform(sy, [-0.5, 0.5], ["-16%", "16%"]);

  const up = raised || held || highlighted;
  const slot = SLOTS[index];
  const tilt = RESTING_TILTS[index];
  const photo = person.photo && !photoFailed ? person.photo : null;
  const num = String(person.n).padStart(2, "0");
  const bioId = `badge-bio-${person.n}`;

  useEffect(() => {
    if (!place.current || !body.current || !thread.current) return;
    return physics.add(index, { place: place.current, body: body.current, thread: thread.current });
  }, [physics, index]);

  /* Once a finger has picked the pass up, its moves must not scroll the page. React's own touch handlers cannot stop that. */
  useEffect(() => {
    const el = hit.current;
    if (!el) return;
    const onTouchMove = (e: TouchEvent) => {
      if (press.current.grabbed && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    const p = press.current;
    return () => {
      el.removeEventListener("touchmove", onTouchMove);
      window.clearTimeout(p.timer);
    };
  }, []);

  const settle = () => {
    px.set(0);
    py.set(0);
    physics.lean(index, 0);
  };
  const track = (e: PointerEvent) => {
    const r = box.current;
    if (!r || still || e.pointerType !== "mouse") return;
    const x = clamp((e.clientX - r.left) / r.width - 0.5, 0.5);
    px.set(x);
    py.set(clamp((e.clientY - r.top) / r.height - 0.5, 0.5));
    physics.lean(index, x * 2 * MAX_LEAN);
  };

  const grab = () => {
    const p = press.current;
    p.grabbed = true;
    setHeld(true);
    settle();
    physics.grab(index, p.x, p.y);
  };
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    p.dragged = false;
    if (still || e.button !== 0 || p.id !== -1) return;
    Object.assign(p, { id: e.pointerId, x: e.clientX, y: e.clientY, grabbed: false });
    if (e.pointerType === "mouse") {
      e.currentTarget.setPointerCapture(e.pointerId);
      grab();
    } else {
      p.timer = window.setTimeout(() => {
        p.dragged = true; // a hold is not a tap, even if the finger never moves
        navigator.vibrate?.(8);
        grab();
      }, HOLD_MS);
    }
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (e.pointerId !== p.id) return track(e);
    const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_PX;
    if (p.grabbed) {
      if (far) p.dragged = true;
      physics.move(index, e.clientX, e.clientY);
    } else if (far) {
      window.clearTimeout(p.timer); // a swipe: leave it to the page
    }
  };
  const onPointerEnd = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (e.pointerId !== p.id) return;
    window.clearTimeout(p.timer);
    if (p.grabbed) physics.release(index);
    p.id = -1;
    p.grabbed = false;
    setHeld(false);
  };

  const openFolio = () => {
    // a website opens in its own tab; only files show in the popup
    if (/^https?:/.test(person.portfolio!)) return void window.open(person.portfolio, "_blank", "noopener,noreferrer");
    setFolio(true);
    setFolioOk(true);
    fetch(person.portfolio!, { method: "HEAD" }).then((r) => setFolioOk(r.ok), () => setFolioOk(false)); // no file yet: say so, not a 404 page
  };
  const hitsFolio = (x: number, y: number) => {
    const r = folioBtn.current?.getBoundingClientRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  const face = (uid: string) =>
    photo ? (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img src={photo} alt="" style={person.zoom ? { transform: `scale(${person.zoom})`, transformOrigin: "48% 22%" } : undefined} draggable={false} loading="lazy" decoding="async" onError={() => setPhotoFailed(true)} />
    ) : (
      <TeamOwl n={person.n} uid={uid} />
    );

  const style = {
    "--s": SCALES[index],
    "--gap": slot.gap,
    "--row-gap": slot.rowGap,
    "--thread": slot.thread,
    "--tilt": `${tilt}deg`,
    "--y": `${slot.y.toFixed(2)}px`,
    "--row-y": `${slot.rowY.toFixed(2)}px`,
    "--tile": tileOf(person.n),
    "--i": index,
  } as CSSProperties;

  return (
    <li
      id={`badge-${person.n}`}
      className={`ly-slot${person.mentor ? " is-mentor" : ""}${up ? " is-up" : ""}${up || flipped ? " is-lit" : ""}`}
      style={style}
    >
      <div className="ly-place" ref={place}>
        <button
          type="button"
          ref={hit}
          className={`ly-hit${held ? " is-held" : ""}`}
          aria-pressed={flipped}
          aria-label={`${person.name}, ${person.role}. Flip badge`}
          aria-describedby={bioId}
          onClick={(e) => {
            if (press.current.dragged) press.current.dragged = false; // the end of a drag, not a click
            else if (flipped && person.portfolio && hitsFolio(e.clientX, e.clientY)) openFolio(); // the invisible button covers the card, so find the Portfolio button by position
            else setFlipped((f) => !f);
          }}
          onPointerEnter={(e) => {
            if (e.pointerType !== "mouse") return;
            box.current = e.currentTarget.getBoundingClientRect();
            setRaised(true);
            setFlipped(true);
            if (!still) physics.knock(index, e.movementX);
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
          onContextMenu={(e) => press.current.id !== -1 && e.preventDefault()}
          onPointerLeave={(e) => {
            setRaised(false);
            if (e.pointerType !== "mouse") return;
            settle();
            setFlipped(false);
            if (!still) physics.knock(index, e.movementX);
          }}
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && setRaised(true)}
          onBlur={() => setRaised(false)}
        />
        <motion.div
          className="ly-hang"
          initial={{ opacity: 0, y: -34, rotate: tilt * 2.4 }}
          animate={{ opacity: 1, y: 0, rotate: 0 }}
          transition={{ ...DROP, delay: index * 0.07 }}
          aria-hidden="true"
        >
            <div className="ly-hang ly-sway">
              <span className="ly-thread" />
              <svg className="ly-thread-live"><path ref={thread} /></svg>
              <div className="ly-hang ly-body" ref={body}>
                <motion.div
                  className="ly-hang"
                  initial={{ rotate: tilt }}
                  animate={{ rotate: up ? 0 : tilt, scale: up ? 1.03 : 1 }}
                  transition={DROP}
                >
                  <div className="ly-pass">
                    <span className="ly-aura" />
                    <motion.div className="ly-tilt" style={{ rotateX, rotateY }}>
                      <motion.div
                        className="ly-flipper"
                        initial={false}
                        animate={{ rotateY: flipped ? 180 : 0 }}
                        transition={FLIP}
                      >
                        <div className="ly-face ly-front">
                          <span className="ly-foil"><motion.i style={{ x: foilX, y: foilY }} /></span>
                          <div className="ly-meta">
                            <span>Profile · BoardPrep</span>
                            {person.mentor ? (
                              <span className="ly-meta-mentor"><i />Manager</span>
                            ) : (
                              <span>#{num}</span>
                            )}
                          </div>
                          <div className="ly-portrait">{face("a")}</div>
                          <div className="ly-id">
                            <b>{person.name}</b>
                            <span>{person.role}</span>
                          </div>
                          <div className="ly-view">
                            <span>View profile</span>
                            <i><svg viewBox="0 0 16 16"><path d="M5 11l6-6M6 5h5v5" /></svg></i>
                          </div>
                        </div>

                        <div className="ly-face ly-back">
                          <span className="ly-foil"><motion.i style={{ x: foilBackX, y: foilY }} /></span>
                          <div className="ly-meta">
                            <span>{person.mentor ? "Profile / Manager" : `Profile / ${num}`}</span>
                            <svg viewBox="0 0 16 16"><path d="M6 3L3 6l3 3M3 6h6.500a3.500 3.500 0 0 1 0 7H7" /></svg>
                          </div>
                          <div className="ly-back-head">
                            <span className="ly-avatar">{face("b")}</span>
                            <div>
                              <b>{person.name}</b>
                              <span>{person.role}</span>
                            </div>
                          </div>
                          <p className={`ly-bio${person.bio ? "" : " is-empty"}`} id={bioId}>
                            {person.bio ?? "Bio coming soon."}
                          </p>
                          <div className="ly-focus">
                            <small>Focus areas</small>
                            {person.tags.map((t) => <span key={t}>{t}</span>)}
                          </div>
                          <div className="ly-back-foot">
                            <span>{person.founding ? "Founding Member" : "BoardPrep Team"}</span>
                            {person.portfolio && <span className="ly-folio" ref={folioBtn}>Portfolio</span>}
                          </div>
                        </div>
                      </motion.div>
                    </motion.div>
                  </div>
                  <svg className="ly-clip" viewBox="0 0 18 16">
                    <path className="ly-clip-ring" d="M4.500 10V6.500a4.500 4.500 0 0 1 9 0V10" />
                    <rect className="ly-clip-bar" x="1" y="9.500" width="16" height="5.500" rx="1.800" />
                    <circle className="ly-clip-pin" cx="9" cy="7" r="1.300" />
                  </svg>
                </motion.div>
              </div>
            </div>
        </motion.div>
        <span className="ly-knot" aria-hidden="true" />
      </div>
      {folio && person.portfolio && createPortal(
        <div className="ly-modal" role="dialog" aria-modal="true" aria-label={`${person.name} portfolio`} onClick={() => setFolio(false)}>
          <div className="ly-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="ly-modal-bar">
              <b>{person.name} · Portfolio</b>
              {folioOk && <a href={person.portfolio} download>Download</a>}
              <button type="button" onClick={() => setFolio(false)} aria-label="Close">×</button>
            </div>
            {folioOk ? <iframe src={person.portfolio} title={`${person.name} portfolio`} /> : <p className="ly-modal-empty">Portfolio coming soon.</p>}
          </div>
        </div>,
        document.body,
      )}
    </li>
  );
}

export default memo(LanyardBadge);
