import { randomUUID } from "crypto";
import { test, expect, Page } from "@playwright/test";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { plain } from "./support/images";
import { TestDb } from "./support/test-db";

// SCRUM-92 — Photo import is back, as an option of each event (off by
// default) and as a discreet link under « Prendre une photo ».

const URL = "/e/jeton-de-test";
const ADMIN_TAB = "/dev/admin/evenements/11111111-1111-4111-8111-111111111111/tirage";

const importLink = (page: Page) => page.getByRole("button", { name: "ou importer depuis vos photos" });
const choose = (page: Page, name: string, mimeType: string, buffer: Buffer) =>
  page.getByLabel("Choisir une photo").setInputFiles({ name, mimeType, buffer });

async function open(page: Page, photoImport = true) {
  await mockGuestBackend(page, { event: { photo_import: photoImport } });
  const calls = await mockPhotoBackend(page);
  await page.goto(URL);
  await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeVisible();
  return calls;
}

test.describe("accueil invité", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  /**
   * Scenario: Désactivé par défaut
   *   Then l'accueil invité ne montre aucun lien d'import
   */
  test("import désactivé : ni lien ni sélecteur", async ({ page }) => {
    await open(page, false);
    await expect(importLink(page)).toHaveCount(0);
    await expect(page.getByLabel("Choisir une photo")).toHaveCount(0);
  });

  test("ancienne version du serveur (pas de réglage) : pas d'import", async ({ page }) => {
    await mockGuestBackend(page);
    await page.goto(URL);
    await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeVisible();
    await expect(importLink(page)).toHaveCount(0);
  });

  /**
   * Scenario: Moins visible que la prise de photo
   *   Given l'import est activé
   *   When j'ouvre l'accueil de l'événement sur un téléphone de 390 × 844
   *   Then le lien d'import est sous le bouton « Prendre une photo »
   *   And il n'a ni fond plein ni grande icône, et son texte est plus petit que celui du bouton
   */
  test("le lien est sous « Prendre une photo », bien moins visible", async ({ page }) => {
    await open(page);
    const take = page.getByRole("button", { name: "Prendre une photo" });
    const link = importLink(page);
    await expect(link).toBeInViewport();

    const takeBox = (await take.boundingBox())!;
    const linkBox = (await link.boundingBox())!;
    expect(linkBox.y).toBeGreaterThanOrEqual(takeBox.y + takeBox.height);
    expect(linkBox.height).toBeGreaterThanOrEqual(44);

    const look = await link.evaluate((el) => {
      const style = getComputedStyle(el);
      return { background: style.backgroundColor, size: parseFloat(style.fontSize), svg: el.querySelector("svg") };
    });
    const titleSize = await take
      .getByText("Prendre une photo")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(look.background).toBe("rgba(0, 0, 0, 0)");
    expect(look.svg).toBeNull();
    expect(look.size).toBeLessThan(titleSize);
  });

  test("le lien ouvre le sélecteur de photos, une seule à la fois", async ({ page }) => {
    await open(page);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), importLink(page).click()]);
    expect(chooser.isMultiple()).toBe(false);
  });

  /**
   * Scenario: Import d'une photo valide
   *   When je touche « ou importer depuis vos photos » et choisis une photo
   *   Then j'arrive sur la prévisualisation avec ma photo
   *   And je peux l'imprimer comme une photo prise
   */
  test("une photo choisie arrive sur « Votre photo » et s'imprime", async ({ page }) => {
    const calls = await open(page);
    await choose(page, "photo.jpg", "image/jpeg", await plain(800, 1000, [200, 120, 90]));

    await expect(page.getByRole("img", { name: "Votre photo" })).toBeVisible();
    await page.getByRole("button", { name: "Imprimer", exact: true }).click();
    await expect(page.getByRole("heading", { name: "C'est parti pour l'impression !" })).toBeVisible();
    expect(calls.prints).toHaveLength(1);
  });

  /**
   * Scenario: Fichier refusé
   *   When je choisis un fichier qui n'est pas une photo, illisible ou de plus de 25 Mo
   *   Then un message clair me dit quoi faire et je reste sur l'accueil
   */
  for (const [label, file, text] of [
    ["pas une photo", { name: "note.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") }, "Ce fichier n'est pas une photo. Choisissez une image."],
    ["illisible", { name: "cassee.jpg", mimeType: "image/jpeg", buffer: Buffer.from("pas une image") }, "Nous n'arrivons pas à lire cette photo. Essayez-en une autre."],
    ["trop lourde", { name: "enorme.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(26 * 1024 * 1024) }, "Cette photo est trop lourde. Choisissez-en une de moins de 25 Mo."],
    ["photo d'iPhone illisible", { name: "iphone.heic", mimeType: "image/heic", buffer: Buffer.from("pas du heic") }, "Nous n'arrivons pas à lire cette photo. Essayez-en une autre."],
  ] as const) {
    test(`fichier refusé (${label}) : message clair, on reste sur l'accueil`, async ({ page }) => {
      await open(page);
      await choose(page, file.name, file.mimeType, Buffer.from(file.buffer));
      await expect(page.getByRole("alert").filter({ hasText: text })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeVisible();
      // No jargon for the guest.
      await expect(page.locator("body")).not.toContainText(/HEIC|upload/i);
    });
  }

  /**
   * Scenario: Annulation
   *   When je ferme le sélecteur sans choisir
   *   Then je reste sur l'accueil, sans message
   */
  test("fermer le sélecteur laisse sur l'accueil, sans message", async ({ page }) => {
    await open(page);
    await page.getByLabel("Choisir une photo").setInputFiles([]);
    await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "photo" })).toHaveCount(0);
  });

  test("caméra refusée : l'import est proposé à côté de « Réessayer »", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("refus", "NotAllowedError"));
    });
    await open(page);
    await page.getByRole("button", { name: "Prendre une photo" }).click();
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();

    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), importLink(page).click()]);
    expect(chooser).toBeTruthy();
  });

  test("caméra refusée, import désactivé : seulement « Réessayer »", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("refus", "NotAllowedError"));
    });
    await open(page, false);
    await page.getByRole("button", { name: "Prendre une photo" }).click();
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
    await expect(importLink(page)).toHaveCount(0);
  });
});

