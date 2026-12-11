import { randomUUID } from "crypto";
import { test, expect, Page } from "@playwright/test";
import { applyMatrix, PHOTO_FILTERS, PHOTO_FILTER_IDS } from "../lib/guest/photo-filters";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { inspect, near, plain, Rgb } from "./support/images";
import { takePhoto } from "./support/camera";
import { TestDb } from "./support/test-db";

// SCRUM-86 — The guest chooses a filter on « Votre photo »; it is applied on
// the phone, so the photo sent, its page and the gallery are filtered.

const SKIN: Rgb = [200, 120, 90];

/** One pixel through a filter, as the phone computes it. */
function through(id: keyof typeof PHOTO_FILTERS, [r, g, b]: Rgb): Rgb {
  const pixels = new Uint8ClampedArray([r, g, b, 255]);
  applyMatrix(pixels, PHOTO_FILTERS[id].matrix);
  return [pixels[0], pixels[1], pixels[2]];
}

/** The centre pixel of the photo in the preview, read as the browser drew it. */
async function previewPixel(page: Page): Promise<Rgb> {
  return page.getByTestId("print-photo").first().evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    const d = context.getImageData(img.naturalWidth >> 1, img.naturalHeight >> 1, 1, 1).data;
    return [d[0], d[1], d[2]] as Rgb;
  });
}

async function openPreview(page: Page, event: Record<string, unknown> = {}) {
  await mockGuestBackend(page, { event: { name: "Crémaillère", ...event } });
  const calls = await mockPhotoBackend(page);
  await page.goto("/e/jeton-de-test");
  await takePhoto(page, await plain(800, 1000, SKIN));
  return calls;
}

/** The photo file sent (not its thumbnail). */
const sentPhoto = (uploads: { path: string; body: Buffer | null }[]) =>
  uploads.find((u) => !u.path.includes("thumb"))!.body!;

test.describe("filtres", () => {
  test("six filtres, « Aucun » d'abord", () => {
    expect(PHOTO_FILTER_IDS).toEqual(["none", "bw", "sepia", "warm", "vintage", "cine"]);
    expect(PHOTO_FILTER_IDS.map((id) => PHOTO_FILTERS[id].label)).toEqual([
      "Aucun",
      "Noir & blanc",
      "Sépia",
      "Chaleureux",
      "Vintage",
      "Ciné",
    ]);
  });

  test("calcul pixel par pixel : aucun ne change rien, noir & blanc donne du gris, sépia du brun", () => {
    expect(through("none", SKIN)).toEqual(SKIN);
    const [r, g, b] = through("bw", SKIN);
    expect(r).toBe(g);
    expect(g).toBe(b);
    const [sr, sg, sb] = through("sepia", [128, 128, 128]);
    expect(sr).toBeGreaterThan(sg);
    expect(sg).toBeGreaterThan(sb);
    // Every filter keeps values in range, even on pure white and black.
    for (const id of PHOTO_FILTER_IDS) {
      for (const pixel of [through(id, [255, 255, 255]), through(id, [0, 0, 0])]) {
        for (const v of pixel) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(255);
      }
    }
  });
});

test.describe("« Votre photo »", () => {
  /**
   * Scenario: Choisir un filtre
   *   When je touche « Noir & blanc »
   *   Then l'aperçu du tirage montre ma photo en noir et blanc
   *   And la vignette « Noir & blanc » est sélectionnée
   */
  test("noir & blanc : l'aperçu passe en gris, la vignette est sélectionnée", async ({ page }) => {
    await openPreview(page);
    const row = page.getByRole("group", { name: "Filtre de la photo" });
    await expect(row.getByRole("button")).toHaveCount(6);
    await expect(row.getByRole("button", { name: "Aucun" })).toHaveAttribute("aria-pressed", "true");

    await row.getByRole("button", { name: "Noir & blanc" }).click();
    await expect(row.getByRole("button", { name: "Noir & blanc" })).toHaveAttribute("aria-pressed", "true");
    await expect(row.getByRole("button", { name: "Aucun" })).toHaveAttribute("aria-pressed", "false");
    await expect
      .poll(async () => {
        const [r, g, b] = await previewPixel(page);
        return Math.max(r, g, b) - Math.min(r, g, b);
      })
      .toBeLessThanOrEqual(3);
  });

  /**
   * Scenario: Imprimer avec le filtre
   *   Given j'ai choisi « Sépia »
   *   When je lance l'impression
   *   Then la photo envoyée est en sépia
   *   And le texte du pied garde sa couleur
   */
  test("sépia : la photo envoyée est en sépia, le texte du pied garde sa couleur", async ({ page }) => {
    const calls = await openPreview(page);
    await page.getByRole("button", { name: "Sépia" }).click();
    await expect.poll(async () => near(await previewPixel(page), through("sepia", SKIN), 8)).toBe(true);
    expect(await page.getByTestId("print-line1").first().evaluate((el) => getComputedStyle(el).color)).toBe(
      "rgb(173, 53, 78)"
    );
    await page.getByRole("button", { name: "Imprimer" }).click();
    await expect(page.getByRole("status").first()).toContainText("C'est noté");
    const sent = await inspect(sentPhoto(calls.uploads));
    expect(near(sent.at(sent.width / 2, sent.height / 2), through("sepia", SKIN), 8)).toBe(true);
  });

  /** Scenario: Sans filtre — la photo part sans filtre, comme aujourd'hui. */
  test("sans filtre : la photo part telle quelle", async ({ page }) => {
    const calls = await openPreview(page);
    await page.getByRole("button", { name: "Imprimer" }).click();
    await expect(page.getByRole("status").first()).toContainText("C'est noté");
    const sent = await inspect(sentPhoto(calls.uploads));
    expect(near(sent.at(sent.width / 2, sent.height / 2), SKIN, 6)).toBe(true);
  });

  /**
   * Scenario: Changer d'avis
   *   Given j'ai choisi « Vintage »
   *   When je touche « Aucun »
   *   Then l'aperçu revient à la photo d'origine
   */
  test("vintage puis aucun : l'aperçu revient à la photo d'origine", async ({ page }) => {
    await openPreview(page);
    await page.getByRole("button", { name: "Vintage" }).click();
    await expect.poll(async () => near(await previewPixel(page), through("vintage", SKIN), 8)).toBe(true);
    await page.getByRole("button", { name: "Aucun" }).click();
    await expect.poll(async () => near(await previewPixel(page), SKIN, 6)).toBe(true);
  });

  /** Scenario: Filtres désactivés — « Votre photo » n'affiche pas de vignettes. */
  test("filtres désactivés par l'admin : pas de vignettes", async ({ page }) => {
    await openPreview(page, { photo_filters: false });
    await expect(page.getByRole("button", { name: "Imprimer" })).toBeVisible();
    await expect(page.getByTestId("photo-filters")).toHaveCount(0);
  });

  test("ancienne version du serveur (pas de réglage) : filtres proposés", async ({ page }) => {
    await openPreview(page);
    await expect(page.getByTestId("photo-filters")).toBeVisible();
  });

  /**
   * Scenario: Petit téléphone
   *   Given un téléphone de 320 × 568
   *   Then les vignettes, l'aperçu et le bouton d'impression restent visibles, sans débordement
   */
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    test(`${size.width} × ${size.height} : tout est visible, rien ne déborde`, async ({ page }) => {
      await page.setViewportSize(size);
      await openPreview(page);
      for (const el of [
        page.getByTestId("photo-filters"),
        page.getByTestId("print-page").first(),
        page.getByRole("button", { name: "Imprimer" }),
      ]) {
        await expect(el).toBeInViewport({ ratio: 1 });
      }
      // The row may scroll sideways, the page never.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      // Each choice is at least 44 px wide and tall.
      const box = await page.getByRole("button", { name: "Sépia" }).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    });
  }
});

