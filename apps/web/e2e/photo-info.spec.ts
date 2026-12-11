import { test, expect } from "@playwright/test";
import { mockGuestBackend } from "./support/guest-mocks";
import { PHOTO_INFO_VERSION, eventPathFrom } from "../lib/guest/photo-info";

// SCRUM-34 — Guests are told what happens to their photos: a short message
// once per phone, a page in plain words always a tap away. Information only,
// nothing to tick (Germain, 2026-12-06).

const URL = "/e/jeton-de-test";

/**
 * Scenario: Première visite
 *   Given j'arrive pour la première fois sur l'événement
 *   When j'atteins l'accueil
 *   Then je vois un message court sur l'usage de mes photos
 *   And je peux continuer sans autre action obligatoire
 */
test("première visite : message court, les actions restent à portée de pouce", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockGuestBackend(page);
  await page.goto(URL);

  const notice = page.getByRole("region", { name: "Vos photos" });
  await expect(notice).toContainText("Vos photos servent à l'impression");
  await expect(notice).toContainText("environ 6 mois");
  await expect(notice).toContainText("Ni compte ni email demandé.");
  await expect(notice.getByRole("checkbox")).toHaveCount(0);

  // Nothing to accept: the actions are there and above the message.
  const take = page.getByRole("button", { name: "Prendre une photo" });
  await expect(take).toBeEnabled();
  await expect(take).toBeInViewport({ ratio: 1 });
});

test("le message se ferme d'un appui", async ({ page }) => {
  await mockGuestBackend(page);
  await page.goto(URL);
  await page.getByRole("button", { name: "Fermer le message" }).click();
  await expect(page.getByTestId("photo-info")).toHaveCount(0);
});

/**
 * Scenario: Page d'information
 *   When j'ouvre le lien d'information
 *   Then je lis la page complète dans un langage simple
 */
test("page d'information complète, datée, avec retour à l'événement", async ({ page }) => {
  await mockGuestBackend(page);
  await page.goto(URL);
  await page.getByRole("region", { name: "Vos photos" }).getByRole("link", { name: "En savoir plus" }).click();

  await expect(page).toHaveURL(/\/vos-donnees\?evenement=jeton-de-test$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vos photos et vos données");
  for (const part of [
    "Ce que nous faisons de vos photos",
    "Combien de temps",
    "Ce que nous gardons sur vous",
    "Où sont vos photos",
    "Une question, une photo à retirer",
  ]) {
    await expect(page.getByRole("heading", { name: part })).toBeVisible();
  }
  const text = await page.locator("main").innerText();
  expect(text).toContain("environ 6 mois");
  expect(text).toContain("Europe (Irlande)");
  expect(text).toContain("The Spot Memories");
  expect(text).toContain(`Version du ${PHOTO_INFO_VERSION}`);
  // Plain words: no legal or technical jargon.
  expect(text).not.toMatch(/RGPD|traitement|responsable de traitement|cookie|token|stockage local|Supabase/i);

  await page.getByRole("link", { name: "Retour à l'événement" }).click();
  await expect(page).toHaveURL(/\/e\/jeton-de-test$/);
});

test("page ouverte sans événement : lisible, sans lien de retour", async ({ page }) => {
  await page.goto("/vos-donnees");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vos photos et vos données");
  await expect(page.getByRole("link", { name: "Retour à l'événement" })).toHaveCount(0);
});

/**
 * Scenario: Retour sur l'événement
 *   Given j'ai déjà vu le message
 *   When je reviens sur l'événement
 *   Then il ne s'affiche pas de nouveau
 *   And le lien reste accessible
 */
test("retour : plus de message, le lien reste en bas de l'accueil", async ({ page }) => {
  await mockGuestBackend(page);
  await page.goto(URL);
  await expect(page.getByTestId("photo-info")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeVisible();
  await expect(page.getByTestId("photo-info")).toHaveCount(0);
  const link = page.getByRole("link", { name: "À propos de vos données" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vos photos et vos données");
});

/**
 * Cas limite : stockage navigateur bloqué → le message peut réapparaître,
 * sans bloquer le parcours.
 */
test("stockage bloqué : le message revient, rien ne casse", async ({ page }) => {
  await page.addInitScript(() => {
    const blocked = () => {
      throw new DOMException("bloqué", "SecurityError");
    };
    Object.defineProperty(window.Storage.prototype, "getItem", { value: blocked });
    Object.defineProperty(window.Storage.prototype, "setItem", { value: blocked });
  });
  await mockGuestBackend(page);
  // Without storage the first-opening intro comes back too (SCRUM-82): it
  // never blocks the way in.
  const skipIntro = () => page.getByTestId("event-intro").getByRole("button", { name: "Passer" }).click();
  await page.goto(URL);
  await skipIntro();
  await expect(page.getByTestId("photo-info")).toBeVisible();
  await page.reload();
  await skipIntro();
  await expect(page.getByTestId("photo-info")).toBeVisible();
  await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeEnabled();
});

/**
 * Scenario: Aucune collecte d'email
 *   When j'utilise l'application au salon
 *   Then aucun email ni compte ne m'est demandé
 */
test("aucun email ni compte demandé, ni à l'accueil ni sur la page d'information", async ({ page }) => {
  await mockGuestBackend(page);
  for (const path of [URL, "/vos-donnees"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('input[type="email"], input[type="password"], input[autocomplete="email"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /connexion|se connecter|créer un compte|s'inscrire/i })).toHaveCount(0);
  }
});

test("le lien de retour ne mène qu'à un événement", () => {
  expect(eventPathFrom("jeton-de-test")).toBe("/e/jeton-de-test");
  expect(eventPathFrom("abc_DEF-123456789")).toBe("/e/abc_DEF-123456789");
  expect(eventPathFrom("//exemple.com/piege")).toBeNull();
  expect(eventPathFrom("../admin")).toBeNull();
  expect(eventPathFrom(null)).toBeNull();
});
