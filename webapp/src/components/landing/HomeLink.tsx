"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { savedHome } from "@/lib/savedHome";
import Icon from "@/components/Icon";

const never = () => () => undefined;

/* Primary CTA ("Get started" by default), or "Open dashboard" for someone already signed in on this browser. */
export default function HomeLink({ className, label = "Get started" }: { className: string; label?: string }) {
  const home = useSyncExternalStore(never, savedHome, () => null);
  return (
    <Link className={className} href={home ?? "/login"}>
      {home ? "Open dashboard" : label} <Icon name="chevron" size={16} />
    </Link>
  );
}
