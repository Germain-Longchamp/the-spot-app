import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { composePage } from "../../print-agent/src/compose";
import { makePageFiles, makePhotoPage, pagePaths, type PageStore, type PhotoPageRow } from "../lib/print/photo-page";

// SCRUM-79 — The whole page of a photo, made by the web server with the print
// agent's own code.

async function photoJpeg(width = 1200, height = 1500): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 60, b: 90 } } })
    .jpeg()
    .toBuffer();
}

const row = (over: Partial<PhotoPageRow> = {}): PhotoPageRow => ({
  id: "p1",
  storage_path: "ev/guest/p1.jpg",
  frame_line1: "Tonton Michel",
  frame_line2: "14 juin",
  frame_font: "dancing",
  crop_x: 0,
  crop_y: 0,
  crop_w: 1,
  crop_h: 1,
  print_path: null,
  deleted_at: null,
  ...over,
});

/**
 * Scenario: Même rendu que le papier
 *   Then l'image complète est celle que l'agent enverrait à l'imprimante
 */
test("la page est exactement celle que l'agent envoie à l'imprimante", async () => {
  const original = await photoJpeg();
  const { page, thumb } = await makePageFiles(original, row());

  const agent = await composePage(original, {
    crop: { x: 0, y: 0, w: 1, h: 1 },
    frame: { line1: "Tonton Michel", line2: "14 juin", font: "dancing" },
  });
  expect(page.equals(agent)).toBe(true);

  // A 10 × 15 page, standing; and a light copy of it for the grids.
  const meta = await sharp(page).metadata();
  expect(meta.height! / meta.width!).toBeCloseTo(1.5, 2);
  const small = await sharp(thumb).metadata();
  expect(small.width).toBe(480);
  expect(small.height! / small.width!).toBeCloseTo(1.5, 1);
});

test("noms des fichiers : à côté de la photo", () => {
  expect(pagePaths("ev/guest/p1.jpg")).toEqual({
    page: "ev/guest/p1-print.jpg",
    thumb: "ev/guest/p1-print-thumb.jpg",
  });
});

function fakeStore(initial: PhotoPageRow | null, original: Buffer | null) {
  const uploads = new Map<string, Buffer>();
  const recorded: string[][] = [];
  const store: PageStore = {
    load: async () => initial,
    download: async () => original,
    upload: async (path, file) => {
      uploads.set(path, file);
      return true;
    },
    record: async (_id, page, thumb) => {
      recorded.push([page, thumb]);
      return true;
    },
  };
  return { store, uploads, recorded };
}

test("fabrication : la page et sa miniature sont déposées puis enregistrées", async () => {
  const logs: unknown[] = [];
  const spies = (["log", "info", "warn", "error"] as const).map((level) => {
    const original = console[level];
    console[level] = (...args: unknown[]) => logs.push(args);
    return () => (console[level] = original);
  });
  try {
    const fake = fakeStore(row(), await photoJpeg());
    expect(await makePhotoPage(fake.store, "p1")).toBe("made");
    expect(Array.from(fake.uploads.keys())).toEqual(["ev/guest/p1-print.jpg", "ev/guest/p1-print-thumb.jpg"]);
    expect(fake.recorded).toEqual([["ev/guest/p1-print.jpg", "ev/guest/p1-print-thumb.jpg"]]);
  } finally {
    spies.forEach((restore) => restore());
  }
  // Règle : aucune photo ni texte d'invité dans les journaux.
  expect(JSON.stringify(logs)).not.toContain("Tonton");
});

test("idempotent : une photo qui a sa page, supprimée ou d'avant n'est pas refaite", async () => {
  for (const [initial, expected] of [
    [row({ print_path: "ev/guest/p1-print.jpg" }), "already"],
    [row({ deleted_at: "2026-12-10T10:00:00Z" }), "skipped"],
    [row({ frame_line1: null }), "skipped"],
    [null, "skipped"],
  ] as const) {
    const fake = fakeStore(initial, await photoJpeg());
    expect(await makePhotoPage(fake.store, "p1")).toBe(expected);
    expect(fake.uploads.size).toBe(0);
  }
});

test("photo introuvable ou illisible : échec sans rien enregistrer", async () => {
  const gone = fakeStore(row(), null);
  expect(await makePhotoPage(gone.store, "p1")).toBe("failed");
  const broken = fakeStore(row(), Buffer.from("pas une image"));
  expect(await makePhotoPage(broken.store, "p1")).toBe("failed");
  expect(broken.recorded).toHaveLength(0);
});
