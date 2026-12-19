/**
 * Where the guest's anonymous session lives in the browser.
 *
 * Seen on 2026-12-18 (crémaillère, first real-size test): on iPhone (Safari,
 * and once Chrome, both WebKit) the session kept by @supabase/ssr in
 * `document.cookie` disappeared a few seconds after it was created. supabase-js
 * reads the session from storage before every request, so the next requests
 * left without it and were refused (401): "Non vérifiée", no photo, no print.
 * The guests had to scan again, and the second time it held.
 *
 * Guests never need their session on the server, so no cookie at all:
 *  - the page keeps the session in memory, the reference while it is open,
 *    whatever the browser later does to its storage;
 *  - localStorage keeps a copy for a reload or a second scan;
 *  - without localStorage (strict private browsing, blocked storage) the
 *    memory alone carries the visit.
 * The admin keeps its cookie session (lib/supabase/admin-browser.ts).
 */

export const GUEST_SESSION_KEY = "the-spot-guest-session";

const memory = new Map<string, string>();
let listening = false;

function local(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Safari with storage blocked throws on the mere access.
    return null;
  }
}

/** Another tab of the event refreshed or ended the session: follow it. */
function followOtherTabs() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("storage", (event) => {
    if (!event.key || !memory.has(event.key)) return;
    if (event.newValue === null) memory.delete(event.key);
    else memory.set(event.key, event.newValue);
  });
}

export const guestSessionStorage = {
  getItem(key: string): string | null {
    followOtherTabs();
    const kept = memory.get(key);
    if (kept !== undefined) return kept;
    try {
      const saved = local()?.getItem(key) ?? null;
      if (saved !== null) memory.set(key, saved);
      return saved;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    followOtherTabs();
    memory.set(key, value);
    try {
      local()?.setItem(key, value);
    } catch {
      // Storage full or blocked: the memory carries the visit.
    }
  },
  removeItem(key: string): void {
    memory.delete(key);
    try {
      local()?.removeItem(key);
    } catch {
      // Nothing saved to remove.
    }
  },
};
