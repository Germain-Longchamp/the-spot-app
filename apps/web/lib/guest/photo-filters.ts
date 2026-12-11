import { targetSize } from "@/lib/guest/photo-size";

/**
 * The photo filters of « Votre photo » (SCRUM-86). Each one is a colour
 * matrix applied pixel by pixel, on 0-255 values: the same numbers on Safari,
 * Chrome and a computer, so the thumbnail, the preview and the print agree
 * (a CSS or canvas `filter` may differ between browsers).
 *
 * A row: [r, g, b, offset] gives one output channel.
 */
export type ColorMatrix = readonly [
  readonly [number, number, number, number],
  readonly [number, number, number, number],
  readonly [number, number, number, number],
];

/** Contrast around mid-grey, folded into a matrix. */
function contrast(m: ColorMatrix, amount: number): ColorMatrix {
  const offset = 128 * (1 - amount);
  return m.map(([r, g, b, o]) => [r * amount, g * amount, b * amount, o * amount + offset] as const) as unknown as ColorMatrix;
}

const IDENTITY: ColorMatrix = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
];

// Rec. 601 luma, as most "black and white" filters.
const GREY: ColorMatrix = [
  [0.299, 0.587, 0.114, 0],
  [0.299, 0.587, 0.114, 0],
  [0.299, 0.587, 0.114, 0],
];

export const PHOTO_FILTERS = {
  none: { label: "Aucun", matrix: IDENTITY },
  bw: { label: "Noir & blanc", matrix: contrast(GREY, 1.1) },
  sepia: {
    label: "Sépia",
    matrix: [
      [0.393, 0.769, 0.189, 0],
      [0.349, 0.686, 0.168, 0],
      [0.272, 0.534, 0.131, 0],
    ],
  },
  warm: {
    label: "Chaleureux",
    matrix: [
      [1.08, 0.04, 0, 6],
      [0.02, 1.0, 0, 2],
      [0, 0, 0.88, -4],
    ],
  },
  vintage: {
    // Faded: blacks lifted, colours softened, a yellow cast.
    label: "Vintage",
    matrix: [
      [0.72, 0.2, 0.06, 22],
      [0.12, 0.72, 0.08, 18],
      [0.1, 0.14, 0.58, 14],
    ],
  },
  cine: {
    // Teal shadows, warm skin, more contrast.
    label: "Ciné",
    matrix: contrast(
      [
        [1.06, 0.02, -0.04, 0],
        [-0.02, 1.0, 0.04, 0],
        [-0.04, 0.06, 1.04, 6],
      ],
      1.15
    ),
  },
} as const satisfies Record<string, { label: string; matrix: ColorMatrix }>;

export type PhotoFilter = keyof typeof PHOTO_FILTERS;
export const PHOTO_FILTER_IDS = Object.keys(PHOTO_FILTERS) as PhotoFilter[];

/** Applies a matrix to RGBA pixels, in place. Alpha is left as it is. */
export function applyMatrix(pixels: Uint8ClampedArray, m: ColorMatrix): void {
  const [[rr, rg, rb, ro], [gr, gg, gb, go], [br, bg, bb, bo]] = m;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    // Uint8ClampedArray rounds and clamps to 0-255.
    pixels[i] = rr * r + rg * g + rb * b + ro;
    pixels[i + 1] = gr * r + gg * g + gb * b + go;
    pixels[i + 2] = br * r + bg * g + bb * b + bo;
  }
}

/** A canvas with the photo drawn at most maxSide pixels on its longer side. */
async function drawPhoto(photo: Blob, maxSide: number) {
  const bitmap = await createImageBitmap(photo);
  const { width, height } = targetSize(bitmap.width, bitmap.height, maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { canvas, context, width, height };
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("filtre"))), "image/jpeg", quality)
  );

/**
 * The photo with the filter, at the size it will be sent (send-photo.ts):
 * this is what leaves the phone. Throws if the phone cannot do it.
 */
export async function filterPhoto(photo: Blob, filter: PhotoFilter, maxSide = 2048): Promise<Blob> {
  const { canvas, context, width, height } = await drawPhoto(photo, maxSide);
  const image = context.getImageData(0, 0, width, height);
  applyMatrix(image.data, PHOTO_FILTERS[filter].matrix);
  context.putImageData(image, 0, 0);
  // High quality: send-photo compresses it once more.
  return toBlob(canvas, 0.95);
}

/** Small images of the photo in each filter, for the row of choices. */
export async function filterThumbnails(photo: Blob, side = 112): Promise<Record<PhotoFilter, string>> {
  const { canvas, context, width, height } = await drawPhoto(photo, side);
  const source = context.getImageData(0, 0, width, height);
  const out = {} as Record<PhotoFilter, string>;
  for (const id of PHOTO_FILTER_IDS) {
    const copy = new ImageData(new Uint8ClampedArray(source.data), width, height);
    applyMatrix(copy.data, PHOTO_FILTERS[id].matrix);
    context.putImageData(copy, 0, 0);
    out[id] = canvas.toDataURL("image/jpeg", 0.8);
  }
  return out;
}
