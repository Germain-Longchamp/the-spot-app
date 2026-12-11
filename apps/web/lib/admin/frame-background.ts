import { BACKGROUND_IMAGE_PX } from "@/lib/print/layout";

/** The largest file the admin may choose (SCRUM-85, Germain 2026-12-11). */
export const MAX_BACKGROUND_FILE_BYTES = 10 * 1024 * 1024;

export type PreparedBackground =
  | { kind: "ready"; file: Blob }
  | { kind: "invalid"; message: string };

const ACCEPTED = ["image/jpeg", "image/png"];

/**
 * In the admin's browser: checks the file chosen, then brings it to the
 * print's 1200 x 1800 px, cut in the middle if its proportions differ (never
 * stretched). Light enough to send; the server checks it again.
 */
export async function prepareBackground(file: File): Promise<PreparedBackground> {
  if (!ACCEPTED.includes(file.type)) {
    return { kind: "invalid", message: "Choisissez une image JPG ou PNG." };
  }
  if (file.size > MAX_BACKGROUND_FILE_BYTES) {
    return { kind: "invalid", message: "L'image est trop lourde. Choisissez un fichier de moins de 10 Mo." };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { kind: "invalid", message: "Ce fichier n'est pas une image lisible. Choisissez un JPG ou un PNG." };
  }
  const { width, height } = BACKGROUND_IMAGE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return { kind: "ready", file };
  // "Cover": the largest zone of the page's proportions, in the middle.
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const w = width / scale;
  const h = height / scale;
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  return { kind: "ready", file: blob ?? file };
}
