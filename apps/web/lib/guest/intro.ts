/**
 * The first-opening intro (SCRUM-82) is shown once per event on this phone.
 * The browser keeps the memory; without storage it may come back, never block.
 */
const key = (eventId: string) => `the-spot:intro-seen:${eventId}`;

export function introSeen(eventId: string): boolean {
  try {
    return window.localStorage.getItem(key(eventId)) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(eventId: string): void {
  try {
    window.localStorage.setItem(key(eventId), "1");
  } catch {
    // Strict private browsing: the intro may come back next time.
  }
}

/** Only on the event home, opened plainly: not on a link to another screen. */
export function shouldShowIntro(eventId: string): boolean {
  return !window.location.hash && !introSeen(eventId);
}
