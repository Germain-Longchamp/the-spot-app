import { test, expect, Page } from "@playwright/test";
import { mockGuestBackend } from "./support/guest-mocks";

// SCRUM-82 — First opening of an event: logo, the event's name, the three
// steps, then "C'est parti". Once per event on this phone.

const URL = "/e/jeton-de-test";
const intro = (page: Page) => page.getByTestId("event-intro");
const home = (page: Page) => page.getByRole("link", { name: /Prendre une photo/ }).or(page.getByRole("button", { name: /Prendre une photo/ }));

test.use({ viewport: { width: 390, height: 844 } });

/**
 * Scenario: Première ouverture
 *   Given je scanne le QR code d'un événement pour la première fois sur ce téléphone
 *   Then l'intro montre le logo, le nom et la date de l'événement, puis les trois étapes
 *   And le bouton « C'est parti » m'amène à l'accueil
 */
test("première ouverture : logo, nom, date, trois étapes, puis l'accueil", async ({ page }) => {
  await mockGuestBackend(page, { intro: true, event: { name: "Camille & Hugo", event_date: "2027-01-16" } });
  await page.goto(URL);

  await expect(intro(page)).toBeVisible();
  await expect(intro(page).getByTestId("logo")).toBeVisible();
  await expect(intro(page).getByRole("heading", { level: 1 })).toHaveText("Camille & Hugo");
  await expect(intro(page)).toContainText("16 janvier 2027");
  const steps = intro(page).getByRole("list", { name: "Comment ça marche" }).getByRole("listitem");
  await expect(steps).toHaveText([/Prenez une photo/, /Imprimez-la/, /Récupérez-la/]);

  const go = intro(page).getByRole("button", { name: "C'est parti" });
  await expect(go).toBeVisible();
  await go.click();
  await expect(intro(page)).toHaveCount(0);
  await expect(home(page)).toBeVisible();
});

test("événement sans date : pas de surtitre", async ({ page }) => {
  await mockGuestBackend(page, { intro: true });
  await page.goto(URL);

  await expect(intro(page).getByRole("heading", { level: 1 })).toHaveText("Salon de démonstration");
  await expect(intro(page).locator("p")).toHaveCount(0);
});

/**
 * Scenario: Une seule fois par événement
 *   Given j'ai déjà vu l'intro de cet événement
 *   When je rouvre le lien ou recharge la page
 *   Then j'arrive directement sur l'accueil
 */
test("une seule fois : rechargée, la page ouvre l'accueil", async ({ page }) => {
  await mockGuestBackend(page, { intro: true });
  await page.goto(URL);
  await expect(intro(page)).toBeVisible();

  await page.reload();
  await expect(home(page)).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
});

/**
 * Scenario: Autre événement
 *   Given j'ai vu l'intro d'un événement A
 *   When j'ouvre le lien d'un événement B
 *   Then l'intro de B s'affiche avec son nom
 */
test("autre événement : sa propre intro", async ({ page }) => {
  await page.addInitScript(() =>
    window.localStorage.setItem("the-spot:intro-seen:99999999-9999-4999-8999-999999999999", "1")
  );
  await mockGuestBackend(page, { intro: true, event: { name: "Événement B" } });
  await page.goto(URL);

  await expect(intro(page).getByRole("heading", { level: 1 })).toHaveText("Événement B");
});

/**
 * Scenario: Passer
 *   When je touche « Passer » pendant l'animation
 *   Then j'arrive sur l'accueil et l'intro ne revient plus
 */
test("« Passer » : l'accueil, et plus d'intro ensuite", async ({ page }) => {
  await mockGuestBackend(page, { intro: true });
  await page.goto(URL);

  await intro(page).getByRole("button", { name: "Passer" }).click();
  await expect(home(page)).toBeVisible();
  await page.reload();
  await expect(home(page)).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
});

/**
 * Scenario: Lien invalide ou événement fermé
 *   Given le lien est invalide ou l'événement fermé
 *   Then aucune intro, le message habituel s'affiche
 */
for (const [entry, message] of [
  ["invalid", "Ce lien n'est pas valide"],
  ["closed", "Cet événement est terminé"],
] as const) {
  test(`lien ${entry} : pas d'intro, le message habituel`, async ({ page }) => {
    await mockGuestBackend(page, { intro: true, entry });
    await page.goto(URL);

    await expect(page.getByText(message)).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
  });
}

test("arrivée sur « Vos tirages » par un lien : pas d'intro", async ({ page }) => {
  await mockGuestBackend(page, { intro: true });
  await page.goto(`${URL}#tirages`);

  await expect(page.getByRole("heading", { name: "Vos tirages" }).or(home(page))).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
});

/**
 * Scenario: Moins d'animations
 *   Given mon téléphone demande moins d'animations
 *   Then l'intro s'affiche en simple fondu avec le même contenu
 */
test.describe("moins d'animations", () => {
  test.use({ reducedMotion: "reduce" });

  test("simple fondu, même contenu, tout de suite", async ({ page }) => {
    await mockGuestBackend(page, { intro: true });
    await page.goto(URL);

    await expect(intro(page)).toHaveAttribute("data-still", "true");
    await expect(intro(page)).toHaveClass(/animate-fade-in/);
    await expect(intro(page).getByTestId("intro-print")).toHaveCount(0);
    await expect(intro(page).getByRole("listitem")).toHaveCount(3);
    await expect(intro(page).getByRole("button", { name: "C'est parti" })).toBeVisible();
  });
});

/**
 * Scenario: Petit téléphone
 *   Given un téléphone de 320 × 568
 *   Then logo, nom, étapes et bouton tiennent sans débordement
 */
test.describe("petit téléphone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("tout tient, même avec un nom long", async ({ page }) => {
    await mockGuestBackend(page, {
      intro: true,
      event: { name: "Mariage de Camille et Hugo Delacroix", event_date: "2027-01-16" },
    });
    await page.goto(URL);
    const go = intro(page).getByRole("button", { name: "C'est parti" });
    await expect(go).toBeVisible();
    // Past the entrance animations: everything in its final place.
    await page.waitForTimeout(5_000);

    const box = await go.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(568);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
    const steps = await intro(page).getByRole("listitem").evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect())
    );
    const heading = await intro(page).getByRole("heading", { level: 1 }).boundingBox();
    expect(heading!.y + heading!.height).toBeLessThanOrEqual(steps[0].y);
    expect(steps[2].bottom).toBeLessThanOrEqual(box!.y);
  });
});
