"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import Icon from "@/components/Icon";
import { formatDate, formatDateTime } from "@/lib/format";

/**
 * Replaces <input type="datetime-local"> for a moment still to come: the browser's own calendar cannot take the
 * app's colours. The value is the same local "YYYY-MM-DDTHH:MM" string, or "" for none. Days before today are off.
 * With dateOnly it replaces <input type="date"> instead: a "YYYY-MM-DD" value, and picking a day closes it.
 */

const WIDTH = 300;
const HEIGHT = 380;
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function DateTimePicker({
  id,
  value,
  onChange,
  dateOnly = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  dateOnly?: boolean;
}) {
  const popId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => new Date());

  const [day, time] = value ? value.split("T") : ["", ""];
  // A date on its own is read as UTC, which is the day before in some time zones.
  const chosen = value ? new Date(dateOnly ? `${value}T00:00` : value) : null;
  const prompt = dateOnly ? "Choose a date" : "Choose a date and time";

  const place = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    const pop = popRef.current;
    if (!r || !pop) return;
    const up = window.innerHeight - r.bottom < HEIGHT && r.top > window.innerHeight - r.bottom;
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8))}px`;
    pop.style.top = up ? "auto" : `${r.bottom + 6}px`;
    pop.style.bottom = up ? `${window.innerHeight - r.top + 6}px` : "auto";
    pop.style.maxHeight = `${(up ? r.top : window.innerHeight - r.bottom) - 14}px`;
  };

  useEffect(() => {
    if (!open) return;
    // Scroll fires many times a frame; measure once per frame.
    let frame = 0;
    const schedule = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [open]);

  const today = dayKey(new Date());
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = Array.from({ length: new Date(year, monthIndex + 1, 0).getDate() }, (_, i) => new Date(year, monthIndex, i + 1));

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const buttons = [...e.currentTarget.querySelectorAll("button")];
    buttons[buttons.indexOf(e.target as HTMLButtonElement) + step]?.focus();
  };

  return (
    <>
      <button ref={triggerRef} id={id} type="button" className="tch-input dtp-trigger" popoverTarget={popId}>
        <span>{chosen ? (dateOnly ? formatDate(chosen) : formatDateTime(chosen)) : prompt}</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M5 6h14v14H5zM5 10.5h14M9 3.5V7M15 3.5V7" />
        </svg>
      </button>
      {!dateOnly && chosen && chosen <= new Date() && (
        <small className="dtp-warn" role="alert">This time has already passed. Choose a later one.</small>
      )}

      <div
        ref={popRef}
        id={popId}
        popover="auto"
        role="dialog"
        aria-label={prompt}
        className="dtp"
        onBeforeToggle={(e) => {
          const opening = e.newState === "open";
          setOpen(opening);
          if (!opening) return;
          setMonth(chosen ?? new Date());
          place();
        }}
      >
        {open && (
          <>
            <div className="dtp-head">
              <button
                type="button"
                className="dtp-nav is-prev"
                aria-label="Previous month"
                disabled={dayKey(days[0]) <= today}
                onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}
              >
                <Icon name="chevron" size={18} />
              </button>
              <strong aria-live="polite">{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong>
              <button type="button" className="dtp-nav" aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>
                <Icon name="chevron" size={18} />
              </button>
            </div>

            <div className="dtp-grid" aria-hidden="true">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="dtp-grid" onKeyDown={onGridKey}>
              {days.map((d, i) => {
                const key = dayKey(d);
                return (
                  <button
                    key={key}
                    type="button"
                    className="dtp-day"
                    style={i === 0 ? { gridColumnStart: d.getDay() + 1 } : undefined}
                    disabled={key < today}
                    aria-pressed={key === day}
                    aria-current={key === today ? "date" : undefined}
                    aria-label={d.toLocaleDateString("en-IN", { dateStyle: "full" })}
                    onClick={() => {
                      onChange(dateOnly ? key : `${key}T${time || "23:59"}`);
                      if (dateOnly) popRef.current?.hidePopover();
                    }}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>

            {!dateOnly && (
              <div className="dtp-foot">
                <label>
                  Time
                  <input
                    type="time"
                    className="tch-input"
                    value={time}
                    disabled={!day}
                    onChange={(e) => e.target.value && onChange(`${day}T${e.target.value}`)}
                  />
                </label>
                <button type="button" className="btn btn-ghost" onClick={() => onChange("")}>Clear</button>
                <button type="button" className="btn btn-primary" popoverTarget={popId} popoverTargetAction="hide">Done</button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
