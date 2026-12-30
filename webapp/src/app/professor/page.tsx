"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Icon, { type IconName } from "@/components/Icon";
import StatValue from "@/components/StatValue";
import { count } from "@/lib/format";
import type { DoodleName } from "@/components/CardDoodle";
import OfferFrame from "@/components/OfferFrame";
import SkeletonList from "@/components/SkeletonList";
import GlareHover from "@/components/reactbits/GlareHover/GlareHover";
import { inSel, useClassChoice, useOverview } from "@/components/teacher/teacher";
import { loadAllAnnouncements } from "@/lib/announcements";
import { loadAllDoubts, loadCachedAllDoubts, type Doubt } from "@/lib/doubts";
import { fetchMocks } from "@/lib/mocks";
import { loadTeacherQotd } from "@/lib/qotd";
import { supabase, supabaseConfigured } from "@/lib/supabase";

const CardDoodle = dynamic(() => import("@/components/CardDoodle"), { ssr: false });

type Tone = "emerald" | "blue" | "sand" | "copper" | "highlight";

export default function TeacherHomePage() {
  const { sel } = useClassChoice();
  const { data: live, error, reload } = useOverview();
  // Real numbers from the database (see /api/teacher/overview)
  const CLASSES = live?.classes ?? [];
  const ACTIVITIES = live?.activities ?? [];
  const WEAK = live?.weak ?? [];
  const className = (id: string) => CLASSES.find((c) => c.id === id)?.name ?? "";
  const scopeText = (x: string) => (x === "all" ? "all your classes" : `Class ${className(x)}`);
  const basePrefix = "/professor";

  const [doubts, setDoubts] = useState<Doubt[] | null>(() => loadCachedAllDoubts() ?? null);

  const [doubtsFailed, setDoubtsFailed] = useState(false);

  const refreshDoubts = useCallback(async (forceNetwork = false) => {
    try {
      const list = await loadAllDoubts({
        forceNetwork,
        onUpdate: (synced) => setDoubts(synced),
      });
      setDoubts(list);
      setDoubtsFailed(false);
    } catch {
      setDoubtsFailed(true); // unknown, so never shown as "All caught up"
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cached = loadCachedAllDoubts();
    if (cached) setDoubts(cached);

    // Parallelize teacher hub data fetching (doubts, announcements, QOTD, and mock metadata)
    void Promise.allSettled([
      refreshDoubts(false),
      loadAllAnnouncements(),
      loadTeacherQotd(),
      fetchMocks(),
    ]);

    const interval = setInterval(() => {
      if (!cancelled && document.visibilityState === "visible") void refreshDoubts(false);
    }, 120_000);

    let channel: any = null;
    if (supabaseConfigured()) {
      try {
        channel = supabase()
          .channel("teacher-home-doubts-sync")
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "doubts" },
            () => {
              void refreshDoubts();
            }
          )
          .subscribe();
      } catch {
        // ignore
      }
    }

    return () => {
      cancelled = true;
      clearInterval(interval);
      if (channel) {
        try {
          supabase().removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [refreshDoubts]);

  const chosen = CLASSES.filter((c) => inSel(sel, c.id));
  const totalStudents = chosen.reduce((n, c) => n + c.students, 0);
  const totalActive = chosen.reduce((n, c) => n + c.active, 0);
  const avgScore = Math.round(
    chosen.reduce((n, c) => n + c.avg * c.students, 0) / Math.max(totalStudents, 1)
  );

  // Filter live doubts from database by active class selection and open/pending status
  // Before the overview arrives, show a dash, not a misleading 0. With no mock results yet, say so.
  const loadingStats = !live && !error;
  const noResults = Boolean(live) && totalActive === 0 && chosen.every((c) => !c.avg);
  const dash = "\u2013";
  const openDoubts = (doubts ?? []).filter((d) => {
    const isPending = d.status === "open" || d.status === "pending";
    if (!isPending) return false;
    if (!sel || sel === "all") return true;
    if (sel.startsWith("10") || sel === "10" || sel === "c10a" || sel === "c10b") {
      return d.classLevel === 10;
    }
    if (sel.startsWith("12") || sel === "12" || sel === "c12a" || sel === "c12b" || sel === "c12c") {
      return d.classLevel === 12;
    }
    return true;
  });

  const weakTopics = WEAK.filter((w) => inSel(sel, w.classId));

  // Publishing tests and answering doubts are the main jobs here, so theirs are the filled cards.
  const tools: {
    href: string;
    title: string;
    note: string;
    icon: IconName;
    tone: Tone;
    doodle: DoodleName;
  }[] = [
    {
      href: `${basePrefix}/mock`,
      title: "Mock Tests",
      note: "Publish timed MCQ and AI-evaluated mock papers for Class 10 or 12",
      icon: "upload",
      tone: "highlight",
      doodle: "clip",
    },
    {
      href: `${basePrefix}/revision`,
      title: "Revision Sheets",
      note: "Add chapter revision PDFs for your students",
      icon: "revision",
      tone: "blue",
      doodle: "book",
    },
    {
      href: `${basePrefix}/pyqs`,
      title: "PYQ Papers",
      note: "Upload previous-year board question papers (PDFs) for Class 10 or 12",
      icon: "questions",
      tone: "blue",
      doodle: "book",
    },
    {
      href: `${basePrefix}/practice-pyq`,
      title: "Practice PYQ",
      note: "Upload a question PDF and answer PDF. AI marks students' answers",
      icon: "questions",
      tone: "blue",
      doodle: "book",
    },
    {
      href: `${basePrefix}/doubts`,
      title: "Student Doubts",
      note: doubts === null ? "Answer what your students are stuck on" : openDoubts.length === 0 ? "No doubts are waiting for an answer" : `${count(openDoubts.length, "open doubt")} waiting for your answer`,
      icon: "doubt",
      tone: "highlight",
      doodle: "pencil",
    },
    {
      href: `${basePrefix}/announcements`,
      title: "Announcements",
      note: "Post exam reminders and study tips for your classes",
      icon: "megaphone",
      tone: "blue",
      doodle: "wave",
    },
    {
      href: `${basePrefix}/reports`,
      title: "Class Reports",
      note: "See activity completion and chapters needing revision",
      icon: "results",
      tone: "blue",
      doodle: "chart",
    },
    {
      href: `${basePrefix}/qotd`,
      title: "Question of the Day",
      note: "Schedule daily practice questions 5 days ahead",
      icon: "questions",
      tone: "blue",
      doodle: "bulb",
    },
    {
      href: `${basePrefix}/students`,
      title: "Students",
      note: "Suspend or restore a student's account and write the reason they will see",
      icon: "users",
      tone: "blue",
      doodle: "clip",
    },
    {
      href: `${basePrefix}/ai-chat`,
      title: "Ask AI Assistant",
      note: "Subject questions, test ideas or help with the website",
      icon: "ai",
      tone: "blue",
      doodle: "bulb",
    },
  ];

  return (
    <div className="tch-content">
      {error && (
        <p className="notice" role="alert">
          {error} <button type="button" className="tch-mini-link" onClick={reload}>Try again</button>
        </p>
      )}
      {/* Quick Stats: 4 across on desktop, 2x2 grid on tablet & mobile */}
      <section className="tch-sec" aria-label="Class summary">
        <div className="tch-stats">
          <div className="card tinted a-blue has-doodle tch-stat">
            <CardDoodle name="atom" />
            <span className="tch-stat-ico">
              <Icon name="users" size={20} />
            </span>
            <span className="tch-stat-num"><StatValue loading={loadingStats}>{live ? totalStudents : dash}</StatValue></span>
            <span className="tch-stat-label">Students</span>
            <span className="tch-stat-sub">
              {live && totalStudents === 0 ? "No students in this class yet" : `In ${scopeText(sel)}`}
            </span>
          </div>

          <div className="card tinted a-blue has-doodle tch-stat">
            <CardDoodle name="bulb" />
            <span className="tch-stat-ico">
              <Icon name="flame" size={20} />
            </span>
            <span className="tch-stat-num"><StatValue loading={loadingStats}>{live ? totalActive : dash}</StatValue></span>
            <span className="tch-stat-label">Active This Week</span>
            <span className="tch-stat-sub">{live && totalActive === 0 ? "No practice yet this week" : "Practising regularly"}</span>
          </div>

          <div className="card tinted a-blue has-doodle tch-stat">
            <CardDoodle name="chart" />
            <span className="tch-stat-ico">
              <Icon name="results" size={20} />
            </span>
            <span className="tch-stat-num"><StatValue loading={loadingStats}>{!live || noResults ? dash : `${avgScore}%`}</StatValue></span>
            <span className="tch-stat-label">Class Average</span>
            <span className="tch-stat-sub">{noResults ? "Appears after the first mock" : "Across recent mocks"}</span>
          </div>

          <div className="card tinted a-blue has-doodle tch-stat">
            <CardDoodle name="pencil" />
            <span className="tch-stat-ico">
              <Icon name="doubt" size={20} />
            </span>
            <span className="tch-stat-num"><StatValue loading={doubts === null && !doubtsFailed}>{doubts === null ? dash : openDoubts.length}</StatValue></span>
            <span className="tch-stat-label">Open Doubts</span>
            <span className="tch-stat-sub">{doubts === null ? (doubtsFailed ? "Could not load" : "Waiting for an answer") : openDoubts.length === 0 ? "All caught up" : "Waiting for an answer"}</span>
          </div>
        </div>
        {noResults && (
          <div className="tch-start-note">
            <span>
              <strong>No mock results yet.</strong>{" "}
              <span className="muted">Publish a mock test and your class&apos;s scores and activity will show up here.</span>
            </span>
            <Link href={`${basePrefix}/mock`} className="btn btn-primary">
              Publish a mock test
            </Link>
          </div>
        )}
      </section>

      {/* Teacher Tools Grid: 4 cols on PC, 2 cols on Tablet, 1 col adaptive on Mobile */}
      <section className="tch-sec" aria-labelledby="tch-tools-heading">
        <div className="tch-sec-head">
          <h2 id="tch-tools-heading">Classroom Tools</h2>
          <p>
            Upload revision sheet PDFs, publish mock tests, and guide{" "}
            {scopeText(sel)}.
          </p>
        </div>

        <div className="tch-offers">
          {tools.map((t) => (
            <OfferFrame key={t.href}>
              <GlareHover
                className="rb-box"
                width="100%"
                height="100%"
                background="transparent"
                borderColor="transparent"
                borderRadius="14px"
                glareColor="var(--glare-color)"
                glareOpacity={0.14}
                glareSize={24}
              >
                <Link
                  href={t.href}
                  className={`offer tinted a-${t.tone} has-doodle tch-offer`}
                  style={{ width: "100%", height: "100%" }}
                >
                  <CardDoodle name={t.doodle} />
                  <span className="tch-offer-ico">
                    <Icon name={t.icon} size={22} />
                  </span>
                  <div className="tch-offer-body">
                    <div className="tch-offer-title">
                      <span className="tch-offer-title-text">{t.title}</span>
                    </div>
                    <small>{t.note}</small>
                  </div>
                  <span className="tch-card-go">
                    Open <Icon name="chevron" size={14} />
                  </span>
                </Link>
              </GlareHover>
            </OfferFrame>
          ))}
        </div>
      </section>

      {/* Bottom Insights Grid: 2 columns on PC, stacks gracefully on Tablet & Mobile */}
      <div className="grid2 tch-grid">
        <section className="card tinted a-blue has-doodle tch-panel">
          <CardDoodle name="atom" />
          <div className="tch-card-head">
            <p className="label" style={{ margin: 0 }}>
              Recent Activity Completion
            </p>
            <Link href={`${basePrefix}/reports`} className="tch-mini-link">
              Full report
            </Link>
          </div>
          {ACTIVITIES.length === 0 &&
            (loadingStats ? (
              <SkeletonList height={32} label="Loading activity" />
            ) : (
              <p className="tch-empty">{live ? "No activity to show yet." : "Could not load this right now."}</p>
            ))}
          <ul className="sd-topics">
            {ACTIVITIES.map((a) => {
              const pct = Math.round(
                chosen.reduce((acc, c) => acc + (a.did[c.id] ?? 0) * c.students, 0) /
                  Math.max(totalStudents, 1)
              );
              return (
                <li key={a.name}>
                  <div className="sd-topic-head">
                    <span className="sd-topic-name">{a.name}</span>
                    <strong className="sd-topic-val">{pct}%</strong>
                  </div>
                  <div className="bar">
                    <div style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card tinted a-copper has-doodle tch-panel">
          <CardDoodle name="target" />
          <div className="tch-card-head">
            <p className="label" style={{ margin: 0 }}>
              Chapters Needing Revision
            </p>
            <Link href={`${basePrefix}/revision`} className="tch-mini-link">
              Upload revision PDF
            </Link>
          </div>
          {weakTopics.length === 0 && (
            <p className="tch-empty">
              {loadingStats
                ? "Loading…"
                : !live
                  ? "Could not load this right now."
                  : noResults
                    ? "Weak chapters show up here after your class takes a mock test."
                    : "No chapter is below 60%. Your class is on track."}
            </p>
          )}
          <ul className="sd-list">
            {weakTopics.map((w) => (
              <li key={`${w.classId}-${w.chapter}`}>
                <span style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "0.3rem" }}>
                  <strong>{w.chapter}</strong>
                  <span className="tch-class" style={{ margin: 0 }}>Class {className(w.classId)}</span>
                </span>
                <span className="sd-score" style={{ color: "var(--copper)" }}>
                  {count(w.students, "student")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
