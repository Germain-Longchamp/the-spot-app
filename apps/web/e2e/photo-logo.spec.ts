import { test, expect, Page } from "@playwright/test";
import * as web from "../lib/print/layout";
import * as agent from "../../print-agent/src/layout";
import { layBand, measureEm } from "../../print-agent/src/band";
import { composePage } from "../../print-agent/src/compose";
import { makePageFiles } from "../lib/print/photo-page";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { inspect, near, plain, Rgb, stripes } from "./support/images";
import { takePhoto } from "./support/camera";

// SCRUM-84 — The The Spot icon, in colour, in the photo's top right corner,
// no longer in the band: the band's text gets the photo's whole width.

const PEACH: Rgb = [0xec, 0x9a, 0x62];
const BLUE: Rgb = [40, 90, 160];
const dpmm = 300 / 25.4;
const { page: sheet, photo } = web.pageLayoutPx();
const size = Math.round(web.PHOTO_LOGO.sizeMm * dpmm);
const inset = Math.round(web.PHOTO_LOGO.insetMm * dpmm);
/** The icon's square on the page, in pixels. */
const square = {
  x0: photo.left + photo.width - inset - size,
  x1: photo.left + photo.width - inset,
  y0: photo.top + inset,
  y1: photo.top + inset + size,
};

/** The pixels of a zone that are close to a colour. */
async function count(image: Buffer, color: Rgb, x0: number, x1: number, y0: number, y1: number) {
  const page = await inspect(image);
  let n = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) if (near(page.at(x, y), color, 40)) n++;
  }
  return n;
}

test.describe("règles", () => {
  test("le site et l'agent placent le logo de la même façon", () => {
    expect(agent.PHOTO_LOGO).toEqual(web.PHOTO_LOGO);
    expect(agent.bandTextWidthMm()).toBe(web.bandTextWidthMm());
  });

  test("9 mm de côté, à 3 mm des bords de la photo, le texte sur toute sa largeur", () => {
    expect(web.PHOTO_LOGO.sizeMm).toBeCloseTo(9.01, 2);
    expect(web.PHOTO_LOGO.insetMm).toBe(3);
    expect(web.bandTextWidthMm()).toBe(web.PRINT_LAYOUT.photoMm.width);
  });
});

test.describe("page composée", () => {
  /**
   * Scenario: Logo sur la photo
   *   Given une photo envoyée à l'impression
   *   Then la page imprimée porte l'icône The Spot en couleur en haut à droite de la photo
   *   And le pied ne contient plus d'icône
   */
  test("l'icône pêche en haut à droite de la photo, plus rien dans le pied", async () => {
    const image = await composePage(await plain(800, 1000, BLUE), {
      crop: null,
      frame: { line1: "Camille & Hugo" },
    });
    const bandTop = photo.top + photo.height;

    expect(await count(image, PEACH, square.x0, square.x1, square.y0, square.y1)).toBeGreaterThan(50);
    // Nowhere else: not elsewhere on the photo, not in the band.
    expect(await count(image, PEACH, photo.left, square.x0 - 2, photo.top, bandTop)).toBe(0);
    expect(await count(image, PEACH, photo.left, photo.left + photo.width, square.y1 + 2, bandTop)).toBe(0);
    // Where the icon was in the band (SCRUM-60): white now. (Not the text's
    // edges: after JPEG, a few of their pixels come close to peach.)
    expect(await count(image, PEACH, photo.left + photo.width - size - 20, sheet.width, bandTop, sheet.height)).toBe(0);
    // The photo around it is untouched.
    const page = await inspect(image);
    expect(near(page.at(square.x0 - 10, square.y0 + 10), BLUE)).toBe(true);
    expect(near(page.at(square.x1 + 4, square.y0 + 10), BLUE)).toBe(true);
  });

  /**
   * Scenario: Texte plus large
   *   Given un titre long qui était réduit à cause de l'icône
   *   Then il utilise toute la largeur du pied avant d'être réduit
   */
  test("un titre qui devait rétrécir à côté de l'icône garde maintenant sa taille", () => {
    // The room the text had beside the icon (SCRUM-60): 88 - 9.01 - 3.28 mm.
    const before = 75.7;
    const style = web.BAND.line1;
    let text = "Camille";
    while (measureEm(text, style) * style.sizeMm <= before + 1) text += " &";
    const width = measureEm(text, style) * style.sizeMm;
    expect(width).toBeGreaterThan(before);
    expect(width).toBeLessThan(web.bandTextWidthMm());

    const [line] = layBand({ line1: text });
    expect(line.text).toBe(text);
    expect(line.sizeMm).toBe(style.sizeMm);
  });

  /**
   * Scenario: Page entière
   *   Given une photo dans la galerie, « Vos tirages » ou l'export
   *   Then elle montre l'icône en haut à droite de la photo
   */
  test("la page entière de la galerie et de l'export porte l'icône sur la photo", async () => {
    const { page } = await makePageFiles(await plain(1200, 1500, BLUE), {
      id: "p1",
      storage_path: "ev/guest/p1.jpg",
      frame_line1: "Tonton Michel",
      frame_line2: null,
      frame_font: "inter",
      crop_x: 0,
      crop_y: 0,
      crop_w: 1,
      crop_h: 1,
      print_path: null,
      deleted_at: null,
    });
    expect(await count(page, PEACH, square.x0, square.x1, square.y0, square.y1)).toBeGreaterThan(50);
  });
});

