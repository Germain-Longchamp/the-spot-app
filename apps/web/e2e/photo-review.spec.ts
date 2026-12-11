import { test, expect, Page } from "@playwright/test";
import { fakeJob, mockAlbum } from "./support/album-mocks";
import { takePhoto } from "./support/camera";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { stripes } from "./support/images";

// SCRUM-75 — the « Votre photo » screen: the print as big as it can be, its
// text edited from the print, a one-line printer badge, « Garder pour plus tard ».

const HOME = "/e/jeton-de-test";

async function openReview(
  page: Page,
  backend: Parameters<typeof mockPhotoBackend>[1] = {}
) {
  await mockGuestBackend(page, {
    event: { frame_title: "Camille & Hugo", gallery_enabled: true, gallery_visible: true },
  });
  const calls = await mockPhotoBackend(page, backend);
  await page.goto(HOME);
  await takePhoto(page, await stripes(800, 1000, [[200, 120, 90], [40, 90, 160]]));
  await expect(page.getByTestId("print-photo")).toBeVisible();
  // The screen's entrance animation moves and scales it: measure after.
  await page.waitForTimeout(600);
  return calls;
}

const badge = (page: Page) => page.locator("header").getByTestId("printer-status");
const printButton = (page: Page) => page.getByRole("button", { name: "Imprimer", exact: true });
const keep = (page: Page) => page.getByRole("button", { name: "Garder pour plus tard" });

/**
 * Scenario: Tirage en grand
 *   Given un invité qui vient de prendre une photo, sur un téléphone de 390 × 844
 *   Then le tirage occupe toute la hauteur libre entre l'en-tête et les actions, sans être coupé
 *   And sur un téléphone de 320 × 568, le tirage, la pastille et toutes les actions restent visibles sans défiler
 */
for (const size of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(`${size.width} × ${size.height} : le tirage prend toute la place libre, tout est visible`, async ({ page }) => {
    await page.setViewportSize(size);
    await openReview(page);

    const sheet = (await page.getByTestId("print-page").boundingBox())!;
    const header = (await page.locator("header").boundingBox())!;
    // Down to the row of filters (SCRUM-86), above the actions.
    const footer = (await page.getByTestId("photo-filters").boundingBox())!;
    expect(footer.y + footer.height).toBeLessThanOrEqual((await page.getByTestId("review-actions").boundingBox())!.y);
    const room = { width: size.width, height: footer.y - (header.y + header.height) };

    // Whole, and as big as the room allows: it touches the room on one side
    // (the grey table's padding and the screen's gaps aside).
    expect(sheet.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(footer.y + 1);
    const byHeight = sheet.height / room.height;
    const byWidth = sheet.width / room.width;
    expect(Math.max(byHeight, byWidth)).toBeGreaterThan(0.85);

    for (const locator of [
      page.getByTestId("print-page"),
      badge(page),
      page.getByRole("button", { name: "Reprendre la photo" }),
      page.getByTestId("frame-text-edit"),
      page.getByText("Galerie", { exact: true }),
      page.getByRole("checkbox", { name: "Ajouter à la galerie" }),
      printButton(page),
      keep(page),
      page.getByText("Plus tard", { exact: true }),
    ]) {
      await expect(locator).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(false);
  });
}

/**
 * Scenario: Modifier le texte depuis le tirage
 *   When l'invité touche le bouton crayon ou la bande de texte du tirage
 *   Then un panneau s'ouvre par le bas avec « Votre petit mot » et « Deuxième ligne (facultative) »
 *   And le tirage reste visible et suit chaque frappe
 *   And « C'est bon » ferme le panneau et garde le texte
 */
/** The drawn width of the title, not its box (which runs to the band's end). */
const textWidth = (page: Page) =>
  page.getByTestId("print-line1").evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width;
  });

