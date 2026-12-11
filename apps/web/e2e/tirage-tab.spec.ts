import { test, expect, type Page } from "@playwright/test";
import { guestSummary } from "../components/admin/frame-title-form";
import { SAVED_MS } from "../components/admin/settings-section";

// SCRUM-91 — The « Tirage » tab: three sections, the preview always in sight,
// one way to say « Enregistré ».

const TIRAGE = "/dev/admin/evenements/11111111-1111-4111-8111-111111111111/tirage";
const preview = (page: Page) => page.getByTestId("frame-title-preview");

test.describe("résumé", () => {
  test("ce que voient les invités, en quelques mots", () => {
    expect(guestSummary({ titleLocked: true, ambiances: 3, filters: true })).toBe(
      "Titre figé · Les invités choisissent parmi 3 ambiances et 6 filtres."
    );
    expect(guestSummary({ titleLocked: false, ambiances: 1, filters: false })).toBe(
      "Titre modifiable par les invités · Une seule ambiance, sans filtre."
    );
  });
});

test.describe("ordinateur", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  /** Scenario: Sections */
  test("trois sections titrées, chaque réglage dans la sienne", async ({ page }) => {
    await page.goto(TIRAGE);
    const sections = page.getByRole("region");
    await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Texte du tirage", "Ambiances", "Photo"]);
    const text = sections.filter({ has: page.getByRole("heading", { name: "Texte du tirage" }) });
    await expect(text.getByRole("textbox")).toBeVisible();
    await expect(text.getByRole("switch", { name: /modifier le titre/ })).toBeVisible();
    const ambiances = sections.filter({ has: page.getByRole("heading", { name: "Ambiances" }) });
    await expect(ambiances.getByText("Ambiance par défaut", { exact: true })).toBeVisible();
    await expect(ambiances.getByText("Ambiances proposées aux invités", { exact: true })).toBeVisible();
    const photo = sections.filter({ has: page.getByRole("heading", { name: "Photo" }) });
    await expect(photo.getByRole("switch", { name: /filtres/ })).toBeVisible();
  });

  /** Scenario: Aperçu toujours visible */
  test("en bas de l'onglet, l'aperçu reste visible", async ({ page }) => {
    await page.goto(TIRAGE);
    await page.getByRole("heading", { name: "Photo" }).scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 2000);
    await expect(preview(page).getByTestId("print-page")).toBeInViewport();
    const box = (await preview(page).boundingBox())!;
    const section = (await page.getByTestId("section-photo").boundingBox())!;
    expect(box.x).toBeGreaterThan(section.x + section.width - 1);
  });

  /** Scenario: L'aperçu suit les réglages */
  test("titre figé puis Riviera : cadenas, fond Riviera, « Titre figé » au résumé", async ({ page }) => {
    await page.goto(TIRAGE);
    await page.getByRole("switch", { name: /Les invités peuvent modifier le titre/ }).click();
    await expect(preview(page).getByTestId("preview-title-locked")).toBeVisible();
    await page.getByTestId("ambiance-default-riviera").click();
    await expect(preview(page).getByTestId("print-background")).toHaveAttribute("src", "/ambiances/riviera-apercu.jpg");
    await expect(page.getByTestId("preview-summary")).toContainText("Titre figé");
  });

  test("une ambiance proposée survolée s'affiche sans être choisie", async ({ page }) => {
    await page.goto(TIRAGE);
    await page.getByTestId("ambiance-offered-cerise").hover();
    await expect(preview(page).getByTestId("print-background")).toHaveAttribute("src", "/ambiances/cerise-apercu.jpg");
    await page.getByRole("heading", { name: "Photo" }).hover();
    await expect(preview(page).getByTestId("print-page")).toHaveAttribute("data-background", "white");
    await expect(page.getByTestId("ambiance-calls")).toHaveText("");
  });

  /** Scenario: Confirmation — et deux réglages coup sur coup. */
  test("filtres désactivés : « Enregistré » près de « Photo », puis s'efface ; aucun autre message", async ({ page }) => {
    await page.goto(TIRAGE);
    await page.getByRole("switch", { name: /filtres/ }).click();
    await expect(page.getByTestId("section-photo-saved")).toHaveText(/Enregistré/);
    await expect(page.getByTestId("section-text-saved")).toHaveText("");
    await page.getByRole("switch", { name: /modifier le titre/ }).click();
    await expect(page.getByTestId("section-text-saved")).toHaveText(/Enregistré/);
    await expect(page.getByRole("alert")).toHaveText([""]); // Next's route announcer only.
    await expect(page.getByTestId("section-photo-saved")).toHaveText("", { timeout: SAVED_MS + 2000 });
  });

  /** Scenario: Erreur */
  test("réseau coupé : message rouge sous le réglage, la commande revient", async ({ page }) => {
    await page.goto(`${TIRAGE}?filtres=reseau`);
    const toggle = page.getByRole("switch", { name: /filtres/ });
    await toggle.click();
    const error = page.getByTestId("section-photo").getByText("Le réglage n'a pas été enregistré. Vérifiez le réseau, puis réessayez.");
    await expect(error).toHaveAttribute("role", "alert");
    await expect(toggle).toBeChecked();
    await expect(page.getByTestId("section-photo-saved")).toHaveText("");
  });

  /** Cas limite: session expirée — un seul message en haut. */
  test("session expirée : un seul message en haut de l'onglet", async ({ page }) => {
    await page.goto(`${TIRAGE}?filtres=refus&ambiance=refus`);
    await page.getByRole("switch", { name: /filtres/ }).click();
    await page.getByTestId("ambiance-default-aube").click();
    await expect(page.getByTestId("settings-session")).toHaveText("Votre session a expiré. Reconnectez-vous.");
    await expect(page.getByText("Votre session a expiré. Reconnectez-vous.")).toHaveCount(1);
    await expect(page.getByRole("switch", { name: /filtres/ })).toBeChecked();
    await expect(page.getByRole("radio", { name: "Classique" })).toBeChecked();
  });

  /** Scenario: Texte non enregistré */
  test("texte changé sans l'enregistrer : quitter l'onglet prévient", async ({ page }) => {
    await page.goto(TIRAGE);
    const save = page.getByRole("button", { name: "Enregistrer le texte" });
    await expect(save).toBeDisabled();
    await page.getByRole("form", { name: "Texte du cadre" }).getByRole("textbox").fill("Chez nous");
    await expect(save).toBeEnabled();
    await expect(page.getByTestId("frame-title-unsaved")).toHaveText("Pas encore enregistré");

    let asked = "";
    page.once("dialog", (dialog) => {
      asked = dialog.message();
      void dialog.dismiss();
    });
    await page.getByRole("link", { name: "Accès" }).click();
    expect(asked).toContain("n'est pas enregistré");
    await expect(page).toHaveURL(/\/tirage/);

    await save.click();
    await expect(page.getByTestId("section-text-saved")).toHaveText(/Enregistré/);
    await expect(save).toBeDisabled();
    await page.getByRole("link", { name: "Accès" }).click();
    await expect(page).toHaveURL(/\/acces/);
  });
});

/** Scenario: Téléphone */
test.describe("téléphone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("aperçu réduit en haut, sections dessous, sans défilement de côté", async ({ page }) => {
    await page.goto(TIRAGE);
    const box = (await preview(page).boundingBox())!;
    const first = (await page.getByTestId("section-text").boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(first.y + 1);
    expect(box.height).toBeLessThan(220);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });
});
