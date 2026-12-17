import type { SupabaseClient } from "@supabase/supabase-js";
import { guestStatusLabel, type PrintJobStatus } from "@/lib/print/job-status";
import { frameBackgroundOf, frameFontOf, frameTextColorOf, type CropZone, type FrameText } from "@/lib/print/layout";

export interface AlbumItem {
  photoId: string;
  thumbUrl: string | null;
  /** Full image path, signed only when the guest opens the photo. */
  fullPath: string;
  published: boolean;
  createdAt: string;
  /**
   * The part of the photo kept for the print (SCRUM-65); null for photos sent
   * before, which the agent centres.
   */
  crop: CropZone | null;
  /** The latest print request for this photo, if any. */
  print: AlbumPrint | null;
  /** The background image the photo was sent with (SCRUM-85), signed; null: none. */
  backgroundUrl?: string | null;
  /**
   * Its whole page was not made when it was sent (SCRUM-79): to ask again.
   * Photos sent before have no band text recorded and never need one.
   */
  needsPage?: boolean;
}

export interface AlbumPrint {
  status: PrintJobStatus;
  createdAt: string;
  /**
   * Waiting requests of the event before this one (SCRUM-53), for a request
   * still waiting; null otherwise, or when the count could not be read.
   */
  ahead: number | null;
  /** Green light given, by the team or automatically (SCRUM-71). */
  authorized?: boolean;
  /** The texts printed under the photo (SCRUM-61), as asked with the print. */
  frame?: FrameText | null;
}

/** Long enough to browse, short enough to be useless if copied. */
const LINK_LIFETIME_S = 60 * 60;

/** What needs the guest first: ready to collect, a problem, then the queue. */
const rank = (item: AlbumItem): number => {
  switch (item.print?.status) {
    case "DONE":
      return 0;
    case "STUCK":
    case "FAILED":
      return 1;
    case "PRINTING":
      return 2;
    case "PENDING":
      return 3;
    default:
      return 4;
  }
};

/** "2 photos avant la vôtre", or "C'est la prochaine" (UX rule 2). */
export function queueText(ahead: number): string {
  if (ahead <= 0) return "C'est la prochaine";
  return ahead === 1 ? "1 photo avant la vôtre" : `${ahead} photos avant la vôtre`;
}

/**
 * What a waiting request means for the guest: its place in the queue when it
 * could be read, otherwise "waiting for the team", or only "in the queue" once
 * it has its green light (SCRUM-71).
 */
export function waitingText(print: Pick<AlbumPrint, "ahead" | "authorized">): string {
  if (print.ahead !== null) return queueText(print.ahead);
  return guestStatusLabel("PENDING", print.authorized === true);
}

