import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { UUID } from "@/lib/admin/events-input";
import { frameBackgroundUrl, type FrameStyleResult } from "@/lib/admin/events";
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
