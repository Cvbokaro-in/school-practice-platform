"use client";

import { useRouter } from "next/navigation";
import FolderRail, { type RailFolder } from "@/components/FolderRail";
import { subjectById, testMarks } from "@/data/contentMeta";
import { count } from "@/lib/format";
import type { Attempt, Test } from "@/lib/types";

/* One folder per subject. Tap it and that subject's mock tests open below; tap a test to start it. */
export default function MockFolders({ tests, attempts, counting }: { tests: Test[]; attempts: Attempt[] | null; counting?: boolean }) {
  const router = useRouter();
  const bySubject = new Map<string, Test[]>();
  for (const t of tests) bySubject.set(t.subjectId, [...(bySubject.get(t.subjectId) ?? []), t]);

  const folders: RailFolder[] = [...bySubject.entries()].map(([subjectId, list]) => ({
    id: subjectId,
    label: list[0]?.subjectName ?? subjectById(subjectId)?.name ?? subjectId,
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
