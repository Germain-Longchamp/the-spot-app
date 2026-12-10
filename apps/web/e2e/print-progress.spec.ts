import { test, expect, Page } from "@playwright/test";
import { fakeJob, FakeJob, mockAlbum } from "./support/album-mocks";
import { mockGuestBackend } from "./support/guest-mocks";

// SCRUM-81 — "Vos tirages": the place in the queue at a glance (a round on
// each card) and the steps of the print (a line below it).

const URL = "/e/jeton-de-test";
const RAW = /PENDING|PRINTING|DONE|STUCK|FAILED|CANCELLED/;

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T14:00:00Z") });
});

const card = (page: Page) => page.getByTestId("print-card").first();
const round = (page: Page) => card(page).getByTestId("print-round");
const steps = (page: Page) => card(page).getByTestId("print-steps");
const reached = (page: Page) => steps(page).locator('[data-reached="true"]');

async function open(page: Page, job: FakeJob, options: { ahead?: number; autoPrint?: boolean } = {}) {
  await mockAlbum(page, {
    photos: [{ id: "a" }],
    jobs: [job],
    ahead: options.ahead === undefined ? {} : { a: options.ahead },
    autoPrint: options.autoPrint,
  });
  await goToPrints(page);
}

/** From the home, through the banner, as a guest does. */
async function goToPrints(page: Page) {
  await mockGuestBackend(page);
  await page.goto(URL);
  await page.getByTestId("print-banner").click();
  await expect(page.getByRole("heading", { name: "Vos tirages" })).toBeVisible();
}

/**
 * Scenario: Rang en grand
 *   Given mon tirage attend avec 3 photos avant la mienne
 *   Then la carte montre « 4e » « dans la file » dans un rond à droite
 *   And la frise est à l'étape « Envoyée », ou « Validée » si l'équipe l'a validé
 */
test("rang : « 4e dans la file », frise à « Envoyée »", async ({ page }) => {
  await open(page, fakeJob("j1", "PENDING", "a"), { ahead: 3 });

  await expect(round(page)).toHaveAccessibleName("4e dans la file");
  await expect(round(page)).toContainText("4");
  await expect(round(page)).toContainText("dans la file");
  await expect(steps(page)).toHaveAccessibleName("Étape : envoyée");
  await expect(reached(page)).toHaveCount(1);
  await expect(card(page)).toContainText("3 photos avant la vôtre");
  await expect(card(page)).not.toContainText(RAW);
});

test("rang d'un tirage validé : frise à « Validée »", async ({ page }) => {
  await open(page, { ...fakeJob("j1", "PENDING", "a"), authorized_at: "2026-11-06T13:40:00Z" }, { ahead: 3 });

  await expect(round(page)).toHaveAccessibleName("4e dans la file");
  await expect(steps(page)).toHaveAccessibleName("Étape : validée");
  await expect(reached(page)).toHaveCount(2);
});

/**
 * Scenario: La suivante
 *   Given aucune photo avant la mienne
 *   Then le rond indique « La suivante »
 */
test("aucune photo avant : « La suivante »", async ({ page }) => {
  await open(page, fakeJob("j1", "PENDING", "a"), { ahead: 0 });

  await expect(round(page)).toHaveText("La suivante");
});

/** Cas limite: position non lue, pas de rang inventé. */
test("position non lue : pas de rond de rang", async ({ page }) => {
  await open(page, fakeJob("j1", "PENDING", "a"));

  await expect(card(page)).toContainText("En attente");
  await expect(round(page)).toHaveCount(0);
  await expect(steps(page)).toHaveAccessibleName("Étape : envoyée");
});

/**
 * Scenario: Impression et prête
 *   When mon tirage s'imprime puis est terminé
 *   Then le rond devient une imprimante animée, puis une coche verte
 *   And la frise atteint « Impression », puis « Prête »
 */
test("impression puis prête : imprimante, puis coche", async ({ page }) => {
  const state = await mockAlbum(page, { photos: [{ id: "a" }], jobs: [fakeJob("j1", "PRINTING", "a")] });
  await goToPrints(page);

  await expect(round(page)).toHaveAccessibleName("Impression en cours");
  await expect(round(page)).toHaveClass(/animate-breathe/);
  await expect(steps(page)).toHaveAccessibleName("Étape : impression");
  await expect(reached(page)).toHaveCount(3);

  state.jobs = [fakeJob("j1", "DONE", "a")];
  await page.clock.runFor(5_000);

  await expect(round(page)).toHaveAccessibleName("Prête");
  await expect(steps(page)).toHaveAccessibleName("Étape : prête");
  await expect(reached(page)).toHaveCount(4);
});

/**
 * Scenario: Impression automatique
 *   Given un événement en impression automatique
 *   Then la frise n'a que trois étapes, sans « Validée »
 */
test("impression automatique : trois étapes, sans « Validée »", async ({ page }) => {
  await open(page, fakeJob("j1", "PENDING", "a"), { ahead: 1, autoPrint: true });

  await expect(steps(page).locator("li")).toHaveCount(3);
  await expect(steps(page)).not.toContainText("Validée");
  await expect(steps(page)).toContainText("Envoyée");
  await expect(round(page)).toHaveAccessibleName("2e dans la file");
});

/**
 * Scenario: Souci
 *   Given un tirage en échec ou bloqué
 *   Then le rond est rouge et la phrase invite à voir l'équipe
 */
for (const status of ["FAILED", "STUCK"] as const) {
  test(`souci (${status}) : rond rouge, sans frise`, async ({ page }) => {
    await open(page, fakeJob("j1", status, "a"));

    await expect(round(page)).toHaveAccessibleName("Un souci");
    await expect(round(page)).toHaveClass(/bg-danger/);
    await expect(card(page)).toContainText(/équipe/);
    await expect(steps(page)).toHaveCount(0);
    await expect(card(page)).not.toContainText(RAW);
  });
}

/**
 * Scenario: Petit téléphone
 *   Given un téléphone de 320 × 568
 *   Then rond, titre, détail et frise tiennent sans débordement
 */
test.describe("petit téléphone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("rien ne déborde", async ({ page }) => {
    await open(page, { ...fakeJob("j1", "PENDING", "a"), authorized_at: "2026-11-06T13:40:00Z" }, { ahead: 12 });

    await expect(round(page)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const roundBox = await round(page).boundingBox();
    const cardBox = await card(page).boundingBox();
    expect(roundBox!.x + roundBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
    for (const label of ["Envoyée", "Validée", "Impression", "Prête"]) {
      const box = await steps(page).getByText(label).boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(cardBox!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
    }
  });
});
