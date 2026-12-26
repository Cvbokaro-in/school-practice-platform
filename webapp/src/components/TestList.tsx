"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "@/components/session";
import CardDoodle from "@/components/CardDoodle";
import ClassNote from "@/components/ClassNote";
import MockFolders from "@/components/MockFolders";
import { useClassLevel } from "@/lib/useClassLevel";
import { loadAttempts } from "@/lib/store";
import { subjectById, testMarks } from "@/data/contentMeta";
import { fetchMocks, getInitialMocks } from "@/lib/mocks";
import { count } from "@/lib/format";
import type { Attempt, Subject, Test } from "@/lib/types";

export default function TestList({ type }: { type: "mock" | "revision" }) {
  const session = useSession();
  const [classLevel] = useClassLevel();
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [list, setList] = useState<Test[]>(() => getInitialMocks({ classLevel, type }));
  const [subjectState, setSubjectState] = useState<{
    classLevel: 10 | 12;
    subjects: Subject[];
  } | null>(null);
  const subjectCatalog = subjectState?.classLevel === classLevel ? subjectState.subjects : [];
  /** The class whose full list has arrived. Until then `list` may hold only a sample, so its counts are not shown. */
  const [readyFor, setReadyFor] = useState<number | null>(null);

  useEffect(() => {
    setAttempts(loadAttempts(session.userId));
  }, [session.userId]);

  useEffect(() => {
    let active = true;
    setList(getInitialMocks({ classLevel, type }));
    const applyData = (synced: { tests: Test[]; subjects: Subject[] }) => {
      if (!active) return;
      setSubjectState({
        classLevel,
        subjects: synced.subjects.filter((subject) => subject.classLevel === classLevel),
      });
      if (synced.tests.length > 0) setList(synced.tests);
    };
    fetchMocks({ classLevel, type }, (synced) => {
      applyData(synced);
    })
      .then(applyData)
      .catch(() => {
        // Initial mocks are already shown
      })
      .finally(() => {
        if (active) setReadyFor(classLevel);
      });
    return () => {
      active = false;
    };
  }, [classLevel, type]);

  const noun = type === "mock" ? "Mock tests" : "Revision tests";

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: "1.8rem" }}>{noun}</h1>
          <p style={{ margin: 0 }}>
            {type === "mock"
              ? "Full timed papers. Take one in one sitting, like the real exam."
              : "Short tests on a single chapter. Good for a quick check."}
          </p>
          <ClassNote classLevel={classLevel} />
        </div>
      </div>

      {list.length === 0 ? (
        <div className="card">
          <h3>No {noun.toLowerCase()} for Class {classLevel} yet</h3>
          <p className="muted">New tests will appear here once they are added.</p>
        </div>
      ) : type === "mock" ? (
        <>
          <MockFolders tests={list} subjects={subjectCatalog} attempts={attempts} counting={readyFor !== classLevel} />
        </>
      ) : (
        <ul className="grid2">
          {list.map((t) => {
            const last = attempts?.find((a) => a.testId === t.id);
            return (
              <li key={t.id} className={`card tinted has-doodle a-sand`}>
                <CardDoodle name="bulb" />
                <p className="label">
                  Class {t.classLevel}, {t.subjectName ?? subjectById(t.subjectId)?.name}
                </p>
                <h3>{t.title}</h3>
                <p className="muted">
                  {count(t.questionIds?.length ?? 0, "question")}, {count(t.totalMarks ?? testMarks(t), "mark")}, {t.durationMinutes} minutes
                </p>
                {last && (
                  <p className="muted">
                    Last score: {last.result.earned} of {last.result.total} ({last.result.percentage}%)
                  </p>
                )}
                <Link href={`/student/tests/${t.id}`} className="btn btn-primary" style={{ marginTop: "0.5rem" }}>
                  {last ? "Try again" : "Start test"}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}