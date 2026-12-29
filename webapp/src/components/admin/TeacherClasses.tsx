"use client";

import { useRef, useState } from "react";
import { getAccessToken } from "@/lib/apiAuth";

/* Admin Users screen: tick the classes a teacher teaches. Saves as you tick. */
export default function TeacherClasses({ teacherId, name }: { teacherId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [assigned, setAssigned] = useState<string[]>([]);
  const [available, setAvailable] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const saved = useRef<string[]>([]); // the last list the server confirmed
  const queue = useRef(Promise.resolve());
  const latest = useRef(0);

  async function call(init?: RequestInit, query = "") {
    const token = await getAccessToken();
    const res = await fetch(`/api/admin/teacher-classes${query}`, {
      credentials: "same-origin",
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    const json = (await res.json().catch(() => ({}))) as { assigned?: string[]; available?: string[]; error?: string };
    if (!res.ok) throw new Error(json.error ?? "Request failed.");
    return json;
  }

  async function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setMsg("Loading…");
    try {
      await queue.current;
      const j = await call(undefined, `?teacherId=${encodeURIComponent(teacherId)}`);
      saved.current = j.assigned ?? [];
      setAssigned(saved.current);
      setAvailable(j.available ?? []);
      setMsg("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not load classes.");
    }
  }

  // The tick shows at once. Saves run one at a time and each sends the whole list, so only the newest is needed.
  function tick(label: string) {
    const next = assigned.includes(label) ? assigned.filter((x) => x !== label) : [...assigned, label];
    const request = ++latest.current;
    setAssigned(next);
    setMsg("Saving…");
    queue.current = queue.current.then(async () => {
      if (request !== latest.current) return;
      try {
        await call({ method: "PUT", body: JSON.stringify({ teacherId, classes: next }) });
        saved.current = next;
        if (request === latest.current) setMsg("Saved.");
      } catch (e) {
        if (request !== latest.current) return;
        setAssigned(saved.current);
        setMsg(`Classes not saved. ${e instanceof Error ? e.message : ""}`.trim());
      }
    });
  }

  return (
    <div style={{ marginTop: "0.4rem" }}>
      <button type="button" className="tch-mini-link" aria-expanded={open} onClick={() => void toggleOpen()}>
        {open ? "Hide classes" : "Classes taught"}
      </button>
      {open && (
        <div role="group" aria-label={`Classes taught by ${name}`} style={{ marginTop: "0.4rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
            {available.map((label) => (
              <button
                key={label}
                type="button"
                className="tch-chip"
                aria-pressed={assigned.includes(label)}
                onClick={() => tick(label)}
                style={{ minHeight: "30px", padding: "0 0.6rem", fontSize: "0.78rem" }}
              >
                {label}
              </button>
            ))}
          </div>
          {available.length === 0 && !msg && <small>No student classes exist yet.</small>}
          <small style={{ display: "block", marginTop: "0.3rem" }}>
            {msg || (assigned.length === 0 ? "None ticked: this teacher sees every class." : "")}
          </small>
        </div>
      )}
    </div>
  );
}
