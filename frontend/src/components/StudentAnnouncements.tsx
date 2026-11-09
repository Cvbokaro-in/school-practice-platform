"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";
import CardDoodle from "@/components/CardDoodle";
import { loadStudentAnnouncements, type Announcement } from "@/lib/announcements";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { gsap, prefersReducedMotion } from "@/lib/fx";

export default function StudentAnnouncements({ classLevel }: { classLevel: 10 | 12 }) {
  const containerRef = useRef<HTMLElement>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    // Helper to check if list actually changed so background polling doesn't trigger re-renders
    const isSameList = (a: Announcement[], b: Announcement[]) => {
      if (a.length !== b.length) return false;
      return a.every(
        (item, i) =>
          item.id === b[i]?.id &&
          item.updatedAt === b[i]?.updatedAt &&
          item.isPinned === b[i]?.isPinned &&
          item.isActive === b[i]?.isActive
      );
    };

    const fetchAnnouncements = async () => {
      try {
        const list = await loadStudentAnnouncements(classLevel);
        if (!cancelled) {
          setAnnouncements((prev) => (isSameList(prev, list) ? prev : list));
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    };

    fetchAnnouncements();

    const interval = setInterval(fetchAnnouncements, 8000);

    let channel: any = null;
    if (supabaseConfigured) {
      try {
        channel = supabase()
          .channel("student-announcements-sync")
          .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, () => {
            fetchAnnouncements();
          })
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
  }, [classLevel]);

  // Smooth, non-jarring entrance micro-interactions and subtle live dot pulse
  useEffect(() => {
    if (announcements.length === 0 || prefersReducedMotion()) return;
    const root = containerRef.current;
    if (!root) return;

    const ctx = gsap.context(() => {
      // Play entrance animation strictly once on first appearance
      if (!hasAnimatedRef.current) {
        hasAnimatedRef.current = true;
        gsap.from(".std-ann-card", {
          opacity: 0,
          y: 6,
          duration: 0.35,
          ease: "power1.out",
          clearProps: "opacity,transform",
        });
      }

      // Gentle breathing pulse for urgent dot (subtle opacity pulse only, no jumping scales)
      gsap.to(".std-live-dot", {
        opacity: 0.35,
        duration: 1.2,
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut",
      });
    }, root);

    return () => ctx.revert();
  }, [announcements]);

  if (loading && announcements.length === 0) return null;
  if (announcements.length === 0) return null;

  return (
    <section ref={containerRef} aria-labelledby="announcements-title" className="std-ann-section">
      <div className="std-ann-header">
        <div className="std-ann-title-wrap">
          <span className="std-ann-head-ico" aria-hidden="true">
            <Icon name="megaphone" size={17} />
          </span>
          <h2 id="announcements-title" className="std-ann-heading">
            Announcements
          </h2>
          <span className="std-ann-count-pill">
            {announcements.length} {announcements.length === 1 ? "Active Notice" : "Active Notices"}
          </span>
        </div>
      </div>

      <div className="std-ann-list">
        {announcements.map((item) => {
          const isUrgent = item.priority === "urgent";
          const isLow = item.priority === "low";
          const cardTone = isUrgent ? "a-copper" : isLow ? "a-sand" : "a-blue";

          const formattedDate = new Date(item.createdAt).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          });

          const expiryText = item.expiresAt
            ? `Expires ${new Date(item.expiresAt).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}`
            : null;

          const authorInitials = (item.authorName || "Teacher")
            .split(" ")
            .map((s) => s[0])
            .join("")
            .slice(0, 2)
            .toUpperCase();

          return (
            <article
              key={item.id}
              className={`std-ann-card card tinted ${cardTone} has-doodle ${isUrgent ? "is-urgent" : ""} ${
                item.isPinned ? "is-pinned" : ""
              }`}
            >
              <CardDoodle name={isUrgent ? "bulb" : item.isPinned ? "target" : "wave"} />

              <div className="std-ann-top">
                <div className="std-ann-badges">
                  {item.isPinned && (
                    <span className="std-ann-badge std-badge-pinned">
                      <Icon name="pin" size={12} />
                      Pinned
                    </span>
                  )}
                  {isUrgent ? (
                    <span className="std-ann-badge std-badge-urgent">
                      <span className="std-live-dot" aria-hidden="true" />
                      <Icon name="flame" size={12} />
                      Urgent Alert
                    </span>
                  ) : isLow ? (
                    <span className="std-ann-badge std-badge-low">
                      <Icon name="bell" size={12} />
                      Notice
                    </span>
                  ) : (
                    <span className="std-ann-badge std-badge-normal">
                      <Icon name="sparkle" size={12} />
                      Class Update
                    </span>
                  )}
                  <span className="std-ann-badge std-badge-audience">
                    <Icon name="users" size={11} />
                    {item.targetClasses.includes("all")
                      ? "All Classes"
                      : `Class ${item.targetClasses.join(", ")}`}
                  </span>
                </div>

                <time className="std-ann-time" dateTime={item.createdAt}>
                  <Icon name="calendar" size={12} />
                  {formattedDate}
                </time>
              </div>

              <h3 className="std-ann-title">{item.title}</h3>

              <p className="std-ann-content">{item.content}</p>

              <div className="std-ann-footer">
                <div className="std-ann-author">
                  <span className="std-ann-avatar" aria-hidden="true">
                    {authorInitials}
                  </span>
                  <span>
                    Posted by <strong className="std-ann-author-name">{item.authorName}</strong>
                  </span>
                </div>
                {expiryText && (
                  <div className="std-ann-expiry">
                    <Icon name="clock" size={12} />
                    <span>{expiryText}</span>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
