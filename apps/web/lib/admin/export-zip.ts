import { Zip, ZipPassThrough } from "fflate";
import type { ExportFile } from "@/lib/admin/export";

/**
 * Builds the export's zip in the admin's browser (SCRUM-33). Photos are
 * fetched a few at a time and stored as they are: JPEGs do not shrink, so
 * compressing them would only cost time.
 */

/** Photos fetched at the same time. */
export const EXPORT_PARALLEL = 4;
/** Tries per photo before the export stops: a weak connection gets a second chance. */
export const EXPORT_TRIES = 3;

export interface ExportProgress {
  done: number;
  total: number;
}

export type ZipOutcome =
  | { kind: "done"; zip: Blob; added: number; missing: number }
  | { kind: "failed" };

type Fetcher = (url: string) => Promise<Response>;

/** The photo's bytes; null: the file is gone (the export goes on without it). */
async function fetchPhoto(url: string, fetcher: Fetcher): Promise<Uint8Array | null> {
  let lastError: unknown;
  for (let attempt = 0; attempt < EXPORT_TRIES; attempt++) {
    try {
      const response = await fetcher(url);
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      // Storage says the file is not there, or the link was refused: trying
      // again changes nothing.
      if (response.status >= 400 && response.status < 500) return null;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export async function buildExportZip(
  files: ExportFile[],
  onProgress: (progress: ExportProgress) => void = () => undefined,
  fetcher: Fetcher = (url) => fetch(url),
): Promise<ZipOutcome> {
  const chunks: Uint8Array[] = [];
  let zipError: Error | null = null;
  let finished = false;
  const zip = new Zip((error, chunk, final) => {
    if (error) zipError = error;
    else chunks.push(chunk);
    if (final) finished = true;
  });

  const total = files.length;
  const photos: (Uint8Array | null | undefined)[] = new Array(total);
  let next = 0;
  let written = 0;
  let done = 0;
  let added = 0;
  let failed = false;
  onProgress({ done, total });

  /** Writes, in order, the photos that have arrived: the zip keeps their order. */
  function flush() {
    while (written < total && photos[written] !== undefined) {
      const bytes = photos[written];
      if (bytes) {
        const entry = new ZipPassThrough(files[written].name);
        zip.add(entry);
        entry.push(bytes, true);
        added++;
      }
      photos[written] = null; // released once written
      written++;
    }
  }

  async function worker() {
    while (!failed && next < total) {
      const index = next++;
      try {
        photos[index] = await fetchPhoto(files[index].url, fetcher);
      } catch {
        failed = true;
        return;
      }
      done++;
      flush();
      onProgress({ done, total });
    }
  }

  await Promise.all(Array.from({ length: Math.min(EXPORT_PARALLEL, total) }, worker));
  if (failed) {
    zip.terminate();
    return { kind: "failed" };
  }
  zip.end();
  if (zipError || !finished) return { kind: "failed" };
  return {
    kind: "done",
    zip: new Blob(chunks as BlobPart[], { type: "application/zip" }),
    added,
    missing: total - added,
  };
}
