import { test, expect } from "@playwright/test";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";

const URL = "/e/jeton-de-test";

/**
 * Scenario: Entrée directe par QR
 *   When je scanne le QR et j'ouvre l'URL
 *   Then j'arrive sur l'accueil de l'événement sans aucun formulaire
 *   And une session invité anonyme est créée
 */
test("entrée directe, sans formulaire", async ({ page }) => {
  const calls = await mockGuestBackend(page);

  await page.goto(URL);

  await expect(
    page.getByRole("heading", { name: "Salon de démonstration" })
  ).toBeVisible();
  await expect(page.locator("input:visible, textarea:visible")).toHaveCount(0);
  expect(calls.signups).toBeGreaterThanOrEqual(1);
  expect(calls.joins).toBeGreaterThanOrEqual(1);
});

/** Cas limite : double scan, une seule session créée. */
test("un second scan réutilise la même session", async ({ page }) => {
  const calls = await mockGuestBackend(page);
  await page.goto(URL);
  await expect(page.getByRole("heading")).toBeVisible();
  const signups = calls.signups;

  await page.goto(URL);
  await expect(page.getByRole("heading")).toBeVisible();

  expect(calls.signups).toBe(signups);
});

/**
 * Scenario: Token invalide
 *   Then je vois un message neutre et aucune donnée d'événement
 */
test("lien invalide : message neutre et aucune session", async ({ page }) => {
  const calls = await mockGuestBackend(page, { entry: "invalid" });

  await page.goto(URL);

  await expect(page.getByText("Ce lien n'est pas valide")).toBeVisible();
  await expect(page.getByRole("heading")).toHaveCount(0);
  expect(calls.signups).toBe(0);
});

/**
 * Scenario: Événement fermé
 *   Then je vois un message indiquant que l'événement est terminé
 */
test("événement terminé", async ({ page }) => {
  const calls = await mockGuestBackend(page, { entry: "closed" });

  await page.goto(URL);

  await expect(page.getByText("Cet événement est terminé")).toBeVisible();
  expect(calls.signups).toBe(0);
});

/** Cas limite : réseau lent, écran de chargement avec message simple. */
test("un écran de chargement rassure pendant l'ouverture", async ({ page }) => {
  await mockGuestBackend(page);
  await page.route("**/rest/v1/rpc/get_event_entry", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.fallback();
  });

  await page.goto(URL);

  await expect(page.getByText("Ouverture de l'événement")).toBeVisible();
});

test("sans réseau, l'invité peut réessayer", async ({ page }) => {
  const backend = { failEntry: true };
  await mockGuestBackend(page, backend);
  await page.goto(URL);
  await expect(page.getByText("Vérifiez votre connexion")).toBeVisible();

  backend.failEntry = false;
  await page.getByRole("button", { name: "Réessayer" }).click();

  await expect(page.getByRole("heading")).toBeVisible();
});

/**
 * Cas limite : cookies et stockage bloqués (navigation privée stricte).
 * Depuis le 2026-12-19, l'invité entre quand même : la session tient dans la page.
 */
test("navigateur bloquant cookies et stockage : l'invité entre quand même", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "cookieEnabled", { value: false });
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
  });
  const calls = await mockGuestBackend(page);

  await page.goto(URL);

  await expect(page.getByRole("heading", { name: "Salon de démonstration" })).toBeVisible();
  await expect(page.getByText("navigation privée")).toHaveCount(0);
  expect(calls.signups).toBeGreaterThanOrEqual(1);
  expect(calls.joins).toBeGreaterThanOrEqual(1);
});

/**
 * Test grandeur nature du 2026-12-18 : sur iPhone, la session disparaissait du
 * navigateur quelques secondes après l'entrée, et les requêtes suivantes
 * partaient sans elle (refusées). La page garde maintenant la session en mémoire.
 */
test("la session tient même si le navigateur efface ce qu'il a gardé", async ({ page, context }) => {
  const calls = await mockGuestBackend(page);
  await mockPhotoBackend(page);
  await page.goto(URL);
  await expect(page.getByRole("heading", { name: "Salon de démonstration" })).toBeVisible();
  const signups = calls.signups;

  await context.clearCookies();
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  const request = await page.waitForRequest("**/rest/v1/rpc/get_print_availability", {
    timeout: 15_000,
  });
  const token = (request.headers().authorization ?? "").replace(/^Bearer /, "");
  const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString() || "{}");
  expect(payload.role).toBe("authenticated");
  // Same guest: no new anonymous sign-in behind the scenes.
  expect(calls.signups).toBe(signups);
});

/** La session de l'invité n'est plus dans un cookie : seul l'admin en garde un. */
test("aucun cookie de session pour l'invité", async ({ page, context }) => {
  await mockGuestBackend(page);
  await page.goto(URL);
  await expect(page.getByRole("heading", { name: "Salon de démonstration" })).toBeVisible();

  const cookies = await context.cookies();
  expect(cookies.filter((cookie) => cookie.name.startsWith("sb-"))).toHaveLength(0);
  expect(await page.evaluate(() => window.localStorage.getItem("the-spot-guest-session"))).toContain(
    "access_token"
  );
});

test("la page d'entrée n'est pas indexée", async ({ page }) => {
  await mockGuestBackend(page);
  await page.goto(URL);

  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/
  );
});