test("le crayon sur le tirage ouvre le texte, le tirage suit, « C'est bon » le garde", async ({ page }) => {
  await openReview(page);
  // The old line under the print is gone.
  await expect(page.getByRole("button", { name: /Modifier votre texte/ })).toHaveCount(0);

  const pencil = page.getByRole("button", { name: "Modifier le texte du tirage" });
  await expect(pencil).toBeVisible();
  // In the band, right after the title (SCRUM-83), within the band (SCRUM-84).
  const title = (await page.getByTestId("print-line1").boundingBox())!;
  const band = (await page.getByTestId("print-band").boundingBox())!;
  const circle = (await page.getByTestId("frame-text-edit-circle").boundingBox())!;
  expect(circle.x).toBeGreaterThanOrEqual(title.x + (await textWidth(page)) - 1);
  expect(circle.x + circle.width).toBeLessThanOrEqual(band.x + band.width + 0.5);
  expect(Math.abs(circle.y + circle.height / 2 - (title.y + title.height / 2))).toBeLessThanOrEqual(2);
  // A target big enough for a thumb.
  expect((await pencil.boundingBox())!.width).toBeGreaterThanOrEqual(44);

  await pencil.click();
  const editor = page.getByTestId("frame-text-editor");
  await expect(page.getByLabel("Votre petit mot")).toBeVisible();
  await expect(page.getByLabel("Deuxième ligne (facultative)")).toBeVisible();
  // From the bottom: under the print.
  expect((await editor.boundingBox())!.y).toBeGreaterThan(
    (await page.getByTestId("print-page").boundingBox())!.y
  );
  // While writing, no pencil.
  await expect(pencil).toHaveCount(0);

  await page.getByLabel("Votre petit mot").fill("Tonton Michel");
  await expect(page.getByTestId("print-line1")).toHaveText("Tonton Michel");
  await expect(page.getByTestId("print-page")).toBeInViewport();

  await page.getByRole("button", { name: "C'est bon" }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByTestId("print-line1")).toHaveText("Tonton Michel");
  await expect(printButton(page)).toBeVisible();
});

test("toucher la bande du tirage ouvre aussi le texte", async ({ page }) => {
  await openReview(page);
  await page.getByTestId("print-band-edit").click();
  await expect(page.getByLabel("Votre petit mot")).toHaveValue("Camille & Hugo");
});

test("toucher la photo l'ouvre toujours en grand", async ({ page }) => {
  await openReview(page);
  await page.getByRole("button", { name: "Voir le tirage en grand" }).click();
  await expect(page.getByLabel("Votre petit mot")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
});

/**
 * Scenario: Pastille compacte
 *   Given l'ordinateur d'impression ne donne plus signe de vie
 *   Then il voit une icône d'imprimante, un point rouge et « Indisponible » sur une seule ligne
 *   And en touchant la pastille, il lit « L'impression est momentanément indisponible »
 */
test("pastille compacte : icône, point rouge, « Indisponible », la phrase d'un appui", async ({ page }) => {
  await openReview(page, { printerOnline: false });

  await expect(badge(page)).toHaveText("Indisponible");
  await expect(badge(page).locator("svg")).toHaveCount(1);
  await expect(badge(page).getByTestId("printer-dot")).toHaveClass(/bg-danger/);
  expect(await badge(page).evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
  // Read out in full.
  await expect(badge(page)).toHaveAccessibleName("Imprimante : L'impression est momentanément indisponible.");

  await badge(page).click();
  await expect(page.getByTestId("printer-status-detail")).toHaveText(
    "L'impression est momentanément indisponible."
  );
  await badge(page).click();
  await expect(page.getByTestId("printer-status-detail")).toHaveCount(0);
});

test("impressions en pause : « En pause », point gris", async ({ page }) => {
  await openReview(page, { availability: "paused" });
  await expect(badge(page)).toHaveText("En pause");
  await expect(badge(page).getByTestId("printer-dot")).toHaveClass(/bg-muted/);
  await badge(page).click();
  await expect(page.getByTestId("printer-status-detail")).toHaveText("Les impressions reprennent bientôt.");
  // « Garder pour plus tard » stays possible.
  await expect(keep(page)).toBeEnabled();
});

test("la phrase se referme seule", async ({ page }) => {
  await openReview(page);
  await page.clock.install();
  await badge(page).click();
  await expect(page.getByTestId("printer-status-detail")).toHaveText("L'imprimante est prête.");
  await page.clock.runFor(5000);
  await expect(page.getByTestId("printer-status-detail")).toHaveCount(0);
});

/**
 * Scenario: Même pastille partout
 *   Given l'imprimante est prête
 *   When l'invité ouvre « Votre photo », « Vos tirages », le tirage en plein écran ou la visionneuse de la galerie
 *   Then il voit la même pastille « Prête » avec un point vert
 * (« Vos tirages » et la visionneuse : my-photos.spec.ts et gallery-viewer.spec.ts.)
 */
test("« Prête », point vert, sur « Votre photo » puis après la demande", async ({ page }) => {
  await openReview(page);
  await expect(badge(page)).toHaveText("Prête");
  await expect(badge(page).getByTestId("printer-dot")).toHaveClass(/bg-success/);

  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "C'est parti pour l'impression !" })).toBeVisible();
  await expect(page.getByTestId("printer-status")).toHaveText("Prête");
});

