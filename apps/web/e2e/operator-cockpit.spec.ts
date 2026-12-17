import { test, expect, Page } from "@playwright/test";

// SCRUM-93 — the operator panel as a « poste de pilotage ».

const PANEL = "/dev/operator-panel";
const state = (page: Page) => page.getByRole("complementary", { name: "État de l'impression" });
const main = (page: Page) => page.getByRole("tabpanel");

test.describe("sur l'ordinateur du poste", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /**
   * Scenario: État toujours visible
   *   Given le panneau ouvert sur un ordinateur de 1440 × 900 avec 20 tirages en attente
   *   When je fais défiler la file jusqu'en bas
   *   Then l'état de l'imprimante, le mode, la pause et les compteurs restent visibles
   */
  test("l'état reste visible en bas d'une longue file", async ({ page }) => {
    await page.goto(`${PANEL}?many`);
    await expect(main(page).getByRole("region", { name: "À imprimer" }).getByTestId("job")).toHaveCount(20);

    await page.getByText("Historique · 2 tirages").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

    await expect(state(page).getByTestId("printer-status")).toBeInViewport();
    await expect(page.getByRole("radiogroup", { name: "Mode d'impression" })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Mettre en pause" })).toBeInViewport();
    await expect(page.getByTestId("counter-À imprimer")).toBeInViewport();
    await expect(page.getByRole("tab", { name: /Impressions/ })).toBeInViewport();
  });

  /**
   * Scenario: Un tirage bloqué saute aux yeux
   *   Given un tirage bloqué
   *   Then la section « À vérifier » est en tête de la file, en rouge
   *   And le compteur « À vérifier » est rouge
   *   And l'onglet Impressions montre un badge rouge depuis les autres vues
   */
  test("un tirage bloqué saute aux yeux", async ({ page }) => {
    await page.goto(PANEL);

    const first = main(page).getByRole("region").first();
    await expect(first).toHaveAccessibleName("À vérifier");
    await expect(first).toHaveClass(/border-danger/);
    await expect(first.getByRole("heading")).toHaveClass(/text-danger/);
    await expect(page.getByTestId("counter-À vérifier")).toHaveAttribute("data-alert", "true");

    await page.getByRole("tab", { name: "Paramètres" }).click();
    await expect(page.getByTestId("badge-prints")).toHaveClass(/bg-danger/);
  });

  /**
   * Scenario: Une action principale par tirage
   *   Given le mode « Je valide chaque tirage » et des tirages à imprimer
   *   Then chaque tirage montre sa vignette, son numéro, son heure et son texte
   *   And un seul bouton principal « Imprimer »
   */
  test("une action principale par tirage", async ({ page }) => {
    await page.goto(PANEL);
    const rows = main(page).getByRole("region", { name: "À imprimer" }).getByTestId("job");
    await expect(rows).toHaveCount(2);

    const all = await rows.all();
    for (let index = 0; index < all.length; index++) {
      const row = all[index];
      await expect(row.getByLabel(`Position ${index + 1}`)).toBeVisible();
      await expect(row.getByText("Photo indisponible")).toBeVisible();
      await expect(row).toContainText(/Demandée à \d{2}:\d{2}/);
      await expect(row.getByRole("button", { name: "Imprimer" })).toHaveCount(1);
      await expect(row.getByRole("button", { name: "Annuler" })).toHaveClass(/text-foreground/);
    }
    await expect(rows.first().getByTestId("job-frame-text")).toHaveText("« Tonton Michel en feu · 14 juin »");
    await expect(page.getByRole("button", { name: /Tout imprimer/ })).toHaveCount(0);
  });

  /**
   * Scenario: Modes dans le bloc État
   *   When je mets les impressions en pause
   *   Then le bloc État indique la pause et propose « Reprendre les impressions »
   *   And la file ne descend pas
   */
  test("la pause s'affiche dans le bloc État, la file ne bouge pas", async ({ page }) => {
    await page.goto(PANEL);
    const queue = main(page).getByRole("region").first();
    const before = (await queue.boundingBox())!.y;

    await state(page).getByRole("button", { name: "Mettre en pause" }).click();

    await expect(state(page)).toContainText("Impressions en pause : les invités ne peuvent plus en demander.");
    await expect(state(page).getByRole("button", { name: "Reprendre les impressions" })).toBeVisible();
    // The action's message is the only line that may appear above the queue.
    await expect(page.locator("main > p[role=status]")).toHaveText("Action de test : pause");
    const status = (await page.locator("main > p[role=status]").boundingBox())!;
    expect((await queue.boundingBox())!.y - before).toBeLessThanOrEqual(status.height + 16);
    // No banner either: the old « Impressions en pause » band is gone.
    await expect(main(page)).not.toContainText("Impressions en pause");
  });

  test("événement fermé : la pastille de l'en-tête et le bloc État le disent", async ({ page }) => {
    await page.goto(`${PANEL}?closed`);
    await expect(page.getByTestId("event-pill")).toHaveText("Fermé");
    await expect(state(page)).toContainText("Événement fermé : les invités ne peuvent plus entrer");
  });

  test("ordinateur d'impression muet : bloc Imprimante en rouge, avec quoi faire", async ({ page }) => {
    await page.goto(`${PANEL}?offline`);
    const printer = state(page).getByRole("region", { name: "Imprimante" });
    await expect(printer).toHaveClass(/border-danger/);
    await expect(printer).toContainText("L'ordinateur d'impression ne répond plus");
    await expect(page.getByTestId("printer-help")).toContainText("programme d'impression est lancé");
  });

  /**
   * Scenario: Paramètres comme l'admin
   *   When je change la limite d'impressions
   *   Then « Enregistré » apparaît à côté du titre de la section
   */
  test("enregistrer la limite affiche « Enregistré » près du titre", async ({ page }) => {
    await page.goto(PANEL);
    await page.getByRole("tab", { name: "Paramètres" }).click();

    await page.getByLabel("Nombre maximal d'impressions").fill("40");
    await page.getByRole("button", { name: "Enregistrer la limite" }).click();

    await expect(page.getByTestId("settings-limit-saved")).toContainText("Enregistré");
    await expect(page.getByTestId("settings-gallery-saved")).toHaveText("");
  });

  test("une limite refusée : erreur sous le réglage, pas d'« Enregistré »", async ({ page }) => {
    await page.goto(PANEL);
    await page.getByRole("tab", { name: "Paramètres" }).click();

    await page.getByLabel("Nombre maximal d'impressions").fill("-3");
    await page.getByRole("button", { name: "Enregistrer la limite" }).click();

    await expect(page.getByTestId("settings-limit").getByRole("alert")).toContainText("nombre entier");
    await expect(page.getByTestId("settings-limit-saved")).toHaveText("");
  });

  /**
   * Scenario: QR code en grand
   *   Given l'onglet Paramètres
   *   When je touche « Afficher le QR code en grand »
   *   Then le QR code de l'événement occupe l'écran avec le nom de l'événement et le code à taper
   *   And « Fermer » ou la touche Échap me ramènent aux Paramètres
   */
  test("le QR code en grand, fermé par « Fermer » ou Échap", async ({ page }) => {
    await page.goto(PANEL);
    await page.getByRole("tab", { name: "Paramètres" }).click();
    const open = page.getByRole("button", { name: "Afficher le QR code en grand" });
    const dialog = page.getByRole("dialog", { name: "QR code de l'événement" });

    await open.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Salon de démonstration" })).toBeVisible();
    await expect(dialog.getByTestId("big-short-code")).toHaveText("BQYJ8M");
    const qr = (await dialog.getByTestId("big-qr").boundingBox())!;
    expect(qr.height).toBeGreaterThanOrEqual(900 * 0.5);
    // Same link as the small QR code.
    await expect(dialog.getByTestId("big-qr")).toHaveAttribute(
      "src",
      (await page.getByTestId("guest-qr").getAttribute("src"))!
    );

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();

    await open.click();
    await dialog.getByRole("button", { name: "Fermer" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Paramètres" })).toHaveAttribute("aria-selected", "true");
  });

  test("événement fermé : le QR code en grand le dit", async ({ page }) => {
    await page.goto(`${PANEL}?closed`);
    await page.getByRole("tab", { name: "Paramètres" }).click();
    await page.getByRole("button", { name: "Afficher le QR code en grand" }).click();
    await expect(page.getByRole("dialog")).toContainText("L'événement est fermé");
  });
});

/**
 * Scenario: Téléphone
 *   Given un téléphone de 390 × 844
 *   Then l'état est en haut et la file en dessous, sans défilement de côté
 */
test("téléphone : l'état en haut, la file dessous, rien ne déborde", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PANEL);

  const counters = (await page.getByTestId("counter-À imprimer").boundingBox())!;
  const queue = (await main(page).getByRole("region").first().boundingBox())!;
  expect(counters.y).toBeLessThan(queue.y);
  // The printer stays in the bar that never scrolls away (UX rule 1).
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByTestId("printer-status")).toBeInViewport();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
