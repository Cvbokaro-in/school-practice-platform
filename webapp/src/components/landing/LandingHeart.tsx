"use client";

import { useEffect, useRef, useState } from "react";
import PulseHeart from "@/components/reactbits/PulseHeart/PulseHeart";

const ID_KEY = "bp-heart-id";
const LIKED_KEY = "bp-heart-liked";

async function api(init?: RequestInit): Promise<number> {
  const res = await fetch("/api/hearts", { cache: "no-store", ...init });
  const body = (await res.json().catch(() => ({}))) as { total?: unknown; error?: string };
  if (!res.ok || typeof body.total !== "number") throw new Error(body.error || "Could not save your heart.");
  return body.total;
}

/** The landing page heart: one per browser, with the total kept in the database (/api/hearts). */
export default function LandingHeart() {
  const [state, setState] = useState<{ liked: boolean; total: number | null }>({ liked: false, total: null });
  const [error, setError] = useState("");
  const saved = useRef(state); // the last thing the server confirmed
  const queue = useRef(Promise.resolve());
  const latest = useRef(0);

  useEffect(() => {
    const liked = localStorage.getItem(LIKED_KEY) === "1";
    api()
      .then((total) => setState((saved.current = { liked, total })))
      .catch(() => {}); // no total, so the button stays off
  }, []);

  const press = (liked: boolean, total: number) => {
    let id = localStorage.getItem(ID_KEY);
    if (!id) localStorage.setItem(ID_KEY, (id = crypto.randomUUID()));
    const body = JSON.stringify({ id, liked });
    const turn = ++latest.current;
    setState({ liked, total });
    setError("");
    // One at a time, so quick presses reach the server in the order they were made.
    queue.current = queue.current.then(async () => {
      try {
        const real = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
        saved.current = { liked, total: real };
        localStorage.setItem(LIKED_KEY, liked ? "1" : "0");
        if (turn === latest.current) setState(saved.current);
      } catch (err) {
        if (turn !== latest.current) return;
        setState(saved.current);
        setError(err instanceof Error ? err.message : "Could not save your heart.");
      }
    });
  };

  return (
    <div className="arc-heart">
      <PulseHeart
        liked={state.liked}
        count={state.total ?? 0}
        showCount={state.total !== null}
        disabled={state.total === null}
        onChange={press}
        label="Send BoardPrep a heart"
        size={28}
        pillColor="var(--card)"
        textColor="var(--ink)"
        idleColor="#9ca3af"
        idleOutline={false}
      />
      <span role="status">{error}</span>
    </div>
  );
}