test("« Vos tirages » : la même pastille", async ({ page }) => {
  await mockGuestBackend(page);
  await mockAlbum(page, { photos: [{ id: "a" }], jobs: [fakeJob("j1", "PENDING", "a")] });
  await page.goto(HOME);
  await page.getByTestId("print-banner").click();
  const status = page.getByTestId("printer-status");
  await expect(status).toHaveText("Prête");
  await expect(status.getByTestId("printer-dot")).toHaveClass(/bg-success/);
  // Scenario: Rien d'ajouté au tirage — no pencil on the cards.
  await expect(page.getByTestId("frame-text-edit")).toHaveCount(0);
  await expect(page.getByTestId("print-band-edit")).toHaveCount(0);
});

/**
 * Scenario: Garder pour plus tard
 *   When l'invité touche « Garder pour plus tard »
 *   Then la photo est envoyée sans demande d'impression
 *   And il la retrouve ensuite dans ses photos, d'où il peut l'imprimer
 */
test("« Garder pour plus tard » envoie la photo sans demande d'impression", async ({ page }) => {
  const calls = await openReview(page);
  await expect(page.getByRole("button", { name: "Valider sans imprimer" })).toHaveCount(0);

  await keep(page).click();

  await expect(page.getByRole("heading", { name: "Photo enregistrée" })).toBeVisible();
  // SCRUM-78: the hint left the review screen, said once the photo is kept.
  await expect(page.getByRole("status").filter({ hasText: "Vous pourrez l'imprimer plus tard depuis vos photos." })).toBeVisible();
  expect(calls.registers).toHaveLength(1);
  expect(calls.prints).toHaveLength(0);
  // Still printable from here, and the print shown carries no pencil.
  await expect(printButton(page)).toBeEnabled();
  await expect(page.getByTestId("frame-text-edit")).toHaveCount(0);
});

/**
 * SCRUM-78 — Scenario: Tirage le plus grand possible / Actions sans barre / Petit téléphone
 *   Then le tirage occupe toute la hauteur entre l'en-tête et la rangée d'actions
 *   And la rangée est sur le même fond que derrière le tirage, sans bordure ni séparation
 *   And on voit à gauche « Galerie », à droite « Plus tard » puis « Imprimer », sur une seule rangée
 */
for (const size of [
  { width: 390, height: 844, before: 556 },
  { width: 320, height: 568, before: 264 },
]) {
  test(`${size.width} × ${size.height} : actions flottantes sur le fond du tirage, tirage plus grand`, async ({ page }) => {
    await page.setViewportSize(size);
    await openReview(page);

    const table = page.getByTestId("print-table");
    const row = page.getByTestId("review-actions");
    // On the grey table, under the print: no bar, no border, no shadow of its own.
    await expect(table.getByTestId("review-actions")).toHaveCount(1);
    for (const el of [row]) {
      const style = await el.evaluate((node) => {
        const s = getComputedStyle(node);
        return { bg: s.backgroundColor, shadow: s.boxShadow, border: s.borderTopWidth };
      });
      expect(style).toEqual({ bg: "rgba(0, 0, 0, 0)", shadow: "none", border: "0px" });
    }
    await expect(page.locator(".shadow-bar")).toHaveCount(0);

    // One row: Galerie on the left, then Plus tard, then Imprimer on the right.
    const gallery = (await page.getByText("Galerie", { exact: true }).boundingBox())!;
    const later = (await keep(page).boundingBox())!;
    const print = (await printButton(page).boundingBox())!;
    const box = (await row.boundingBox())!;
    expect(gallery.x + gallery.width).toBeLessThan(later.x);
    expect(later.x + later.width).toBeLessThan(print.x);
    for (const b of [gallery, later, print]) {
      expect(b.y).toBeGreaterThanOrEqual(box.y - 1);
      expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height + 1);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
    // Thumb-sized targets.
    expect(later.width).toBeGreaterThanOrEqual(48);
    expect(print.height).toBeGreaterThanOrEqual(48);
    expect((await page.getByRole("checkbox", { name: "Ajouter à la galerie" }).locator("xpath=ancestor::label").boundingBox())!.height).toBeGreaterThanOrEqual(48);

    // Bigger than with SCRUM-75's bar (or as big as the width allows).
    const sheet = (await page.getByTestId("print-page").boundingBox())!;
    expect(sheet.height >= size.before || sheet.width >= size.width - 20).toBe(true);
    expect(sheet.height).toBeGreaterThanOrEqual(size.before);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(box.y + 1);
  });
}

test("panneau du texte ouvert : la rangée d'actions s'efface", async ({ page }) => {
  await openReview(page);
  await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();
  await expect(page.getByTestId("review-actions")).toHaveCount(0);
  await page.getByRole("button", { name: "C'est bon" }).click();
  await expect(page.getByTestId("review-actions")).toBeVisible();
});
