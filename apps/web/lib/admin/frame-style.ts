import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { UUID } from "@/lib/admin/events-input";
import { frameBackgroundUrl, setFrameAmbiance, type FrameStyleResult } from "@/lib/admin/events";
import type { AmbianceId } from "@/lib/print/ambiances";
import { contrastRatio } from "@/lib/print/contrast";
import {
  BACKGROUND_IMAGE_PX,
  FRAME_BACKGROUNDS,
  FRAME_TEXT_COLORS,
  frameBackgroundOf,
  frameTextColorOf,
} from "@/lib/print/layout";

/**
 * What the server accepts for a background image (SCRUM-85). The admin's
 * browser has already brought it to 1200 x 1800 px (frame-background.ts):
 * well under this; the 10 MB limit applies to the file chosen.
 */
export const MAX_BACKGROUND_UPLOAD_BYTES = 4 * 1024 * 1024;

const NOT_AN_IMAGE = "Ce fichier n'est pas une image lisible. Choisissez un JPG ou un PNG.";
const TOO_BIG = "L'image est trop lourde. Choisissez un fichier de moins de 10 Mo.";

/**
 * The image as it will be printed: 1200 x 1800 px, cut in the middle if its
 * proportions differ (never stretched), upright, in JPEG. Null if the file is
 * not an image.
 */
export async function normalizeBackground(file: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(file, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize(BACKGROUND_IMAGE_PX.width, BACKGROUND_IMAGE_PX.height, { fit: "cover", position: "centre" })
      .flatten({ background: "#FFFFFF" })
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * Sets the paper and the texts' colour of an event's next prints. With an
 * image: stored under the event's folder (a new name each time, so a photo
 * already sent keeps the image it was sent with), then chosen. Traced.
 */
export async function setFrameStyle(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  input: { background: string; textColor: string; image?: Blob | null }
): Promise<FrameStyleResult> {
  if (
    !UUID.test(eventId) ||
    !Object.prototype.hasOwnProperty.call(FRAME_BACKGROUNDS, input.background) ||
    !Object.prototype.hasOwnProperty.call(FRAME_TEXT_COLORS, input.textColor)
  ) {
    return { kind: "error" };
  }

  let path: string | null = null;
  if (input.image) {
    if (input.image.size > MAX_BACKGROUND_UPLOAD_BYTES) return { kind: "invalid", message: TOO_BIG };
    const image = await normalizeBackground(Buffer.from(await input.image.arrayBuffer()));
    if (!image) return { kind: "invalid", message: NOT_AN_IMAGE };
    path = `${eventId}/frame-background/${randomUUID()}.jpg`;
    const { error } = await client.storage
      .from("photos")
      .upload(path, image, { contentType: "image/jpeg", upsert: false });
    if (error) return { kind: "error" };
  }

  const { data, error } = await client.rpc("admin_set_frame_style", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_background: input.background,
    p_background_path: path,
    p_text_color: input.textColor,
  });
  if (error || data?.result !== "applied") {
    // Not chosen: the file would be an orphan.
    if (path) await client.storage.from("photos").remove([path]);
    if (data?.result === "invalid" && input.background === "image" && !path) {
      return { kind: "invalid", message: "Choisissez d'abord une image." };
    }
    return { kind: "error" };
  }

  const style = {
    background: frameBackgroundOf(data.frame_background),
    backgroundPath: typeof data.frame_background_path === "string" ? data.frame_background_path : null,
    textColor: frameTextColorOf(data.frame_text_color),
  };
  return { kind: "applied", style, backgroundUrl: await frameBackgroundUrl(client, style.backgroundPath) };
}

/**
 * The colour of the texts on the admin's image (« Personnalisée », SCRUM-90),
 * chosen by the contrast with the band, where the texts lie: white on a dark
 * band, ink on a light one.
 */
export async function textColorFor(image: Buffer): Promise<"white" | "ink"> {
  const { width, height } = BACKGROUND_IMAGE_PX;
  const top = Math.round(height * 0.72);
  const { channels } = await sharp(image)
    .resize(width, height, { fit: "cover" })
    .extract({ left: Math.round(width * 0.05), top, width: Math.round(width * 0.9), height: height - top })
    .stats();
  const hex = `#${channels
    .slice(0, 3)
    .map((c) => Math.round(c.mean).toString(16).padStart(2, "0"))
    .join("")}`;
  return contrastRatio(hex, FRAME_TEXT_COLORS.white.line1) >= contrastRatio(hex, FRAME_TEXT_COLORS.ink.line1)
    ? "white"
    : "ink";
}

export type AmbianceImageResult =
  | {
      kind: "applied";
      backgroundPath: string;
      textColor: "white" | "ink";
      backgroundUrl: string | null;
      frameAmbiance: AmbianceId | null;
    }
  | { kind: "invalid"; message: string }
  | { kind: "error" };

/**
 * The admin's own image (SCRUM-90): checked, made 1200 x 1800, stored under a
 * new name, its text colour chosen, then kept as « Personnalisée »; made the
 * default ambiance if asked. Traced (set_frame_style, set_frame_ambiance).
 */
export async function setAmbianceImage(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  input: { image: Blob | null; makeDefault: boolean }
): Promise<AmbianceImageResult> {
  if (!UUID.test(eventId) || !input.image) return { kind: "error" };
  if (input.image.size > MAX_BACKGROUND_UPLOAD_BYTES) return { kind: "invalid", message: TOO_BIG };
  const image = await normalizeBackground(Buffer.from(await input.image.arrayBuffer()));
  if (!image) return { kind: "invalid", message: NOT_AN_IMAGE };
  const textColor = await textColorFor(image);
  const path = `${eventId}/frame-background/${randomUUID()}.jpg`;
  const uploaded = await client.storage.from("photos").upload(path, image, { contentType: "image/jpeg", upsert: false });
  if (uploaded.error) return { kind: "error" };

  const { data, error } = await client.rpc("admin_set_frame_style", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_background: "image",
    p_background_path: path,
    p_text_color: textColor,
  });
  if (error || data?.result !== "applied") {
    await client.storage.from("photos").remove([path]);
    return { kind: "error" };
  }

  let frameAmbiance: AmbianceId | null = null;
  if (input.makeDefault) {
    const chosen = await setFrameAmbiance(client, adminUserId, eventId, "personnalisee");
    if (chosen.kind === "applied") frameAmbiance = chosen.frameAmbiance;
  }
  return {
    kind: "applied",
    backgroundPath: path,
    textColor,
    backgroundUrl: await frameBackgroundUrl(client, path),
    frameAmbiance,
  };
}
