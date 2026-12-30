"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ClassNote from "@/components/ClassNote";
import { useClassLevel } from "@/lib/useClassLevel";
import { fetchPracticePapers, type PracticePaper } from "@/lib/practicePyq";

export default function PracticePyqList() {
  const [classLevel] = useClassLevel();
  const [papers, setPapers] = useState<PracticePaper[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    fetchPracticePapers().then(setPapers, (e: unknown) => setError(e instanceof Error ? e.message : "Could not load the papers."));
  }, [reload]);

  const mine = (papers ?? []).filter((p) => p.classLevel === classLevel);
  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <div>
        <p style={{ margin: 0 }}><Link href="/student/pyqs">← Previous-year papers</Link></p>
        <h1 style={{ fontSize: "1.8rem" }}>PRACTISE PYQ</h1>
        <p style={{ margin: 0 }}>Papers added by your teachers. Answer the whole paper, hand it in once and the AI marks every question.</p>
        <ClassNote classLevel={classLevel} />
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}{" "}
          <button type="button" className="btn btn-ghost small" onClick={() => { setError(""); setReload((n) => n + 1); }}>Try again</button>
        </p>
      )}
      {papers === null ? (
        !error && <div className="skeleton" style={{ height: 160 }} aria-busy="true" />
      ) : mine.length === 0 ? (
        <div className="card"><h3>No practice papers yet</h3><p className="muted">Your teachers have not added any for Class {classLevel}. Check back soon.</p></div>
      ) : (
        <ul className="stack" style={{ gap: "0.75rem", listStyle: "none", padding: 0 }}>
          {mine.map((p) => (
            <li key={p.id} className="card row-between" style={{ alignItems: "center" }}>
              <div>
                <h3 style={{ margin: "0 0 0.25rem 0", fontSize: "1.05rem" }}>{p.title}</h3>
                <span className="muted" style={{ fontSize: "0.85rem" }}><span className="tag">Practice</span> {p.subject} • {p.year} • {p.questionCount} questions</span>
              </div>
              <Link href={`/student/pyqs/practice/${p.id}`} className="btn btn-primary">Start</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