/** "1 prêt · 2 en attente": what the guest's prints are doing, in one line. */
export function printsSummary(items: AlbumItem[]): string {
  const count = (statuses: PrintJobStatus[]) =>
    items.filter((item) => item.print && statuses.includes(item.print.status)).length;
  const ready = count(["DONE"]);
  const problems = count(["STUCK", "FAILED"]);
  const printing = count(["PRINTING"]);
  const waiting = count(["PENDING"]);
  return [
    ready && `${ready} ${ready > 1 ? "prêts" : "prêt"}`,
    problems && `${problems} ${problems > 1 ? "soucis" : "souci"}`,
    printing && `${printing} en cours`,
    waiting && `${waiting} en attente`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The prints page order (SCRUM-94, Germain's decision of 2026-12-17): the
 * latest request first, whatever its state; a reprint goes back to the top.
 * Each card still says its place in the real queue. Same time: input order.
 */
export function sortPrints(items: AlbumItem[]): AlbumItem[] {
  return [...items].sort((a, b) =>
    (b.print?.createdAt ?? "").localeCompare(a.print?.createdAt ?? "")
  );
}

export function sortAlbum(items: AlbumItem[]): AlbumItem[] {
  return [...items].sort(
    (a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt)
  );
}

/** A photo can be printed if it never was, or its last request was cancelled. */
export function canPrint(item: AlbumItem): boolean {
  return item.print === null || item.print.status === "CANCELLED";
}

/** Requests the guest should hear about now, on the event home. */
export function isActive(item: AlbumItem, now = Date.now()): boolean {
  const status = item.print?.status;
  if (!status) return false;
  if (status === "PENDING" || status === "PRINTING" || status === "STUCK" || status === "FAILED") {
    return true;
  }
  // A print stays "ready" forever in the database; on the home banner it
  // fades after half an hour (assumption: collected by then).
  return status === "DONE" && now - Date.parse(item.print!.createdAt) < 30 * 60_000;
}

/**
 * The guest's own photos in this event, each with its latest print request.
 * The guest filter matters: once the gallery opens, RLS also lets a guest read
 * the photos other guests published, and those must not show up here.
 * Returns null when the network fails, so the screen keeps its last state.
 */
export async function loadAlbum(
  supabase: SupabaseClient,
  eventId: string,
  guestId: string
): Promise<AlbumItem[] | null> {
  try {
    const [photos, prints] = await Promise.all([
      supabase
        .from("photos")
        .select("id, storage_path, thumb_path, is_published, created_at, crop_x, crop_y, crop_w, crop_h, frame_line1, frame_background, frame_background_path, frame_text_color, print_path")
        .eq("event_id", eventId)
        .eq("guest_id", guestId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("print_jobs")
        .select("photo_id, status, created_at, authorized_at, frame_line1, frame_line2, frame_font")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false }),
    ]);
    if (photos.error || prints.error) return null;

    // Newest first, so the first request seen for a photo is its latest.
    const latest = new Map<string, AlbumPrint>();
    for (const job of prints.data) {
      if (!latest.has(job.photo_id)) {
        latest.set(job.photo_id, {
          status: job.status,
          createdAt: job.created_at,
          ahead: null,
          authorized: Boolean(job.authorized_at),
          frame: frameOf(job.frame_line1, job.frame_line2, job.frame_font),
        });
      }
    }

    // The place in the queue, only when something waits. Unread, the cards
    // fall back to "waiting for the team": never a reason to lose the album.
    if (Array.from(latest.values()).some((print) => print.status === "PENDING")) {
      const { data, error } = await supabase.rpc("guest_queue_positions", {
        p_event_id: eventId,
      });
      if (!error && Array.isArray(data)) {
        for (const row of data as { photo_id: string; ahead: number }[]) {
          const print = latest.get(row.photo_id);
          if (print?.status === "PENDING") print.ahead = row.ahead;
        }
      }
    }

    // The paper and colour are the photo's (SCRUM-85), the texts the request's.
    for (const row of photos.data) {
      const frame = latest.get(row.id)?.frame;
      if (frame) {
        frame.background = frameBackgroundOf(row.frame_background);
        frame.textColor = frameTextColorOf(row.frame_text_color);
      }
    }
    const backgroundOfRow = (row: { frame_background: string | null; frame_background_path: string | null }) =>
      row.frame_background === "image" ? row.frame_background_path : null;

    const paths = [
      ...photos.data.map((row) => row.thumb_path ?? row.storage_path),
      ...Array.from(new Set(photos.data.flatMap((row) => backgroundOfRow(row) ?? []))),
    ];
    let urls = new Map<string, string>();
    if (paths.length) {
      const { data } = await supabase.storage
        .from("photos")
        .createSignedUrls(paths, LINK_LIFETIME_S);
      urls = new Map(
        (data ?? []).flatMap((link) =>
          link.path && link.signedUrl ? [[link.path, link.signedUrl] as const] : []
        )
      );
    }

    return sortAlbum(
      photos.data.map((row) => ({
        photoId: row.id,
        thumbUrl: urls.get(row.thumb_path ?? row.storage_path) ?? null,
        fullPath: row.storage_path,
        published: row.is_published,
        createdAt: row.created_at,
        crop: cropOf(row),
        print: latest.get(row.id) ?? null,
        backgroundUrl: urls.get(backgroundOfRow(row) ?? "") ?? null,
        needsPage:
          Boolean(row.frame_line1) &&
          !row.print_path &&
          Date.now() - Date.parse(row.created_at) > PAGE_GRACE_MS,
      }))
    );
  } catch {
    return null;
  }
}

/** Long enough for the page made right after sending (send-photo.ts). */
const PAGE_GRACE_MS = 30_000;

/** The zone stored with the photo, or null when it has none (all or nothing). */
export function cropOf(row: {
  crop_x?: number | null;
  crop_y?: number | null;
  crop_w?: number | null;
  crop_h?: number | null;
}): CropZone | null {
  const { crop_x: x, crop_y: y, crop_w: w, crop_h: h } = row;
  if (x == null || y == null || w == null || h == null) return null;
  return { x, y, w, h };
}

/**
 * The two lines of a print request and its title's font (SCRUM-72; none:
 * Inter, as before), or null when both lines are empty.
 */
export function frameOf(
  line1: string | null | undefined,
  line2: string | null | undefined,
  font?: string | null
): FrameText | null {
  const first = line1?.trim() ? line1 : "";
  const second = line2?.trim() ? line2 : null;
  if (!first && !second) return null;
  return { line1: first, line2: second, font: frameFontOf(font) };
}

/** "Camille & Hugo · 14 juin", or null without a text. */
export function frameTextOf(
  line1: string | null | undefined,
  line2: string | null | undefined
): string | null {
  const text = [line1, line2].filter((line) => line && line.trim()).join(" · ");
  return text || null;
}