test.describe("aperçu sur le téléphone", () => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    test.describe(`${viewport.width} × ${viewport.height}`, () => {
      test.use({ viewport });

      async function openReview(page: Page) {
        await mockGuestBackend(page, { event: { name: "Camille & Hugo" } });
        await mockPhotoBackend(page);
        await page.goto("/e/jeton-de-test");
        await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
        await takePhoto(page, await stripes(800, 1000, [[200, 120, 90]]));
        await expect(page.getByTestId("print-photo")).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
      }

      /**
       * Scenario: Aperçu identique au tirage
       *   Given l'écran « Votre photo »
       *   Then l'icône est au même endroit, à la même taille, que sur la page imprimée
       */
      test("l'icône au même endroit et à la même taille que sur le tirage", async ({ page }) => {
        await openReview(page);
        const sheet = (await page.getByTestId("print-page").boundingBox())!;
        const shown = (await page.getByTestId("print-photo").boundingBox())!;
        const icon = (await page.getByTestId("print-icon").boundingBox())!;
        const band = (await page.getByTestId("print-band").boundingBox())!;
        const mm = sheet.width / web.PRINT_LAYOUT.paperMm.width;

        expect(icon.width / mm).toBeCloseTo(web.PHOTO_LOGO.sizeMm, 0);
        expect(Math.abs(shown.x + shown.width - (icon.x + icon.width) - web.PHOTO_LOGO.insetMm * mm)).toBeLessThan(1);
        expect(Math.abs(icon.y - shown.y - web.PHOTO_LOGO.insetMm * mm)).toBeLessThan(1);
        // On the photo, not in the band.
        expect(icon.y + icon.height).toBeLessThan(band.y);
        await expect(page.getByTestId("print-band").getByTestId("print-icon")).toHaveCount(0);
      });
    });
  }

  test("l'icône ne gêne pas l'ouverture du tirage en grand", async ({ page }) => {
    await mockGuestBackend(page, { event: { name: "Camille & Hugo" } });
    await mockPhotoBackend(page);
    await page.goto("/e/jeton-de-test");
    await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
    await takePhoto(page, await stripes(800, 1000, [[200, 120, 90]]));
    const icon = (await page.getByTestId("print-icon").boundingBox())!;
    await page.mouse.click(icon.x + icon.width / 2, icon.y + icon.height / 2);
    const zoom = page.getByRole("dialog", { name: "Tirage en grand" });
    await expect(zoom).toBeVisible();
    await expect(zoom.getByTestId("print-icon")).toBeVisible();
  });
});
