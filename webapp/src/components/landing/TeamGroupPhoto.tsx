"use client";

import { useEffect, useRef, useState } from "react";
import { initialsOf, PEOPLE, type TeamPerson } from "@/components/landing/teamData";

/*
 * The group photo with a name tag on each face. It stays off the page until there is a photo to show:
 * put team.jpg in public/team/ and set HAS_GROUP_PHOTO to true.
 *   /team?demo=1   previews the section with the example photo
 *   /team?place=1  click a face to read its x and y for teamData.ts
 */
const HAS_GROUP_PHOTO: boolean = false;

const ON_PHOTO = PEOPLE.filter((p) => p.x !== undefined && p.y !== undefined);
const DEMO_SPOTS: Record<number, [number, number]> = { 1: [27.5, 6.7], 2: [42.4, 22.7], 4: [59.8, 10.7], 5: [77, 19.6] };
const DEMO_PEOPLE: TeamPerson[] = ON_PHOTO.filter((p) => DEMO_SPOTS[p.n]).map((p) => ({
  ...p,
  x: DEMO_SPOTS[p.n][0],
  y: DEMO_SPOTS[p.n][1],
}));

type Props = { activeId: number | null; onActive: (n: number | null) => void };

export default function TeamGroupPhoto({ activeId, onActive }: Props) {
  const [edit, setEdit] = useState(false);
  const [demo, setDemo] = useState(false);
  const [picked, setPicked] = useState<{ x: number; y: number } | null>(null);
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setEdit(q.has("place"));
    setDemo(q.has("demo"));
  }, []);

  const photoSrc = demo ? "/team/example-team.jpg" : "/team/team.jpg";
  const shown = HAS_GROUP_PHOTO || edit || demo;

  useEffect(() => {
    const img = imgRef.current;
    setPhotoLoaded(Boolean(img?.complete && img.naturalWidth > 0));
  }, [photoSrc, shown]);

  if (!shown) return null;

  const onPhoto = demo ? DEMO_PEOPLE : ON_PHOTO;
  const showBadge = (n: number) => {
    onActive(n);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`badge-${n}`)?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "center",
      inline: "center",
    });
  };

  return (
    <section className="ly-group-sec" aria-labelledby="group-h">
      <div className="ly-wrap">
        <div className="ly-group-head">
          <div>
            <span className="ly-eyebrow">GROUP PHOTO</span>
            <h2 id="group-h">One team, one frame</h2>
          </div>
          <p>Hover or select any role tag on the photo to highlight that member&rsquo;s pass above.</p>
        </div>
        <div className="tm-showcase-shell">
        <div
          className={`tm-frame${edit ? " is-placing" : ""}`}
          onClick={(e) => {
            if (!edit) return;
            const r = e.currentTarget.getBoundingClientRect();
            setPicked({
              x: Math.round(((e.clientX - r.left) / r.width) * 1000) / 10,
              y: Math.round(((e.clientY - r.top) / r.height) * 1000) / 10,
            });
          }}
        >
          <div className={`tm-stage${photoLoaded ? " is-hidden" : ""}`} aria-hidden="true">
            <div className="tm-stage-grid" />
            <svg className="tm-stage-lines" viewBox="0 0 1000 420" preserveAspectRatio="none">
              <circle cx="500" cy="268" r="138" />
              <circle cx="500" cy="268" r="245" />
              <path d="M260 110 Q380 205 500 268" />
              <path d="M400 148 Q450 212 500 268" />
              <path d="M620 148 Q560 212 500 268" />
              <path d="M760 110 Q640 205 500 268" />
            </svg>
            {onPhoto.map((p) => {
              const isMentor = Boolean(p.mentor);
              return (
                <span
                  key={p.n}
                  className={`tm-node${isMentor ? " is-mentor" : ""}${activeId === p.n ? " is-active" : ""}`}
                  style={{ left: `${p.x}%`, top: `${(p.y ?? 0) + (isMentor ? 14 : 15)}%` }}
                >
                  {initialsOf(p.name)}
                </span>
              );
            })}
            {!demo && (
              <span className="tm-stage-caption">
                <span>Photo slot:</span>
                <code>public/team/team.jpg</code>
              </span>
            )}
          </div>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            className={`tm-photo-img${photoLoaded ? " is-loaded" : ""}`}
            src={photoSrc}
            alt="The BoardPrep team: the manager in front, four students behind"
            loading="lazy"
            decoding="async"
            onLoad={() => setPhotoLoaded(true)}
            onError={() => setPhotoLoaded(false)}
          />

          {photoLoaded && <div className="tm-vignette" aria-hidden="true" />}

          {onPhoto.map((p) => {
            const num = String(p.n).padStart(2, "0");
            const isMentor = Boolean(p.mentor);
            const isActive = activeId === p.n;
            return (
              <button
                key={p.n}
                type="button"
                className={`tm-pill${isMentor ? " is-mentor" : ""}${isActive ? " is-active" : ""}`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                onMouseEnter={() => {
                  onActive(p.n);
                }}
                onMouseLeave={() => onActive(null)}
                onFocus={() => onActive(p.n)}
                onBlur={() => onActive(null)}
                onClick={(e) => {
                  if (edit) return;
                  e.stopPropagation();
                  showBadge(p.n);
                }}
                aria-label={`${num} ${p.label}: ${p.name}. Highlight badge above.`}
              >
                <em>{num}</em>
                <span>{p.label}</span>
              </button>
            );
          })}

          {edit && picked && (
            <div className="tm-readout" role="status" aria-live="polite">
              x: {picked.x} , y: {picked.y}
            </div>
          )}
        </div>
        </div>
      </div>
    </section>
  );
}
