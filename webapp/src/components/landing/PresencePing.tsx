"use client";

import { useEffect } from "react";

/** Tells the server this landing-page visitor is still here, once a minute while the tab is visible. */
export default function PresencePing() {
  useEffect(() => {
    let id = sessionStorage.getItem("bp-presence");
    if (!id) sessionStorage.setItem("bp-presence", (id = crypto.randomUUID()));
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
        keepalive: true,
      }).catch(() => {});
    };
    ping();
    const timer = setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
    };
  }, []);
  return null;
}
