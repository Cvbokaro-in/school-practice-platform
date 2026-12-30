"use client";

import { useEffect } from "react";

/** Loads now, then again every 15 seconds while the tab is on screen. */
export function useLive(load: () => void) {
  useEffect(() => {
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [load]);
}
