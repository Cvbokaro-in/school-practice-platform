"use client";

import { useEffect, useState } from "react";
import SquishSwitch from "@/components/reactbits/SquishSwitch/SquishSwitch";

/* Dark is the default. The choice is saved in a cookie so the server paints the right theme. ReactBits Squish Switch. */
export default function ThemeToggle() {
  const [light, setLight] = useState(false);

  useEffect(() => {
    setLight(document.documentElement.dataset.theme === "light");
  }, []);

  function change(next: boolean) {
    setLight(next);
    const theme = next ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try {
      document.cookie = `boardprep.theme=${theme}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      /* the choice just is not remembered */
    }
  }

  return (
    <span
      className="theme-switch"
      title={light ? "Light theme" : "Dark theme"}
      onClick={(e) => {
        if (e.target === e.currentTarget) change(!light);
      }}
    >
      <SquishSwitch
        checked={light}
        onChange={change}
        ariaLabel="Light theme"
        trackColor="color-mix(in srgb, var(--ink) 24%, transparent)"
        trackOnColor="var(--yellow)"
        thumbColor="var(--cream)"
        thumbOnColor="var(--navy-deep)"
        width={52}
        height={30}
      />
    </span>
  );
}