"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/components/session";
import Icon from "@/components/Icon";
import LiteToggle from "@/components/LiteToggle";
import StatValue from "@/components/StatValue";
import { count } from "@/lib/format";
import SplitText from "@/components/reactbits/SplitText/SplitText";
import TextType from "@/components/reactbits/TextType/TextType";
import { useDashboardIntro } from "@/components/useDashboardIntro";
import {
  ClassChoiceProvider,
  OverviewProvider,
  useOverviewLoader,
  SUBJECT,
  TEACHER_SUBJECTS,
  TeacherSubjectProvider,
  useStored,
} from "@/components/teacher/teacher";
import Select from "@/components/ui/Select";

/* What each teacher page is called and what it is for. */
const PAGES: { path: string; title: string; intro: string }[] = [
  { path: "/professor/mock", title: "Mock tests", intro: "Build a test, publish it and manage the ones your classes can see." },
  { path: "/professor/revision", title: "Revision sheets", intro: "Upload chapter PDFs for your students." },
  { path: "/professor/pyqs", title: "PYQ papers", intro: "Upload previous-year board question papers (PDFs) for your students." },
  { path: "/professor/practice-pyq", title: "Practice PYQ", intro: "Upload a question PDF and an answer PDF for students to practise." },
  { path: "/professor/doubts", title: "Student doubts", intro: "Answer the questions your students are stuck on." },
  { path: "/professor/announcements", title: "Announcements", intro: "Post reminders and notices for your classes." },
  { path: "/professor/reports", title: "Class reports", intro: "Who practised, how they scored and which chapters need work." },
  { path: "/professor/qotd", title: "Question of the Day", intro: "Plan the daily question for each class." },
  { path: "/professor/students", title: "Students", intro: "Find a student, or suspend and restore an account." },
  { path: "/professor/ai-chat", title: "Ask AI", intro: "Get help with subject questions, test ideas or the website." },
];

/* Shared frame for every teacher page (/professor routes),
   with cheerful student-dashboard header, StatOrbs, and centered/scrollable class chips across mobile, tablet, and PC. */
export default function TeacherShell({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const pathname = usePathname() ?? "";
  const [sel, setSel] = useStored<string>("boardprep.teacher.class", "all");
  const [previewSubject, setPreviewSubject] = useStored<string>(
    "boardprep.admin.teacher.subject",
    SUBJECT
  );
  const overview = useOverviewLoader();
  const classes = overview.data?.classes ?? [];
  const rootRef = useRef<HTMLDivElement>(null);
  useDashboardIntro(rootRef);

  const home =
    pathname === "/professor" ||
    pathname === "/professor/dashboard";
  const isUpload =
    pathname.endsWith("/mock") ||
    pathname.endsWith("/revision") ||
    pathname.endsWith("/pyqs") ||
    pathname.includes("/ai-chat");

  const page = PAGES.find((p) => pathname.startsWith(p.path));
  const loadingClasses = !overview.data && !overview.error;

  const teacherHubHref = "/professor/dashboard";

  if (session.role !== "teacher" && !session.admin) {
    return (
      <div className="tch">
        <p className="notice">The teacher dashboard is open to teachers and admins only.</p>
      </div>
    );
  }

  const isAdminPreview = session.role === "admin" || Boolean(session.admin);
  const teacherSubject = isAdminPreview ? previewSubject : session.subject || SUBJECT;
  const allCount = classes.reduce((n, c) => n + c.students, 0);

  return (
    <TeacherSubjectProvider value={teacherSubject}>
      <OverviewProvider value={overview}>
      <ClassChoiceProvider value={{ sel, setSel }}>
        <div className={`stack sd tch${home ? " sd-home" : ""}`} ref={rootRef}>
        {isAdminPreview && home && (
          <label className="tch-preview-subject">
            <span>Previewing as a</span>
            <Select
              className="tch-input tch-preview-pick"
              aria-label="Choose preview teacher subject"
              value={previewSubject}
              onChange={(event) => setPreviewSubject(event.target.value)}
            >
              {TEACHER_SUBJECTS.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </Select>
            <span>teacher</span>
          </label>
        )}

        {!home && (
          <div className="tch-back-wrap">
            <Link href={teacherHubHref} className="tch-back">
              <span style={{ display: "inline-flex", transform: "rotate(180deg)" }}>
                <Icon name="chevron" size={16} />
              </span>
              Back to Teacher Hub
            </Link>
          </div>
        )}

        <header className="sd-head tch-head">
          <div className="tch-head-text">
            <SplitText
              key={page?.path ?? "home"}
              text={home ? `Hello, ${session.displayName}` : page?.title ?? "Teacher Hub"}
              tag="h1"
              className="sd-title tch-title"
              splitType="chars"
              effect="rise"
              trigger="load"
            />
            <TextType
              as="p"
              className="muted sd-sub tch-subline"
              text={
                !home && page
                  ? page.intro
                  : loadingClasses || overview.error
                    ? teacherSubject
                    : `${teacherSubject} · ${count(classes.length, "class", "classes")} · ${count(allCount, "student")}`
              }
              typingSpeed={20}
              initialDelay={400}
              showCursor={false}
              loop={false}
            />
          </div>

        </header>

        {!isUpload && (
          <div className="tch-chips" role="group" aria-label="Choose a class">
            {[
              { id: "all", name: "All classes", count: allCount },
              ...classes.map((c) => ({ id: c.id, name: `Class ${c.name}`, count: c.students })),
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                className="tch-chip"
                aria-pressed={sel === c.id}
                onClick={() => setSel(c.id)}
              >
                <span>{c.name}</span>
                <small className="tch-chip-count"><StatValue loading={loadingClasses}>{overview.error ? "–" : c.count}</StatValue></small>
              </button>
            ))}
          </div>
        )}

        {children}
        {home && (
          <section id="lite-mode" className="card" aria-label="Appearance">
            <LiteToggle />
          </section>
        )}
        </div>
      </ClassChoiceProvider>
      </OverviewProvider>
    </TeacherSubjectProvider>
  );
}