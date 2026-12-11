import type { FrameBackground, FrameFont, FrameTextColor } from "@/lib/print/layout";

/**
 * Ambiances (SCRUM-88, Germain 2026-12-11): ready-made styles of the print,
 * a paper, a colour for the texts and a font, rather than three settings to
 * compose. The same list is in the database (public.ambiances, checked by a
 * test), which fills the photo's style from it: the agent and the page read
 * that style as before. The images lie in Storage under ambiances/ for the
 * print, and in public/ambiances for the preview (a light copy).
 *
 * « Personnalisée » is the event's own image (SCRUM-85), with the colour
 * chosen for it; it exists only when the admin sent one.
 */
export const AMBIANCES = {
  classique: { label: "Classique", background: "white", textColor: "raspberry", font: "inter", image: false },
  creme: { label: "Crème", background: "cream", textColor: "raspberry", font: "inter", image: false },
  solaire: { label: "Solaire", background: "image", textColor: "white", font: "dancing", image: true },
  aube: { label: "Aube", background: "image", textColor: "white", font: "abril", image: true },
  crepuscule: { label: "Crépuscule", background: "image", textColor: "white", font: "dancing", image: true },
  riviera: { label: "Riviera", background: "image", textColor: "white", font: "inter", image: true },
  sauge: { label: "Sauge", background: "image", textColor: "ink", font: "courier", image: true },
  nuit_ete: { label: "Nuit d'été", background: "image", textColor: "white", font: "abril", image: true },
  cerise: { label: "Cerise", background: "image", textColor: "white", font: "dancing", image: true },
  personnalisee: { label: "Personnalisée", background: "image", textColor: null, font: "inter", image: false },
} as const satisfies Record<
  string,
  { label: string; background: FrameBackground; textColor: FrameTextColor | null; font: FrameFont; image: boolean }
>;

export type AmbianceId = keyof typeof AMBIANCES;

/** In the library's order. */
export const AMBIANCE_IDS = Object.keys(AMBIANCES) as AmbianceId[];

/** Missing or unknown: none (the event's own style). */
export function ambianceOf(value: unknown): AmbianceId | null {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(AMBIANCES, value)
    ? (value as AmbianceId)
    : null;
}

/** Where the print's image lies in the photos bucket; null without one of its own. */
export function ambianceStoragePath(id: AmbianceId): string | null {
  return AMBIANCES[id].image ? `ambiances/${id}.jpg` : null;
}

/** The light copy for the phone's preview (400 x 600), served by the app. */
export function ambiancePreviewSrc(id: AmbianceId): string | null {
  return AMBIANCES[id].image ? `/ambiances/${id}-apercu.jpg` : null;
}

/** How an ambiance looks on a preview; « Personnalisée » takes the event's image and colour. */
export function ambianceLook(
  id: AmbianceId,
  custom: { textColor: FrameTextColor; imageUrl: string | null }
): { background: FrameBackground; textColor: FrameTextColor; font: FrameFont; backgroundSrc: string | null } {
  const ambiance = AMBIANCES[id];
  if (id === "personnalisee") {
    return { background: "image", textColor: custom.textColor, font: ambiance.font, backgroundSrc: custom.imageUrl };
  }
  return {
    background: ambiance.background,
    textColor: ambiance.textColor ?? "raspberry",
    font: ambiance.font,
    backgroundSrc: ambiancePreviewSrc(id),
  };
}

/** Known ambiances only, in the library's order, without repeats. */
export function ambianceList(value: unknown): AmbianceId[] {
  if (!Array.isArray(value)) return [];
  return AMBIANCE_IDS.filter((id) => value.includes(id));
}