test.describe("admin", () => {
  /**
   * Scenario: Activation par l'admin
   *   When j'active « Les invités peuvent importer une photo »
   *   Then « Enregistré » apparaît à côté du titre « Photo »
   */
  test("« Les invités peuvent importer une photo » : désactivé par défaut, enregistré dès qu'on le change", async ({
    page,
  }) => {
    await page.goto(ADMIN_TAB);
    const toggle = page.getByRole("switch", { name: /Les invités peuvent importer une photo/ });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(page.getByTestId("section-photo-saved")).toHaveText(/Enregistré/);
    await expect(page.getByTestId("photo-import-calls")).toHaveText("true");
    await expect(toggle).toBeChecked();
    await expect(page.getByTestId("preview-summary")).toContainText("Import de photos possible.");
  });

  test("session expirée : message, et l'interrupteur revient", async ({ page }) => {
    await page.goto(`${ADMIN_TAB}?import=refus`);
    const toggle = page.getByRole("switch", { name: /Les invités peuvent importer une photo/ });
    await toggle.click();
    await expect(page.getByText("Votre session a expiré. Reconnectez-vous.")).toHaveAttribute("role", "alert");
    await expect(toggle).not.toBeChecked();
  });

  test("réseau coupé : erreur sous le réglage, et l'interrupteur revient", async ({ page }) => {
    await page.goto(`${ADMIN_TAB}?import=reseau`);
    const toggle = page.getByRole("switch", { name: /Les invités peuvent importer une photo/ });
    await toggle.click();
    await expect(page.getByTestId("section-photo").getByRole("alert")).toBeVisible();
    await expect(toggle).not.toBeChecked();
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
  const setImport = (admin: string, eventId: string, enabled: boolean | null) =>
    db.service<Record<string, unknown>>("admin_set_photo_import", admin, eventId, enabled);

  /**
   * Scenario: Désactivé par défaut / Activation / Désactivation
   *   Then le réglage est désactivé, l'activation est tracée et reçue par les invités,
   *   And une photo déjà importée reste quand on le désactive
   */
  test("désactivé par défaut, réglage tracé, reçu par les invités, photos gardées", async () => {
    const f = await db.seed();
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    const join = async () =>
      (
        await db.as("authenticated", f.userId, (client) =>
          client.query("select public.join_event($1) as r", [rows[0].access_token])
        )
      ).rows[0].r.event.photo_import;
    expect(await join()).toBe(false);

    const admin = await adminUser();
    expect(await setImport(admin, f.eventId, true)).toEqual({ result: "applied", photo_import: true });
    expect(await join()).toBe(true);

    const { photoId: photo } = await db.seedGuest(f.eventId);
    expect(await setImport(admin, f.eventId, false)).toEqual({ result: "applied", photo_import: false });
    expect(await join()).toBe(false);
    const kept = await db.admin.query("select count(*)::int as n from public.photos where id = $1", [photo]);
    expect(kept.rows[0].n).toBe(1);

    const trace = await db.admin.query(
      "select action, admin_user_id from public.admin_actions where event_id = $1 order by created_at",
      [f.eventId]
    );
    expect(trace.rows).toEqual([
      { action: "set_photo_import", admin_user_id: admin },
      { action: "set_photo_import", admin_user_id: admin },
    ]);
  });

  test("valeur absente, événement inconnu ou purgé : refusé, sans trace", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    expect(await setImport(admin, f.eventId, null)).toEqual({ result: "invalid" });
    expect(await setImport(admin, randomUUID(), true)).toEqual({ result: "not_found" });
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [f.eventId]);
    expect(await setImport(admin, f.eventId, true)).toEqual({ result: "not_found" });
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
          client.query("select public.admin_set_photo_import($1, $2, true)", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      const direct = await db
        .as(role, user, (client) =>
          client.query("update public.events set photo_import = true where id = $1", [f.eventId])
        )
        .then((r) => r.rowCount, () => 0);
      expect(direct).toBe(0);
    });
  }
});