test.describe("admin", () => {
  test("« Proposer les filtres aux invités » : activé par défaut, enregistré dès qu'on le change", async ({ page }) => {
    await page.goto("/dev/admin/evenements/11111111-1111-4111-8111-111111111111/tirage");
    const toggle = page.getByRole("switch", { name: /Proposer les filtres aux invités/ });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(page.getByText("Enregistré : pas de filtre proposé aux invités.")).toBeVisible();
    await expect(page.getByTestId("photo-filters-calls")).toHaveText("false");
    await expect(toggle).not.toBeChecked();
  });

  test("session expirée : message, et l'interrupteur revient", async ({ page }) => {
    await page.goto("/dev/admin/evenements/11111111-1111-4111-8111-111111111111/tirage?filtres=refus");
    const toggle = page.getByRole("switch", { name: /Proposer les filtres aux invités/ });
    await toggle.click();
    await expect(page.getByText("Votre session a expiré. Reconnectez-vous.")).toHaveAttribute("role", "alert");
    await expect(toggle).toBeChecked();
  });
});

test.describe("base de données", () => {
  let db: TestDb;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    db = await TestDb.start();
  });
  test.afterAll(async () => {
    await db?.stop();
  });

  async function adminUser() {
    const id = randomUUID();
    await db.admin.query("insert into auth.users (id) values ($1)", [id]);
    return id;
  }
  const setFilters = (admin: string, eventId: string, enabled: boolean | null) =>
    db.service<Record<string, unknown>>("admin_set_photo_filters", admin, eventId, enabled);

  test("activés par défaut, réglage tracé, reçu par les invités", async () => {
    const f = await db.seed();
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    const join = async () =>
      (
        await db.as("authenticated", f.userId, (client) =>
          client.query("select public.join_event($1) as r", [rows[0].access_token])
        )
      ).rows[0].r.event.photo_filters;
    expect(await join()).toBe(true);

    const admin = await adminUser();
    expect(await setFilters(admin, f.eventId, false)).toEqual({ result: "applied", photo_filters: false });
    expect(await join()).toBe(false);
    const trace = await db.admin.query("select action, admin_user_id from public.admin_actions where event_id = $1", [
      f.eventId,
    ]);
    expect(trace.rows).toEqual([{ action: "set_photo_filters", admin_user_id: admin }]);
  });

  test("valeur absente, événement inconnu ou purgé : refusé, sans trace", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    expect(await setFilters(admin, f.eventId, null)).toEqual({ result: "invalid" });
    expect(await setFilters(admin, randomUUID(), false)).toEqual({ result: "not_found" });
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [f.eventId]);
    expect(await setFilters(admin, f.eventId, false)).toEqual({ result: "not_found" });
    const trace = await db.admin.query("select count(*)::int as n from public.admin_actions where event_id = $1", [
      f.eventId,
    ]);
    expect(trace.rows[0].n).toBe(0);
  });

  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : réglage refusé`, async () => {
      const f = await db.seed();
      const user = role === "anon" ? null : f.userId;
      await expect(
        db.as(role, user, (client) =>
          client.query("select public.admin_set_photo_filters($1, $2, false)", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      const direct = await db
        .as(role, user, (client) =>
          client.query("update public.events set photo_filters = false where id = $1", [f.eventId])
        )
        .then((r) => r.rowCount, () => 0);
      expect(direct).toBe(0);
    });
  }
});
