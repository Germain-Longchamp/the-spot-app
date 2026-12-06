/**
 * What guests are told about their photos (SCRUM-34). Plain information, no
 * box to tick (Germain, 2026-12-06). Draft wording: to be checked by a
 * lawyer before the salon; the contact will be added later.
 */

/** Shown at the bottom of the page: a new wording gets a new date. */
export const PHOTO_INFO_VERSION = "6 décembre 2026";

export const PHOTO_INFO_OWNER = "The Spot Memories";

/** The short message on the event's home, the first time on this phone. */
export const PHOTO_INFO_SHORT =
  "Vos photos servent à l'impression et, si vous le choisissez, à la galerie de l'événement. " +
  "Elles sont gardées environ 6 mois, puis effacées. Ni compte ni email demandé.";

/** Remembered on the phone, per wording: a new version is shown again. */
export const PHOTO_INFO_SEEN_KEY = `the-spot:photo-info-seen:${PHOTO_INFO_VERSION}`;

/** False when the browser refuses storage: the message then shows again. */
export function photoInfoSeen(): boolean {
  try {
    return window.localStorage.getItem(PHOTO_INFO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberPhotoInfoSeen(): void {
  try {
    window.localStorage.setItem(PHOTO_INFO_SEEN_KEY, "1");
  } catch {
    // Private browsing or storage blocked: shown again next time, harmless.
  }
}

/** The way back from the page to the event, when it came from one. */
export function eventPathFrom(token: string | undefined | null): string | null {
  return token && /^[A-Za-z0-9_-]{8,200}$/.test(token) ? `/e/${token}` : null;
}

export const photoInfoPath = (token: string) => `/vos-donnees?evenement=${encodeURIComponent(token)}`;
