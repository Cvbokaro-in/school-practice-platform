"use client";

import { useEffect, useState } from "react";
import SquishSwitch from "@/components/reactbits/SquishSwitch/SquishSwitch";
import { readDeviceCache, saveDeviceCache } from "@/lib/deviceCache";

/* Profile only: keep books on this device so they open fast and the school server does less work. */
export default function DeviceCacheToggle() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    void readDeviceCache().then(setOn);
  }, []);

  function change(next: boolean) {
    setOn(next);
    void saveDeviceCache(next);
  }
  return (
    <div className="row-between">
      <div>
        <strong style={{ color: "var(--ink)" }}>Save books on this device</strong>
        <p className="muted" style={{ margin: 0 }}>Books open faster and use less internet. Turn off to free the space.</p>
      </div>
      <SquishSwitch checked={on} onChange={change} ariaLabel="Save books on this device" trackColor="color-mix(in srgb, var(--ink) 24%, transparent)" trackOnColor="var(--yellow)" thumbColor="var(--cream)" thumbOnColor="var(--navy-deep)" width={52} height={30} />
    </div>
  );
}
