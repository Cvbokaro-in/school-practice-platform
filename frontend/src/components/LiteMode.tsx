"use client";

import { useEffect } from "react";

/* Sets the lite flag after hydration on low-end devices or when the visitor asked to save data.
   lite.css then hides the heavy background effects. */
export default function LiteMode() {
  useEffect(() => {
    try {
      const nav = navigator as Navigator & {
        connection?: { saveData?: boolean };
        deviceMemory?: number;
        brave?: boolean;
      };
      const saveData = nav.connection?.saveData;
      const low =
        saveData ||
        (!nav.brave &&
          ((nav.deviceMemory !== undefined && nav.deviceMemory <= 4) ||
            (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency <= 2)));
      const stored = localStorage.getItem("boardprep.lite");
      if (stored === "1" || (stored !== "0" && low)) {
        document.documentElement.dataset.lite = "1";
      }
    } catch {
      /* the full effects version is the fallback */
    }
  }, []);
  return null;
}
