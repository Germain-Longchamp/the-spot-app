import { test, expect, Page } from "@playwright/test";
import { fakeJob, mockAlbum } from "./support/album-mocks";
import { mockGuestBackend } from "./support/guest-mocks";

// SCRUM-94 — "Vos tirages": the latest request first, whatever its state.

const URL = "/e/jeton-de-test";
const POLL_MS = 5_000;

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T14:00:00Z") });
});

const cards = (page: Page) => page.getByTestId("print-card");

async function openPrints(page: Page) {
  await mockGuestBackend(page);
  await page.goto(URL);
  await page.getByTestId("print-banner").click();
  await expect(page.getByRole("heading", { name: "Vos tirages" })).toBeVisible();
}

/**
 * Scenario: La plus récente en haut
 *   Given j'ai demandé trois impressions à 21:00, 21:05 et 21:10
 *   When j'ouvre « Vos tirages »
 *   Then je vois d'abord celle de 21:10, puis 21:05, puis 21:00
 */
test("la demande la plus récente est en haut", async ({ page }) => {
  await mockAlbum(page, {
    photos: [{ id: "a" }, { id: "b" }, { id: "c" }],
    jobs: [
      fakeJob("j3", "PENDING", "c", "2026-11-06T13:50:00.000Z"),
      fakeJob("j2", "PENDING", "b", "2026-11-06T13:45:00.000Z"),
      fakeJob("j1", "PENDING", "a", "2026-11-06T13:40:00.000Z"),
    ],
    ahead: { a: 0, b: 1, c: 2 },
  });
  await openPrints(page);

  await expect(cards(page)).toHaveCount(3);
  await expect(cards(page).nth(0)).toContainText("2 photos avant la vôtre");
  await expect(cards(page).nth(1)).toContainText("1 photo avant la vôtre");
  await expect(cards(page).nth(2)).toContainText("C'est la prochaine");
});

/**
 * Scenario: Quel que soit l'état
 *   Given ma demande de 21:00 est prête et celle de 21:10 est en attente
 *   When j'ouvre « Vos tirages »
 *   Then celle de 21:10 est en haut, avec « en attente » et sa place dans la file
 */
test("une demande en attente plus récente passe devant une prête", async ({ page }) => {
  await mockAlbum(page, {
    photos: [{ id: "a" }, { id: "b" }],
    jobs: [
      fakeJob("j2", "PENDING", "b", "2026-11-06T13:50:00.000Z"),
      fakeJob("j1", "DONE", "a", "2026-11-06T13:40:00.000Z"),
    ],
    ahead: { b: 2 },
  });
  await openPrints(page);

  await expect(cards(page).nth(0)).toContainText("En attente");
  await expect(cards(page).nth(0)).toContainText("2 photos avant la vôtre");
  await expect(cards(page).nth(1)).toContainText("Prête à récupérer");
});

/**
 * Scenario: Nouvelle demande
 *   Given « Vos tirages » contient déjà deux demandes
 *   When je demande une nouvelle impression
 *   Then elle apparaît en haut de la liste
 *
 * And: une demande qui avance ne change pas de place.
 */
test("une nouvelle demande arrive en haut, les autres gardent leur place", async ({ page }) => {
  const album = await mockAlbum(page, {
    photos: [{ id: "a" }, { id: "b" }],
    jobs: [
      fakeJob("j2", "PENDING", "b", "2026-11-06T13:50:00.000Z"),
      fakeJob("j1", "DONE", "a", "2026-11-06T13:40:00.000Z"),
    ],
    ahead: { b: 0 },
  });
  await openPrints(page);
  await expect(cards(page)).toHaveCount(2);

  album.photos.unshift({ id: "c" });
  album.jobs = [
    fakeJob("j3", "PENDING", "c", "2026-11-06T13:58:00.000Z"),
    fakeJob("j2", "PRINTING", "b", "2026-11-06T13:50:00.000Z"),
    fakeJob("j1", "DONE", "a", "2026-11-06T13:40:00.000Z"),
  ];
  album.ahead = { c: 1 };
  await page.clock.runFor(POLL_MS);

  await expect(cards(page)).toHaveCount(3);
  await expect(cards(page).nth(0)).toContainText("1 photo avant la vôtre");
  await expect(cards(page).nth(1)).toContainText("Impression en cours");
  await expect(cards(page).nth(2)).toContainText("Prête à récupérer");
});

/**
 * Scenario: Réimpression
 *   Given une photo dont la demande avait été annulée
 *   When je la redemande
 *   Then elle apparaît en haut de la liste
 */
test("une photo redemandée remonte en haut", async ({ page }) => {
  await mockAlbum(page, {
    photos: [{ id: "a", created_at: "2026-11-06T13:00:00.000Z" }, { id: "b" }],
    jobs: [
      fakeJob("j3", "PENDING", "a", "2026-11-06T13:55:00.000Z"),
      fakeJob("j2", "DONE", "b", "2026-11-06T13:50:00.000Z"),
      fakeJob("j1", "CANCELLED", "a", "2026-11-06T13:05:00.000Z"),
    ],
    ahead: { a: 3 },
  });
  await openPrints(page);

  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText("3 photos avant la vôtre");
  await expect(cards(page).nth(1)).toContainText("Prête à récupérer");
});
