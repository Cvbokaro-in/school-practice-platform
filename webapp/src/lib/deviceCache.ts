"use client";

/*
 * "Save books on this device": the service worker (public/sw.js) keeps each book PDF on the student's device, so it comes from the
 * school server once instead of on every open. On by default. The choice lives in the same browser cache the worker reads, so
 * the worker needs no message; no saved choice means on.
 */
const PREFS_CACHE = "boardprep-prefs";
const KEY = "/__device-cache";
const BOOKS_CACHE = "boardprep-books";

export async function readDeviceCache(): Promise<boolean> {
  try {
    const hit = await (await caches.open(PREFS_CACHE)).match(KEY);
    return !hit || (await hit.text()) !== "0";
  } catch {
    return true;
  }
}

/** Turning it off also deletes the saved books, so the space comes back. */
export async function saveDeviceCache(on: boolean): Promise<void> {
  try {
    await (await caches.open(PREFS_CACHE)).put(KEY, new Response(on ? "1" : "0"));
    if (!on) await caches.delete(BOOKS_CACHE);
  } catch {
    /* no browser cache here: nothing is saved either way */
  }
}
