import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID } from "@/lib/admin/events-input";

/**
 * Exporting every photo of an event (SCRUM-33). The server lists the photos
 * and signs a short-lived link for each; the admin's browser fetches them and
 * builds the zip, with its progress shown (export-zip.ts). Nothing goes
 * through our server but the list: no request outlives its time limit, even
 * with several hundred photos.
 */

/** Long enough to fetch a few hundred photos, short enough if a link leaks. */
export const EXPORT_LINK_LIFETIME_S = 15 * 60;

export interface ExportFile {
  /** Path inside the zip: "<folder>/<file>.jpg". */
  name: string;
  url: string;
}

export type ExportResult =
  | { kind: "ready"; zipName: string; files: ExportFile[] }
  | { kind: "empty" }
  | { kind: "error" };

const timeFormat = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  // Events take place in France; the server runs in UTC.
  timeZone: "Europe/Paris",
});

/** "Salon démo", 2027-01-14 → "salon-demo-2027-01-14". */
export function exportFolder(eventName: string, eventDate: string | null): string {
  const slug =
    eventName
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "evenement";
  const date = eventDate?.slice(0, 10);
  return [slug, date].filter(Boolean).join("-");
}

/**
 * Order of arrival, then the time it was sent: the 7th photo, sent at
 * 14:32:05 → "007-14h32m05.jpg". Padded so that they sort in order.
 */
export function exportFileName(index: number, total: number, sentAt: string): string {
  const width = Math.max(3, String(total).length);
  const parts = Object.fromEntries(
    timeFormat.formatToParts(new Date(sentAt)).map((part) => [part.type, part.value]),
  );
  const n = String(index + 1).padStart(width, "0");
  return `${n}-${parts.hour}h${parts.minute}m${parts.second}.jpg`;
}

interface ExportRow {
  result: string;
  event_name?: string;
  event_date?: string | null;
  photos?: { path: string; created_at: string }[];
}

export async function prepareExport(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
): Promise<ExportResult> {
  if (!UUID.test(eventId)) return { kind: "error" };
  const { data, error } = await client.rpc("admin_export_photos", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
  });
  const row = data as ExportRow | null;
  if (error || row?.result !== "applied" || !row.photos) return { kind: "error" };
  if (row.photos.length === 0) return { kind: "empty" };

  const signed = await client.storage
    .from("photos")
    .createSignedUrls(
      row.photos.map((photo) => photo.path),
      EXPORT_LINK_LIFETIME_S,
    );
  if (signed.error || !signed.data) return { kind: "error" };
  const urls = new Map(signed.data.map((link) => [link.path, link.signedUrl]));

  const folder = exportFolder(row.event_name ?? "", row.event_date ?? null);
  const total = row.photos.length;
  const files: ExportFile[] = [];
  row.photos.forEach((photo, index) => {
    const url = urls.get(photo.path);
    // A file missing from Storage has no link: left out, the rest still goes.
    if (url) files.push({ name: `${folder}/${exportFileName(index, total, photo.created_at)}`, url });
  });
  if (files.length === 0) return { kind: "error" };
  return { kind: "ready", zipName: `${folder}.zip`, files };
}
