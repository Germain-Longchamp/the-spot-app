import { test, expect, Page } from "@playwright/test";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";

// SCRUM-70 — On the guest's home, a quiet line only when printing is down or
// paused; nothing when all is well.

const HOME_NOTICES = {
  unavailable: "L'impression est momentanément indisponible. Vous pouvez quand même prendre vos photos.",
  paused: "Les impressions reprennent bientôt.",
};

/** The next reading comes within 5 s. */
const NEXT_READ = { timeout: 8_000 };

async function openHome(page: Page, backend: { printerOnline?: boolean; availability?: string }) {
  await mockGuestBackend(page);
  await mockPhotoBackend(page, backend);
  await page.goto("/e/jeton-de-test");
  await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
  return page.getByTestId("home-print-notice");
}

/**
 * Scenario: Rien à signaler
 *   Given l'ordinateur d'impression donne signe de vie
 *   And les impressions ne sont pas en pause
 *   When un invité ouvre l'accueil
 *   Then aucun message sur l'impression n'est affiché
 */
test("rien à signaler : aucun message", async ({ page }) => {
  const notice = await openHome(page, {});
  // Wait for a reading, then check nothing shows.
  await page.waitForResponse("**/rest/v1/rpc/get_print_availability");
  await expect(notice).toHaveAttribute("data-notice", "none");
  await expect(notice).toHaveText("");
  await expect(page.getByText("L'imprimante est connectée")).toHaveCount(0);
});

/**
 * Scenario: Impression indisponible
 *   Given l'ordinateur d'impression ne donne plus signe de vie depuis 60 secondes
 *   When un invité ouvre l'accueil
 *   Then il lit « L'impression est momentanément indisponible. Vous pouvez quand même prendre vos photos. »
 *   And « Prendre une photo » et « Importer une photo » restent utilisables
 */
test("impression indisponible : le message, et les deux actions restent utilisables", async ({ page }) => {
  const notice = await openHome(page, { printerOnline: false });
  await expect(notice).toHaveText(
    "L'impression est momentanément indisponible. Vous pouvez quand même prendre vos photos."
  );
  await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Importer une photo" })).toBeEnabled();
  await page.getByRole("button", { name: "Prendre une photo" }).click();
  await expect(page.getByTestId("home-print-notice")).toHaveCount(0);
});

/**
 * Scenario: Impressions en pause
 *   Given l'équipe a mis les impressions en pause
 *   When un invité ouvre l'accueil
 *   Then il lit « Les impressions reprennent bientôt. »
 */
test("impressions en pause : le message de reprise", async ({ page }) => {
  const notice = await openHome(page, { availability: "paused" });
  await expect(notice).toHaveText("Les impressions reprennent bientôt.");
});

test("indisponible et en pause à la fois : l'indisponibilité l'emporte", async ({ page }) => {
  const notice = await openHome(page, { printerOnline: false, availability: "paused" });
  await expect(notice).toHaveText(HOME_NOTICES.unavailable);
});

test("limite atteinte ou autre état : rien sur l'accueil (hors périmètre)", async ({ page }) => {
  const notice = await openHome(page, { availability: "limit_reached" });
  await page.waitForResponse("**/rest/v1/rpc/get_print_availability");
  await expect(notice).toHaveAttribute("data-notice", "none");
});

/**
 * Scenario: Retour à la normale
 *   Given le message d'indisponibilité est affiché
 *   When l'ordinateur d'impression redonne signe de vie
 *   Then le message disparaît à la mise à jour suivante, sans recharger la page
 */
test("retour à la normale : le message disparaît sans recharger", async ({ page }) => {
  const backend = { printerOnline: false };
  await mockGuestBackend(page);
  await mockPhotoBackend(page, backend);
  await page.goto("/e/jeton-de-test");
  const notice = page.getByTestId("home-print-notice");
  await expect(notice).toHaveText(HOME_NOTICES.unavailable);

  let reloaded = false;
  page.on("framenavigated", () => (reloaded = true));
  backend.printerOnline = true;
  await expect(notice).toHaveAttribute("data-notice", "none", NEXT_READ);
  expect(reloaded).toBe(false);
});

/**
 * Cas limite : réseau de l'invité coupé : on n'affiche pas « indisponible »
 * sur la foi d'une lecture échouée ; le dernier état connu reste.
 */
test("réseau coupé : rien d'inventé, le dernier état connu reste", async ({ page }) => {
  // Nothing known yet, then the network fails: nothing shown.
  await mockGuestBackend(page);
  await mockPhotoBackend(page, {});
  await page.route("**/rest/v1/rpc/get_printer_status", (route) => route.abort("internetdisconnected"));
  await page.route("**/rest/v1/rpc/get_print_availability", (route) => route.abort("internetdisconnected"));
  await page.goto("/e/jeton-de-test");
  await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId("home-print-notice")).toHaveAttribute("data-notice", "none");
});

test("réseau coupé après un message : le message reste", async ({ page }) => {
  const notice = await openHome(page, { printerOnline: false });
  await expect(notice).toHaveText(HOME_NOTICES.unavailable);
  let failed = 0;
  await page.route("**/rest/v1/rpc/get_printer_status", (route) => {
    failed++;
    return route.abort("internetdisconnected");
  });
  await page.route("**/rest/v1/rpc/get_print_availability", (route) => route.abort("internetdisconnected"));
  await expect.poll(() => failed, NEXT_READ).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(notice).toHaveText(HOME_NOTICES.unavailable);
});

/**
 * Cas limite : petit téléphone (320 × 568) : les deux actions restent visibles
 * sans défiler, message compris.
 */
test("320 × 568 : les deux actions et le message visibles sans défiler", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const notice = await openHome(page, { printerOnline: false });
  await expect(notice).toHaveText(HOME_NOTICES.unavailable);
  for (const locator of [
    page.getByRole("button", { name: "Prendre une photo" }),
    page.getByRole("button", { name: "Importer une photo" }),
    notice,
  ]) {
    await expect(locator).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
