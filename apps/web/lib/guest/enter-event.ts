import { ambianceList, ambianceOf, type AmbianceId } from "@/lib/print/ambiances";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reportError, setErrorEvent } from "@/lib/errors/report";
import {
  frameBackgroundOf,
  frameFontOf,
  frameTextColorOf,
  type FrameBackground,
  type FrameFont,
  type FrameTextColor,
} from "@/lib/print/layout";

export interface GuestEvent {
  id: string;
  name: string;
  /** "2027-01-21", or null when the organizer gave none. */
  eventDate: string | null;
  /** The event has a gallery: guests may choose to publish. */
  galleryEnabled: boolean;
  /** The gallery is open: guests may look at it. */
  galleryVisible: boolean;
  /** Line 1 of the print's band: the organiser's text, or the name (SCRUM-62). */
  frameTitle: string;
  /** The title's font on the print (SCRUM-72). */
  frameFont: FrameFont;
  /** The paper of the prints and its image in Storage, the texts' colour (SCRUM-85). */
  frameBackground: FrameBackground;
  frameBackgroundPath: string | null;
  frameTextColor: FrameTextColor;
  /** The guests may choose a filter on « Votre photo » (SCRUM-86). */
  photoFilters: boolean;
  /** The guests may import a photo from their phone (SCRUM-92, off by default). */
  photoImport: boolean;
  /** The guests write only the second line; the title is the organiser's (SCRUM-87). */
  frameTitleLocked: boolean;
  /** The default ambiance, and the others the guests may choose (SCRUM-88, 90, 89). */
  frameAmbiance: AmbianceId | null;
  offeredAmbiances: AmbianceId[];
}

export type EntryOutcome =
  | { kind: "joined"; event: GuestEvent; guestId: string }
  | { kind: "invalid" | "closed" | "connection_lost" };

/** Reuses the session of this browser: a second scan is the same guest. */
async function ensureSession(supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  if (data.session) return true;
  const { error } = await supabase.auth.signInAnonymously();
  if (error) {
    // Seen on 2026-11-04: anonymous sign-ins switched off in Supabase looked
    // like a network problem to everybody. The code tells them apart.
    reportError(`Connexion anonyme refusée : ${error.code ?? error.status ?? error.message}`);
  }
  return !error;
}

export async function enterEvent(
  supabase: SupabaseClient,
  token: string
): Promise<EntryOutcome> {
  // No cookie needed any more (see lib/supabase/guest-storage.ts): a browser
  // blocking cookies or storage still lets the guest in, for this visit.
  try {
    const entry = await supabase.rpc("get_event_entry", { p_token: token });
    if (entry.error) return { kind: "connection_lost" };
    if (entry.data === "invalid") return { kind: "invalid" };
    if (entry.data === "closed") return { kind: "closed" };

    if (!(await ensureSession(supabase))) return { kind: "connection_lost" };

    const { data, error } = await supabase.rpc("join_event", {
      p_token: token,
    });
    if (error) return { kind: "connection_lost" };
    if (data?.result === "closed") return { kind: "closed" };
    if (data?.result !== "joined") return { kind: "invalid" };

    setErrorEvent(data.event.id);
    return {
      kind: "joined",
      guestId: data.guest_id,
      event: {
        id: data.event.id,
        name: data.event.name,
        eventDate: data.event.event_date ?? null,
        galleryEnabled: data.event.gallery_enabled ?? false,
        galleryVisible: data.event.gallery_visible,
        frameTitle: data.event.frame_title || data.event.name,
        frameFont: frameFontOf(data.event.frame_font),
        frameBackground: frameBackgroundOf(data.event.frame_background),
        frameBackgroundPath: data.event.frame_background_path ?? null,
        frameTextColor: frameTextColorOf(data.event.frame_text_color),
        // Absent from servers before SCRUM-86: on, as the default.
        photoFilters: data.event.photo_filters !== false,
        // Absent from servers before SCRUM-92: no import, as the default.
        photoImport: data.event.photo_import === true,
        // Absent from servers before SCRUM-87: editable, as before.
        frameTitleLocked: data.event.frame_title_locked === true,
        frameAmbiance: ambianceOf(data.event.frame_ambiance),
        offeredAmbiances: ambianceList(data.event.offered_ambiances),
      },
    };
  } catch {
    return { kind: "connection_lost" };
  }
}
