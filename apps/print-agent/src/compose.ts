import sharp from "sharp";
import { bandLayers } from "./band";
import {
  centerCrop,
  CropZone,
  FRAME_BACKGROUNDS,
  frameBackgroundOf,
  FrameText,
  pageLayoutPx,
  PRINT_LAYOUT,
} from "./layout";

export interface ComposeOptions {
  /** The zone chosen on the phone; null for photos sent before SCRUM-65. */
  crop: CropZone | null;
  /** The texts of the band below the photo (SCRUM-60); null: band left white. */
  frame?: FrameText | null;
  /**
   * The event's background image (SCRUM-85), when the frame asks for one;
   * missing or unreadable: the paper stays white, the print still goes out.
   */
  backgroundImage?: Buffer | null;
  /** Some drivers take the page lying down: turned a quarter, same print. */
  landscape?: boolean;
  dpi?: number;
}

/** The composition failed: the job goes to the team, never printed bare. */
export class CompositionError extends Error {}

/** "#F6EEE3" → sharp's colour. */
function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/**
 * The background image filling the page (SCRUM-85): cut in the middle if its
 * proportions differ, never stretched. Null if it cannot be read.
 */
async function backgroundLayer(image: Buffer, width: number, height: number): Promise<Buffer | null> {
  try {
    return await sharp(image).rotate().resize(width, height, { fit: "cover", position: "centre" }).toBuffer();
  } catch {
    return null;
  }
}

/**
 * The page sent to the printer (SCRUM-65): the zone of the photo kept on the
 * phone, cut out and set on the paper with the Polaroid borders, the texts
 * in the band below (SCRUM-60) and the icon on the photo (SCRUM-84). The
 * paper is white, cream or the event's image (SCRUM-85).
 */
export async function composePage(image: Buffer, options: ComposeOptions): Promise<Buffer> {
  const dpi = options.dpi ?? PRINT_LAYOUT.dpi;
  const { page, photo } = pageLayoutPx(dpi);
  try {
    // Upright first: the zone was chosen on the photo as the phone showed it.
    const upright = await sharp(image).rotate().toBuffer({ resolveWithObject: true });
    const { width, height } = upright.info;
    const zone = options.crop ?? centerCrop(width, height);

    const left = Math.min(width - 1, Math.max(0, Math.round(zone.x * width)));
    const top = Math.min(height - 1, Math.max(0, Math.round(zone.y * height)));
    const cut = {
      left,
      top,
      width: Math.max(1, Math.min(width - left, Math.round(zone.w * width))),
      height: Math.max(1, Math.min(height - top, Math.round(zone.h * height))),
    };

    const picture = await sharp(upright.data)
      .extract(cut)
      // The zone has the photo's proportions already: "cover" only absorbs
      // the rounding of a pixel or two.
      .resize(photo.width, photo.height, { fit: "cover" })
      .toBuffer();

    const background = frameBackgroundOf(options.frame?.background);
    const under =
      background === "image" && options.backgroundImage
        ? await backgroundLayer(options.backgroundImage, page.width, page.height)
        : null;

    let result = sharp({
      create: {
        width: page.width,
        height: page.height,
        channels: 3,
        background: rgb(FRAME_BACKGROUNDS[background].color),
      },
    }).composite([
      ...(under ? [{ input: under, left: 0, top: 0 }] : []),
      { input: picture, left: photo.left, top: photo.top },
      ...(options.frame ? await bandLayers(options.frame, dpi) : []),
    ]);

    if (options.landscape) {
      result = sharp(await result.png().toBuffer()).rotate(90);
    }
    return await result.jpeg({ quality: 95 }).withMetadata({ density: dpi }).toBuffer();
  } catch (error) {
    throw new CompositionError(
      error instanceof Error ? error.message : "mise en page impossible"
    );
  }
}
