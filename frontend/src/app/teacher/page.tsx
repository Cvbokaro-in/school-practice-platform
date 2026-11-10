"use client";

import Link from "next/link";
import Icon, { type IconName } from "@/components/Icon";
import CardDoodle from "@/components/CardDoodle";
import "@/styles/teacher-dashboard.css";
import {
  ACTIVITIES,
  CLASSES,
  DOUBTS,
  WEAK,
  className,
  inSel,
  scopeText,
  useClassChoice,
} from "@/components/teacher/teacher";

type Tone = "emerald" | "blue" | "sand" | "copper";

type Tool = {
  href: string;
  title: string;
  note: string;
  icon: IconName;
  tone: Tone;
  badge?: string;
};

const createTools: Tool[] = [
  {
    href: "/teacher/mock",
    title: "Mock tests",
    note: "Publish a timed MCQ paper",
    icon: "mock",
    tone: "blue",
  },
  {
    href: "/teacher/revision",
    title: "Revision sheets",
    note: "Attach PDFs and videos",
    icon: "revision",
    tone: "sand",
  },
  {
    href: "/teacher/qotd",
    title: "Question of the day",
    note: "Schedule five days ahead",
    icon: "questions",
    tone: "emerald",
  },
  {
    href: "/teacher/announcements",
    title: "Announcements",
    note: "Post reminders to classes",
    icon: "megaphone",
    tone: "copper",
  },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

const barTone = (pct: number) => (pct >= 65 ? "" : pct >= 50 ? "blue" : "copper");

function ToolPanel({
  id,
  title,
  note,
  icon,
  tools,
}: {
  id: string;
  title: string;
  note: string;
  icon: IconName;
  tools: Tool[];
}) {
  return (
    <section className="card tch-tool-panel" aria-labelledby={id}>
      <div className="tch-panel-head">
        <div className="tch-panel-title">
          <span className="tch-panel-ico">
            <Icon name={icon} size={18} />
          </span>
          <div>
            <h3 id={id}>{title}</h3>
            <p>{note}</p>
          </div>
        </div>
      </div>
      <ul className="tch-tool-list">
        {tools.map((t) => (
          <li key={t.href}>
            <Link href={t.href} className="tch-tool-row">
              <span className={`tch-tool-ico a-${t.tone}`}>
                <Icon name={t.icon} size={18} />
              </span>
              <span className="tch-tool-body">
                <strong>{t.title}</strong>
                <small>{t.note}</small>
              </span>
              {t.badge && <span className="tch-tool-badge">{t.badge}</span>}
              <span className="tch-tool-go" aria-hidden="true">
                <Icon name="chevron" size={16} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function TeacherHomePage() {
  const { sel, setSel } = useClassChoice();
  const base = "/teacher";

  const chosen = CLASSES.filter((c) => inSel(sel, c.id));
  const totalStudents = chosen.reduce((n, c) => n + c.students, 0);
  const totalActive = chosen.reduce((n, c) => n + c.active, 0);
  const activePct = Math.round((totalActive / Math.max(totalStudents, 1)) * 100);
  const avgScore = Math.round(
    chosen.reduce((n, c) => n + c.avg * c.students, 0) / Math.max(totalStudents, 1)
  );

  const openDoubts = DOUBTS.filter((d) => inSel(sel, d.classId)).sort((a, b) => b.days - a.days);
  const weakTopics = WEAK.filter((w) => inSel(sel, w.classId)).sort((a, b) => b.students - a.students);
  const oldestDoubt = openDoubts[0]?.days ?? 0;

  const focusClass = [...chosen].sort((a, b) => a.avg - b.avg)[0];
  const focusChapter = focusClass
    ? WEAK.filter((w) => w.classId === focusClass.id).sort((a, b) => b.students - a.students)[0]
    : undefined;

  const reviewTools: Tool[] = [
    {
      href: `${base}/doubts`,
      title: "Student doubts",
      note: "Answer open questions",
      icon: "doubt",
      tone: "copper",
      badge: openDoubts.length ? `${openDoubts.length} open` : undefined,
    },
    {
      href: `${base}/reports`,
      title: "Class reports",
      note: "Completion and weak chapters",
      icon: "results",
      tone: "blue",
    },
    {
      href: `${base}/praise`,
      title: "Send praise",
      note: "One-tap encouragement",
      icon: "sparkle",
      tone: "emerald",
    },
    {
      href: `${base}/requests`,
      title: "Content requests",
      note: "Ask admin for books or papers",
      icon: "book",
      tone: "sand",
    },
  ];

  const kpis: {
    key: string;
    icon: IconName;
    label: string;
    value: string;
    note: string;
    tone: string;
    meter: number | null;
  }[] = [
    {
      key: "students",
      icon: "users",
      label: "Students",
      value: String(totalStudents),
      note: `${chosen.length} ${chosen.length === 1 ? "class" : "classes"}`,
      tone: "",
      meter: null,
    },
    {
      key: "active",
      icon: "flame",
      label: "Active this week",
      value: String(totalActive),
      note: `${activePct}% practising`,
      tone: "active",
      meter: activePct,
    },
    {
      key: "average",
      icon: "results",
      label: "Class average",
      value: `${avgScore}%`,
      note: "Recent mock tests",
      tone: "average",
      meter: avgScore,
    },
    {
      key: "doubts",
      icon: "doubt",
      label: "Open doubts",
      value: String(openDoubts.length),
      note: openDoubts.length ? "Waiting on you" : "All caught up",
      tone: "doubts",
      meter: null,
    },
  ];

  return (
    <div className="tch-content tch-home">
      <section className="tch-pulse has-doodle" aria-labelledby="tch-pulse-heading">
        <CardDoodle name="chart" />
        <div className="tch-pulse-head">
          <div>
            <p className="label">This week</p>
            <h2 id="tch-pulse-heading">Classroom pulse</h2>
          </div>
          <span className="tch-pulse-badge">
            {chosen.length} {chosen.length === 1 ? "class" : "classes"} · {totalStudents} students
          </span>
        </div>

        <div className="tch-kpis">
          {kpis.map((k) => (
            <div className={`tch-kpi${k.tone ? ` tch-kpi-${k.tone}` : ""}`} key={k.key}>
              <span className="tch-kpi-label">
                <span className="tch-kpi-ico">
                  <Icon name={k.icon} size={15} />
                </span>
                {k.label}
              </span>
              <strong className="tch-kpi-num">{k.value}</strong>
              <span className="tch-kpi-note">{k.note}</span>
              {k.meter !== null && (
                <span className="tch-kpi-meter" aria-hidden="true">
                  <i style={{ width: `${k.meter}%` }} />
                </span>
              )}
            </div>
          ))}
        </div>

        {focusClass && (
          <p className="tch-pulse-focus">
            <Icon name="target" size={16} />
            <span>
              <strong>Class {focusClass.name}</strong> is trailing at {focusClass.avg}% average
              {focusChapter ? ` with ${focusChapter.chapter} the biggest gap` : ""}.
            </span>
            <Link href={`${base}/revision`}>
              Share a sheet <Icon name="chevron" size={13} />
            </Link>
          </p>
        )}
      </section>

      <div className="tch-home-grid">
        <section className="card tch-panelcard" aria-labelledby="tch-doubts-heading">
          <div className="tch-panel-head">
            <div className="tch-panel-title">
              <span className="tch-panel-ico tone-copper">
                <Icon name="doubt" size={18} />
              </span>
              <div>
                <h2 id="tch-doubts-heading">Waiting on you</h2>
                <p>
                  {openDoubts.length
                    ? `${openDoubts.length} open ${openDoubts.length === 1 ? "doubt" : "doubts"} · oldest ${
                        oldestDoubt === 0
                          ? "today"
                          : `${oldestDoubt} ${oldestDoubt === 1 ? "day" : "days"} ago`
                      }`
                    : `No open doubts in ${scopeText(sel)}`}
                </p>
              </div>
            </div>
            <Link href={`${base}/doubts`} className="tch-mini-link">
              Open inbox
            </Link>
          </div>

          {openDoubts.length ? (
            <ul className="tch-doubt-list">
              {openDoubts.slice(0, 3).map((d) => (
                <li key={d.id}>
                  <Link href={`${base}/doubts`} className="tch-doubt">
                    <span className="tch-avatar" aria-hidden="true">
                      {initials(d.student)}
                    </span>
                    <span className="tch-doubt-body">
                      <span className="tch-doubt-top">
                        <strong>{d.student}</strong>
                        <span className="tch-class">Class {className(d.classId)}</span>
                        <span className="tch-doubt-age">
                          {d.days === 0 ? "Today" : `${d.days}d`}
                        </span>
                      </span>
                      <span className="tch-doubt-text">{d.text}</span>
                    </span>
                    <span className="tch-doubt-go" aria-hidden="true">
                      <Icon name="chevron" size={16} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tch-empty">
              <Icon name="check" size={16} /> Every doubt is answered. Nice work.
            </p>
          )}
        </section>

        <section className="card tch-panelcard" aria-labelledby="tch-weak-heading">
          <div className="tch-panel-head">
            <div className="tch-panel-title">
              <span className="tch-panel-ico tone-copper">
                <Icon name="target" size={18} />
              </span>
              <div>
                <h2 id="tch-weak-heading">Chapters to revisit</h2>
                <p>
                  {weakTopics.length
                    ? `${weakTopics.length} flagged across ${scopeText(sel)}`
                    : `Nothing flagged in ${scopeText(sel)}`}
                </p>
              </div>
            </div>
            <Link href={`${base}/revision`} className="tch-mini-link">
              Upload sheet
            </Link>
          </div>

          {weakTopics.length ? (
            <ul className="tch-weak-list">
              {weakTopics.slice(0, 4).map((w, i) => {
                const size = CLASSES.find((c) => c.id === w.classId)?.students ?? 1;
                const pct = Math.round((w.students / Math.max(size, 1)) * 100);
                return (
                  <li key={`${w.classId}-${w.chapter}`}>
                    <Link href={`${base}/revision`} className="tch-weak">
                      <span className="tch-weak-rank">{i + 1}</span>
                      <span className="tch-weak-body">
                        <span className="tch-weak-top">
                          <strong>{w.chapter}</strong>
                          <span className="tch-class">Class {className(w.classId)}</span>
                        </span>
                        <span className="tch-weak-bar" aria-hidden="true">
                          <i style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                      <span className="tch-weak-count">
                        {w.students}
                        <small>students</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="tch-empty">
              <Icon name="check" size={16} /> No weak chapters. Keep the momentum going.
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="tch-tools-heading">
        <div className="tch-home-head">
          <div>
            <h2 id="tch-tools-heading">Teacher toolkit</h2>
            <p>Set practice, answer doubts, and keep every class moving.</p>
          </div>
          <span className="tch-scope-pill">
            <Icon name="users" size={14} />
            {scopeText(sel)}
          </span>
        </div>

        <div className="tch-tools-grid">
          <ToolPanel
            id="tch-create-heading"
            title="Create and assign"
            note="Fresh practice for the week"
            icon="upload"
            tools={createTools}
          />
          <ToolPanel
            id="tch-review-heading"
            title="Guide and review"
            note="Keep an eye on every student"
            icon="check"
            tools={reviewTools}
          />
        </div>
      </section>

      <div className="tch-engage-grid">
        <section className="card tch-panelcard" aria-labelledby="tch-activity-heading">
          <div className="tch-panel-head">
            <div className="tch-panel-title">
              <span className="tch-panel-ico">
                <Icon name="results" size={18} />
              </span>
              <div>
                <h2 id="tch-activity-heading">Activity completion</h2>
                <p>How much of the set practice landed</p>
              </div>
            </div>
            <Link href={`${base}/reports`} className="tch-mini-link">
              Full report
            </Link>
          </div>

          <ul className="tch-activity-list">
            {ACTIVITIES.map((a) => {
              const did = chosen.reduce(
                (n, c) => n + Math.round((c.students * (a.did[c.id] ?? 0)) / 100),
                0
              );
              const pct = Math.round((did / Math.max(totalStudents, 1)) * 100);
              return (
                <li key={a.name}>
                  <div className="tch-activity-top">
                    <strong>{a.name}</strong>
                    <span className="tch-activity-val">{pct}%</span>
                  </div>
                  <div
                    className={`bar ${barTone(pct)}`}
                    role="img"
                    aria-label={`${a.name}: ${pct} percent, ${did} of ${totalStudents} students`}
                  >
                    <div style={{ width: `${pct}%` }} />
                  </div>
                  <span className="tch-activity-note">
                    {did} of {totalStudents} students
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card tch-panelcard" aria-labelledby="tch-classes-heading">
          <div className="tch-panel-head">
            <div className="tch-panel-title">
              <span className="tch-panel-ico">
                <Icon name="users" size={18} />
              </span>
              <div>
                <h2 id="tch-classes-heading">Class snapshot</h2>
                <p>Tap a class to focus the whole dashboard</p>
              </div>
            </div>
            {sel !== "all" && (
              <button type="button" className="tch-mini-link" onClick={() => setSel("all")}>
                Show all
              </button>
            )}
          </div>

          <div className="tch-class-list">
            {chosen.map((c) => {
              const pct = Math.round((c.active / Math.max(c.students, 1)) * 100);
              return (
                <button
                  key={c.id}
                  type="button"
                  className="tch-class-row"
                  aria-pressed={sel === c.id}
                  onClick={() => setSel(c.id)}
                >
                  <span className="tch-class-name">Class {c.name}</span>
                  <span className={`tch-tag ${c.avg >= 65 ? "ok" : c.avg >= 55 ? "mid" : "low"}`}>
                    {c.avg}% avg
                  </span>
                  <span className="tch-class-sub">
                    {c.students} students · {pct}% active
                  </span>
                  <span className="tch-class-bar" aria-hidden="true">
                    <i style={{ width: `${pct}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
