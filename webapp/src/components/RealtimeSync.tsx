"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { getAuthSession, renewAccessToken } from "@/lib/authSession";
import { supabase, supabaseConfigured } from "@/lib/supabase";

/*
 * Only tables that a component listens to (useRealtimeSync), because Supabase checks every change against every open page.
 * Listening to the study-time tables meant thousands of students' own saves came back to them, and to every admin, all day.
 */
export const REALTIME_TABLES = ["announcements"] as const;

export type RealtimeTable = (typeof REALTIME_TABLES)[number];
export type RealtimeChange = {
  table: RealtimeTable;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Record<string, unknown> | null;
  old: Record<string, unknown> | null;
};

const REALTIME_EVENT = "boardprep:realtime-change";

export function useRealtimeProvider(enabled: boolean) {
  const router = useRouter();

  useEffect(() => {
    if (!enabled || !supabaseConfigured()) return;

    let cancelled = false;
    let channel: ReturnType<ReturnType<typeof supabase>["channel"]> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let authRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let pending: RealtimeChange[] = [];

    const flush = () => {
      flushTimer = null;
      if (cancelled || pending.length === 0) return;
      const changes = pending;
      pending = [];
      window.dispatchEvent(new CustomEvent<RealtimeChange[]>(REALTIME_EVENT, { detail: changes }));
      router.refresh();
    };

    void (async () => {
      try {
        const auth = await getAuthSession();
        if (cancelled || !auth?.accessToken) return;

        const client = supabase();
        client.realtime.setAuth(auth.accessToken);
        const refreshRealtimeAuth = async () => {
          try {
            renewAccessToken();
            const renewed = await getAuthSession();
            if (cancelled) return;
            if (!renewed?.accessToken) {
              console.error("[realtime] could not renew the authenticated session");
              return;
            }
            client.realtime.setAuth(renewed.accessToken);
            const untilExpiry = renewed.expiresAt * 1000 - Date.now() - 5 * 60 * 1000;
            authRefreshTimer = setTimeout(
              refreshRealtimeAuth,
              Math.max(60_000, Math.min(45 * 60 * 1000, untilExpiry))
            );
          } catch (error) {
            console.error("[realtime] failed to refresh the authenticated session:", error);
          }
        };
        const untilExpiry = auth.expiresAt * 1000 - Date.now() - 5 * 60 * 1000;
        authRefreshTimer = setTimeout(
          refreshRealtimeAuth,
          Math.max(60_000, Math.min(45 * 60 * 1000, untilExpiry))
        );
        channel = client.channel("boardprep-public-realtime");

        for (const table of REALTIME_TABLES) {
          channel.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
            pending.push({
              table,
              eventType: payload.eventType,
              new: payload.new ?? null,
              old: payload.old ?? null,
            });
            if (flushTimer) clearTimeout(flushTimer);
            flushTimer = setTimeout(flush, 150);
          });
        }

        channel.subscribe((status, error) => {
          if (status === "SUBSCRIBED" && process.env.NODE_ENV === "development") {
            console.info(`[realtime] subscribed to ${REALTIME_TABLES.length} public tables`);
          }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.error("[realtime] subscription failed:", error ?? status);
          }
        });
      } catch (error) {
        if (!cancelled) console.error("[realtime] could not start subscriptions:", error);
      }
    })();

    return () => {
      cancelled = true;
      if (flushTimer) clearTimeout(flushTimer);
      if (authRefreshTimer) clearTimeout(authRefreshTimer);
      pending = [];
      if (channel) {
        void supabase()
          .removeChannel(channel)
          .catch((error: unknown) => console.error("[realtime] could not remove channel:", error));
      }
    };
  }, [enabled, router]);
}

export function useRealtimeSync(
  tables: readonly RealtimeTable[],
  onChange: (changes: RealtimeChange[]) => void
) {
  const callbackRef = useRef(onChange);
  const tableKey = tables.join("|");

  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const subscribedTables = new Set(tableKey.split("|"));
    const handleChange = (event: Event) => {
      const changes = (event as CustomEvent<RealtimeChange[]>).detail.filter((change) =>
        subscribedTables.has(change.table)
      );
      if (changes.length > 0) callbackRef.current(changes);
    };
    window.addEventListener(REALTIME_EVENT, handleChange);
    return () => window.removeEventListener(REALTIME_EVENT, handleChange);
  }, [tableKey]);
}
