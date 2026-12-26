"use client";

import { useRouter } from "next/navigation";
import FolderRail, { type RailFolder } from "@/components/FolderRail";
import { testMarks } from "@/data/contentMeta";
import { count } from "@/lib/format";
import type { Attempt, Subject, Test } from "@/lib/types";

/* One folder per subject. Tap it and that subject's mock tests open below; tap a test to start it. */
export default function MockFolders({ tests, subjects, attempts, counting }: { tests: Test[]; subjects: Subject[]; attempts: Attempt[] | null; counting?: boolean }) {
  const router = useRouter();
  const bySubject = new Map<string, Test[]>();
  for (const t of tests) bySubject.set(t.subjectId, [...(bySubject.get(t.subjectId) ?? []), t]);
  const subjectNames = new Map(subjects.map((subject) => [subject.id, subject.name]));

  const folders: RailFolder[] = [...bySubject.entries()].map(([subjectId, list]) => ({
    id: subjectId,
    label: subjectNames.get(subjectId) ?? list[0]?.subjectName ?? subjectId,
    sub: counting ? "Loading tests…" : count(list.length, "test"),
    entries: list.map((t) => {
      const last = attempts?.find((a) => a.testId === t.id);
      return {
        key: t.id,
        label: t.title,
        sub: `${count(t.questionIds.length, "question")}, ${count(testMarks(t), "mark")}, ${t.durationMinutes} min${last ? `. Last: ${last.result.percentage}%` : ""}`,
        value: t.id,
      };
    }),
  }));

  return <FolderRail folders={folders} hint="Tap a subject folder, then tap a test to start it." onPick={(_f, entry) => router.push(`/student/tests/${entry.value}`)} />;
}
