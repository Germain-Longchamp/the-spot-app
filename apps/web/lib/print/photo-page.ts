import path from "node:path";
import sharp from "sharp";
import { setAssetsDir } from "../../../print-agent/src/band";
import { composePage } from "../../../print-agent/src/compose";
import {
  frameBackgroundOf,
  frameFontOf,
  frameTextColorOf,
  type CropZone,
  type FrameText,
} from "../../../print-agent/src/layout";

/**
 * The whole page of a photo (SCRUM-79): photo, Polaroid borders and band, made
 * once by the server with the print agent's own code, so that the gallery,
 * the downloads, the export and the paper are the same picture. Kept beside
 * the photo in Storage; the bare file stays for the printer.
 */

// The agent's fonts and icon, traced into the server bundle (next.config.mjs).
setAssetsDir(path.join(process.cwd(), "..", "print-agent", "assets"));

/** Side of the gallery's light image, as the photos' thumbnails (photo-size.ts). */
const THUMB_WIDTH_PX = 480;

export interface PhotoPageRow {
  id: string;
  storage_path: string;
  frame_line1: string | null;
  frame_line2: string | null;
  frame_font: string | null;
  /** The paper and the texts' colour of the moment (SCRUM-85); absent: as before. */
  frame_background?: string | null;
  frame_background_path?: string | null;
  frame_text_color?: string | null;
  crop_x: number | null;
  crop_y: number | null;
  crop_w: number | null;
  crop_h: number | null;
  print_path: string | null;
  deleted_at: string | null;
}

/** "ev/guest/id.jpg" → "ev/guest/id-print.jpg" and "ev/guest/id-print-thumb.jpg". */
export function pagePaths(storagePath: string): { page: string; thumb: string } {
  const base = storagePath.replace(/\.jpg$/i, "");
  return { page: `${base}-print.jpg`, thumb: `${base}-print-thumb.jpg` };
}

/** The band as the agent reads it from a print request (supabase-store.ts). */
export function frameOfRow(
  row: Pick<PhotoPageRow, "frame_line1" | "frame_line2" | "frame_font" | "frame_background" | "frame_text_color">
): FrameText | null {
  if (!row.frame_line1?.trim()) return null;
  return {
    line1: row.frame_line1,
    line2: row.frame_line2,
    font: frameFontOf(row.frame_font),
    background: frameBackgroundOf(row.frame_background),
    textColor: frameTextColorOf(row.frame_text_color),
  };
}

/** The background image to fetch, only when the photo's paper is one (SCRUM-85). */
export function backgroundPathOfRow(row: Pick<PhotoPageRow, "frame_background" | "frame_background_path">): string | null {
  return frameBackgroundOf(row.frame_background) === "image" && row.frame_background_path
    ? row.frame_background_path
    : null;
}

function cropOfRow(row: PhotoPageRow): CropZone | null {
  const { crop_x: x, crop_y: y, crop_w: w, crop_h: h } = row;
  if (x == null || y == null || w == null || h == null) return null;
  return { x, y, w, h };
}

/** The page, as the agent sends it to the printer, and its light version. */
export async function makePageFiles(
  original: Buffer,
  row: PhotoPageRow,
  backgroundImage: Buffer | null = null
): Promise<{ page: Buffer; thumb: Buffer }> {
  const page = await composePage(original, { crop: cropOfRow(row), frame: frameOfRow(row), backgroundImage });
  const thumb = await sharp(page).resize({ width: THUMB_WIDTH_PX }).jpeg({ quality: 75 }).toBuffer();
  return { page, thumb };
}

/** The little of Supabase this needs, so that tests can stand in for it. */
export interface PageStore {
  load(photoId: string): Promise<PhotoPageRow | null>;
  download(path: string): Promise<Buffer | null>;
  upload(path: string, file: Buffer): Promise<boolean>;
  /** Records the paths, only if no page was recorded meanwhile. */
  record(photoId: string, page: string, thumb: string): Promise<boolean>;
}

export type PageResult = "made" | "already" | "skipped" | "failed";

/**
 * Makes and records the page of a photo. Safe to call again: a photo that has
 * its page, was removed, or was sent before SCRUM-79 (no band text recorded)
 * is left as it is. Never logs the photo or its texts.
 */
export async function makePhotoPage(store: PageStore, photoId: string): Promise<PageResult> {
  try {
    const row = await store.load(photoId);
    if (!row || row.deleted_at) return "skipped";
    if (row.print_path) return "already";
    if (!row.frame_line1) return "skipped";

    const original = await store.download(row.storage_path);
    if (!original) return "failed";
    // Unreadable background: white paper, as on the printer (compose.ts).
    const backgroundPath = backgroundPathOfRow(row);
    const background = backgroundPath ? await store.download(backgroundPath) : null;
    const files = await makePageFiles(original, row, background);
    const paths = pagePaths(row.storage_path);
    if (!(await store.upload(paths.page, files.page))) return "failed";
    if (!(await store.upload(paths.thumb, files.thumb))) return "failed";
    return (await store.record(photoId, paths.page, paths.thumb)) ? "made" : "already";
  } catch {
    return "failed";
  }
}
