import { test, expect, type Page } from "@playwright/test";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { takePhoto } from "./support/camera";
import { plain } from "./support/images";

// SCRUM-89 — On « Votre photo », the pencil opens « Texte » and « Ambiance »:
// the guest picks an ambiance among those of the event, the print follows.

const OFFERED = { frame_ambiance: "solaire", offered_ambiances: ["crepuscule", "sauge", "cerise"] };

async function openPreview(page: Page, event: Record<string, unknown> = OFFERED) {
  await mockGuestBackend(page, { event: { name: "Crémaillère", ...event } });
  const calls = await mockPhotoBackend(page);
  await page.goto("/e/jeton-de-test");
  await takePhoto(page, await plain(800, 1000, [200, 120, 90]));
  return calls;
}
const printPage = (page: Page) => page.getByTestId("print-page").first();
const backgroundOf = (page: Page) => page.getByTestId("print-background").first();

async function openAmbiances(page: Page) {
  await page.getByRole("button", { name: "Personnaliser le tirage" }).click();
  await page.getByRole("tab", { name: "Ambiance" }).click();
}

test.describe("« Votre photo »", () => {
  /** Scenario: Choisir une ambiance */
  test("Crépuscule : l'aperçu suit aussitôt (fond, couleur, police) ; la vignette est sélectionnée", async ({ page }) => {
    await openPreview(page);
    await expect(backgroundOf(page)).toHaveAttribute("src", "/ambiances/solaire-apercu.jpg");
    await openAmbiances(page);
    const tiles = page.getByTestId("ambiance-row").getByRole("button");
    await expect(tiles).toHaveText([/Solaire$/, /Crépuscule$/, /Sauge$/, /Cerise$/]);
    await expect(page.getByRole("button", { name: "Solaire" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Crépuscule" }).click();
    await expect(page.getByRole("button", { name: "Crépuscule" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Solaire" })).toHaveAttribute("aria-pressed", "false");
    await expect(printPage(page)).toHaveAttribute("data-background", "image");
    await expect(backgroundOf(page)).toHaveAttribute("src", "/ambiances/crepuscule-apercu.jpg");
    await expect(page.getByTestId("print-line1").first()).toHaveCSS("color", "rgb(255, 255, 255)");
    expect(
      await page.getByTestId("print-line1").first().evaluate((el) => getComputedStyle(el).fontFamily)
    ).toMatch(/Dancing/);

    // Sauge: ink text, Courier Prime.
    await page.getByRole("button", { name: "Sauge" }).click();
    await expect(backgroundOf(page)).toHaveAttribute("src", "/ambiances/sauge-apercu.jpg");
    expect(
      await page.getByTestId("print-line1").first().evaluate((el) => getComputedStyle(el).fontFamily)
    ).toMatch(/Courier/);
  });

  /** Scenario: Imprimer dans l'ambiance choisie */
  test("Sauge choisie : la photo part avec l'ambiance Sauge", async ({ page }) => {
    const calls = await openPreview(page);
    await openAmbiances(page);
    await page.getByRole("button", { name: "Sauge" }).click();
    await page.getByRole("button", { name: "C'est bon" }).click();
    await page.getByRole("button", { name: "Imprimer" }).click();
    await expect(page.getByRole("status").first()).toContainText("C'est noté");
    expect(calls.registers[0]).toMatchObject({ p_frame_ambiance: "sauge" });
  });

  /** Scenario: Sans choix — en un appui, dans l'ambiance par défaut. */
  test("sans choix : imprimée en un appui, sans ambiance envoyée (le serveur prend celle par défaut)", async ({
    page,
  }) => {
    const calls = await openPreview(page);
    await page.getByRole("button", { name: "Imprimer" }).click();
    await expect(page.getByRole("status").first()).toContainText("C'est noté");
    expect(calls.registers[0]).not.toHaveProperty("p_frame_ambiance");
  });

  /** Scenario: Revenir à l'ambiance par défaut */
  test("Cerise puis la première vignette : retour à l'ambiance par défaut", async ({ page }) => {
    await openPreview(page);
    await openAmbiances(page);
    await page.getByRole("button", { name: "Cerise" }).click();
    await expect(backgroundOf(page)).toHaveAttribute("src", "/ambiances/cerise-apercu.jpg");
    await page.getByTestId("ambiance-row").getByRole("button").first().click();
    await expect(backgroundOf(page)).toHaveAttribute("src", "/ambiances/solaire-apercu.jpg");
  });

  /** Scenario: Une seule ambiance — le panneau du texte, comme aujourd'hui. */
  test("une seule ambiance : pas d'onglets, le crayon garde son nom", async ({ page }) => {
    await openPreview(page, { frame_ambiance: "creme", offered_ambiances: [] });
    await expect(printPage(page)).toHaveAttribute("data-background", "cream");
    await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByLabel("Votre petit mot")).toBeVisible();
  });

  test("ancienne version du serveur (pas d'ambiance) : le style de l'événement, pas d'onglets", async ({ page }) => {
    await openPreview(page, { frame_background: "cream" });
    await expect(printPage(page)).toHaveAttribute("data-background", "cream");
    await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();
    await expect(page.getByRole("tablist")).toHaveCount(0);
  });

  /** Cas limite: clavier ouvert sur Texte, puis Ambiance — le clavier se ferme. */
  test("du texte à l'ambiance : le champ quitte l'écran, le texte écrit reste", async ({ page }) => {
    await openPreview(page);
    await page.getByRole("button", { name: "Personnaliser le tirage" }).click();
    await expect(page.getByRole("tab", { name: "Texte" })).toHaveAttribute("aria-selected", "true");
    await page.getByLabel("Votre petit mot").fill("Chez nous");
    await page.getByRole("tab", { name: "Ambiance" }).click();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("INPUT");
    await page.getByRole("tab", { name: "Texte" }).click();
    await expect(page.getByLabel("Votre petit mot")).toHaveValue("Chez nous");
    await expect(page.getByTestId("print-line1").first()).toHaveText("Chez nous");
  });

  /** Règle: titre figé — l'onglet Texte suit cette règle, l'onglet Ambiance reste. */
  test("titre figé : l'onglet Ambiance reste disponible", async ({ page }) => {
    await openPreview(page, { ...OFFERED, frame_title: "Chez Léa", frame_title_locked: true });
    await page.getByRole("button", { name: "Personnaliser le tirage" }).click();
    await expect(page.getByTestId("frame-title-locked")).toBeVisible();
    await page.getByRole("tab", { name: "Ambiance" }).click();
    await page.getByRole("button", { name: "Cerise" }).click();
    await expect(backgroundOf(page)).toHaveAttribute("src", "/ambiances/cerise-apercu.jpg");
  });

  test("Personnalisée proposée sans image : absente de la rangée", async ({ page }) => {
    await openPreview(page, { frame_ambiance: "classique", offered_ambiances: ["personnalisee", "aube"] });
    await openAmbiances(page);
    await expect(page.getByTestId("ambiance-row").getByRole("button")).toHaveText([/Classique$/, /Aube$/]);
  });
});

/** Scenario: Petit téléphone */
test.describe("petit téléphone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("panneau sur « Ambiance » : le tirage entier, les vignettes et « C'est bon » visibles, sans débordement", async ({
    page,
  }) => {
    await openPreview(page, { frame_ambiance: "classique", offered_ambiances: ["creme", "solaire", "aube", "crepuscule", "riviera", "sauge", "nuit_ete", "cerise"] });
    await openAmbiances(page);
    await expect(printPage(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Classique" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "C'est bon" })).toBeInViewport({ ratio: 1 });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
    // The row scrolls sideways to the last one.
    await page.getByRole("button", { name: "Cerise" }).click();
    await expect(page.getByRole("button", { name: "Cerise" })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("écran ordinaire", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("390 × 844 : tirage, vignettes et « C'est bon » visibles", async ({ page }) => {
    await openPreview(page);
    await openAmbiances(page);
    for (const name of ["Solaire", "Cerise", "C'est bon"]) {
      await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    }
    await expect(printPage(page)).toBeInViewport({ ratio: 1 });
  });
});
