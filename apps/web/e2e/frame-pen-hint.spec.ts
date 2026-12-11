import { test, expect, Page } from "@playwright/test";
import { takePhoto } from "./support/camera";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { stripes } from "./support/images";

// SCRUM-83 — « Votre photo »: the pencil right after the title, and
// « Ajoutez votre texte » in place of an empty subtitle, never printed.

const HOME = "/e/jeton-de-test";
const HINT = "AJOUTEZ VOTRE TEXTE";

test.use({ viewport: { width: 390, height: 844 } });

async function openReview(page: Page, frameTitle = "Camille & Hugo") {
  await mockGuestBackend(page, { event: { frame_title: frameTitle } });
  const calls = await mockPhotoBackend(page);
  await page.goto(HOME);
  await takePhoto(page, await stripes(800, 1000, [[200, 120, 90], [40, 90, 160]]));
  await expect(page.getByTestId("print-photo")).toBeVisible();
  // The screen's entrance animation moves and scales it: measure after.
  await page.waitForTimeout(600);
  return calls;
}

const pencil = (page: Page) => page.getByRole("button", { name: "Modifier le texte du tirage" });
const circle = (page: Page) => page.getByTestId("frame-text-edit-circle");
const hint = (page: Page) => page.getByTestId("print-line2-hint");
const line2Field = (page: Page) => page.getByLabel("Deuxième ligne (facultative)");

/** The drawn box of the title's text, not of its line. */
const titleText = (page: Page) =>
  page.getByTestId("print-line1").evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });

const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Scenario: Stylo à côté du texte
 *   Given l'écran « Votre photo » avec le titre « Camille & Hugo »
 *   Then le stylo est dans le pied, juste après la fin du titre, avant l'icône The Spot
 *   (SCRUM-84 : l'icône est sur la photo ; le stylo reste dans le pied)
 *   When je le touche
 *   Then l'édition du texte s'ouvre
 */
test("le stylo suit le titre, dans le pied", async ({ page }) => {
  await openReview(page);

  const band = (await page.getByTestId("print-band").boundingBox())!;
  const title = await titleText(page);
  const icon = (await page.getByTestId("print-icon").boundingBox())!;
  const pen = (await circle(page).boundingBox())!;
  expect(pen.y).toBeGreaterThanOrEqual(band.y);
  expect(pen.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect(pen.x - (title.x + title.width)).toBeLessThanOrEqual(12);
  expect(pen.x + pen.width).toBeLessThanOrEqual(band.x + band.width + 0.5);
  expect(overlaps(pen, icon)).toBe(false);

  await pencil(page).click();
  await expect(page.getByLabel("Votre petit mot")).toBeVisible();
});

/**
 * Scenario: Texte d'aide sans sous-titre
 *   Given je n'ai pas écrit de deuxième ligne
 *   Then l'aperçu montre « Ajoutez votre texte » à la place du sous-titre, en gris clair
 */
test("sans sous-titre : « Ajoutez votre texte » en gris clair", async ({ page }) => {
  await openReview(page);

  await expect(hint(page)).toHaveText(HINT);
  await expect(page.getByTestId("print-line2")).toHaveCount(0);
  await expect(hint(page)).toHaveCSS("color", "rgb(168, 153, 156)");
  // Below the title, where the subtitle goes.
  const title = (await page.getByTestId("print-line1").boundingBox())!;
  expect((await hint(page).boundingBox())!.y).toBeGreaterThan(title.y + title.height - 1);
  // Not read as a text of the print.
  await expect(hint(page)).toHaveAttribute("aria-hidden", "true");
});

/**
 * Scenario: Rien d'imprimé sans sous-titre
 *   Given je n'ai pas écrit de deuxième ligne
 *   When je lance l'impression
 *   Then la demande et la photo partent sans deuxième ligne
 *   And le tirage et la page entière ne contiennent pas « Ajoutez votre texte »
 */
test("rien d'imprimé : ni la photo ni la demande ne portent le texte d'aide", async ({ page }) => {
  const calls = await openReview(page);
  await page.getByRole("button", { name: "Imprimer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "C'est parti pour l'impression !" })).toBeVisible();

  expect(calls.registers).toHaveLength(1);
  expect(calls.registers[0].p_frame_line2 ?? "").toBe("");
  expect(calls.prints).toHaveLength(1);
  expect(calls.prints[0].p_frame_line2 ?? "").toBe("");
  for (const body of [...calls.registers, ...calls.prints]) {
    expect(JSON.stringify(body).toLowerCase()).not.toContain("ajoutez");
  }
});

/**
 * Scenario: Sous-titre écrit
 *   When j'écris « 12 janvier 2027 » en deuxième ligne
 *   Then l'aperçu montre ce sous-titre à la place du texte d'aide
 */
test("sous-titre écrit : il remplace le texte d'aide", async ({ page }) => {
  await openReview(page);
  await pencil(page).click();
  await line2Field(page).fill("12 janvier 2027");

  await expect(page.getByTestId("print-line2")).toHaveText("12 JANVIER 2027");
  await expect(hint(page)).toHaveCount(0);
});

test("sous-titre fait d'espaces : compté comme vide", async ({ page }) => {
  const calls = await openReview(page);
  await pencil(page).click();
  await line2Field(page).fill("    ");
  await expect(hint(page)).toHaveText(HINT);
  await page.getByRole("button", { name: "C'est bon" }).click();
  await page.getByRole("button", { name: "Imprimer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "C'est parti pour l'impression !" })).toBeVisible();
  expect(calls.prints[0].p_frame_line2 ?? "").toBe("");
});

test("l'aide reste à l'écran pendant l'écriture, pas en plein écran", async ({ page }) => {
  await openReview(page);
  await pencil(page).click();
  await expect(hint(page)).toHaveText(HINT);
  await page.getByRole("button", { name: "C'est bon" }).click();

  await page.getByRole("button", { name: "Voir le tirage en grand" }).first().click();
  const full = page.getByRole("dialog");
  await expect(full).toBeVisible();
  await expect(full.getByTestId("print-line2-hint")).toHaveCount(0);
});

/**
 * Scenario: Titre long
 *   Given un titre de 30 caractères
 *   Then le stylo reste dans le pied, sans chevaucher le titre ni l'icône The Spot
 */
for (const title of ["Tonton Michel et Tata Josiane", "MMMMMMMMMMMMMMMMMMMMMMMMMMMMMM"]) {
  test(`titre long (« ${title.slice(0, 12)}… ») : le stylo ne chevauche ni le titre ni l'icône`, async ({ page }) => {
    await openReview(page, title);

    const pen = (await circle(page).boundingBox())!;
    expect(overlaps(pen, await titleText(page))).toBe(false);
    expect(overlaps(pen, (await page.getByTestId("print-icon").boundingBox())!)).toBe(false);
    await pencil(page).click();
    await expect(page.getByLabel("Votre petit mot")).toBeVisible();
  });
}

/**
 * Scenario: Petit téléphone
 *   Given un téléphone de 320 × 568
 *   Then le stylo, le titre et le texte d'aide restent lisibles, sans débordement
 */
test.describe("petit téléphone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("stylo, titre et texte d'aide visibles, sans débordement", async ({ page }) => {
    await openReview(page);

    for (const locator of [circle(page), page.getByTestId("print-line1"), hint(page)]) {
      await expect(locator).toBeInViewport();
    }
    const pen = (await circle(page).boundingBox())!;
    expect(overlaps(pen, await titleText(page))).toBe(false);
    expect(overlaps(pen, (await page.getByTestId("print-icon").boundingBox())!)).toBe(false);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });
});
