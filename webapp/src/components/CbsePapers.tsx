"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Icon from "@/components/Icon";
import OfferFrame from "@/components/OfferFrame";
import ClassNote from "@/components/ClassNote";
import { useClassLevel } from "@/lib/useClassLevel";
import { SUBJECTS_BY_CLASS } from "@/lib/subjects";
import type { Paper } from "@/lib/papers";

const CardDoodle = dynamic(() => import("@/components/CardDoodle"), { ssr: false });

/** CBSE papers arranged as one card per subject of the student's class; a card opens that subject's papers, newest year first. */
export default function CbsePapers({ papers }: { papers: Paper[] }) {
  const router = useRouter();
  const [classLevel] = useClassLevel();
  const mine = papers.filter((p) => p.classLevel === classLevel);
  const subjects = SUBJECTS_BY_CLASS[classLevel].map((s) => ({ ...s, count: mine.filter((p) => p.subjectSlug === s.slug).length }));
  const [picked, setPicked] = useState<string | null>(null);
  const active = picked ?? subjects.find((s) => s.count > 0)?.slug ?? null;
  const shown = mine.filter((p) => p.subjectSlug === active).sort((a, b) => b.year - a.year);

  return (
    <div className="stack sd-home" style={{ gap: "1.5rem" }}>
      <div>
        <p style={{ margin: 0 }}><Link href="/student/pyqs">← Previous-year papers</Link></p>
        <h1 style={{ fontSize: "1.8rem" }}>CBSE PYQ</h1>
        <p style={{ margin: 0 }}>Original CBSE board papers. Pick a subject.</p>
        <ClassNote classLevel={classLevel} />
      </div>

      <div className="sd-offers three">
        {subjects.map((s) => (
          <OfferFrame key={s.slug}>
            <button
              type="button"
              disabled={s.count === 0}
              onClick={() => setPicked(s.slug)}
              className="offer tinted a-blue has-doodle"
              aria-pressed={s.slug === active}
              style={{ textAlign: "left", width: "100%", height: "100%", opacity: s.count === 0 ? 0.55 : 1 }}
            >
              <CardDoodle name="book" />
              <span className="offer-ico">
                <Icon name="book" />
              </span>
              <span>
                <strong>{s.name}</strong>
                <small>{s.count ? `${s.count} ${s.count === 1 ? "paper" : "papers"}` : "Not added yet"}</small>
              </span>
              <span className="chev">
                <Icon name="chevron" size={18} />
              </span>
            </button>
          </OfferFrame>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="card"><h3>No papers yet</h3><p className="muted">No CBSE papers have been added for this class yet.</p></div>
      ) : (
        <ul className="stack" style={{ gap: "0.75rem", listStyle: "none", padding: 0 }}>
          {shown.map((p) => (
            <li key={p.id} className="card row-between" style={{ alignItems: "center" }}>
              <div>
                <h3 style={{ margin: "0 0 0.25rem 0", fontSize: "1.05rem" }}>{p.title}</h3>
                <span className="muted" style={{ fontSize: "0.85rem" }}><span className="tag">CBSE</span> Class {p.classLevel} • {p.year} • {p.subject}</span>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => router.push(`/student/pyqs/view?id=${p.id}`)}>Open paper</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
