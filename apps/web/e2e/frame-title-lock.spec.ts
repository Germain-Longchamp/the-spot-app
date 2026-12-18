import { randomUUID } from "crypto";
import { test, expect, Page } from "@playwright/test";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { takePhoto } from "./support/camera";
import { plain } from "./support/images";
import { Fixture, TestDb } from "./support/test-db";

// SCRUM-87 — The admin may lock the title of the prints: the guests then write
// only the second line, and the server keeps the event's title.

const EVENT = "11111111-1111-4111-8111-111111111111";

async function openPreview(page: Page, event: Record<string, unknown> = {}) {
  await mockGuestBackend(page, { event: { name: "Crémaillère", frame_title: "Chez Léa & Tom", ...event } });
  const calls = await mockPhotoBackend(page);
  await page.goto("/e/jeton-de-test");
  await takePhoto(page, await plain(800, 1000, [200, 120, 90]));
  return calls;
}

test.describe("« Votre photo »", () => {
  /**
   * Scenario: Panneau de l'invité, titre verrouillé
   *   Then il voit le titre grisé avec « Choisi par l'organisateur », non modifiable
   *   And il peut écrire la deuxième ligne, l'aperçu suit chaque frappe
   */
  test("titre verrouillé : affiché, non modifiable ; la deuxième ligne suit chaque frappe", async ({ page }) => {
    const calls = await openPreview(page, { frame_title_locked: true });
    await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();

    const locked = page.getByTestId("frame-title-locked");
    await expect(locked).toContainText("Chez Léa & Tom");
    await expect(locked).toContainText("Choisi par l'organisateur");
    await expect(page.getByLabel("Votre petit mot")).toHaveCount(0);
    await expect(page.getByTestId("frame-text-editor").getByRole("textbox")).toHaveCount(1);

    const line2 = page.getByLabel("Deuxième ligne (facultative)");
    // Germain, 2026-12-18: the panel opens without the keyboard.
    await expect(line2).not.toBeFocused();
    await line2.pressSequentially("Pendaison");
    await expect(page.getByTestId("print-line2").first()).toHaveText(/Pendaison/i);
    await expect(page.getByTestId("print-line1").first()).toHaveText("Chez Léa & Tom");

    await page.getByRole("button", { name: "C'est bon" }).click();
    await page.getByRole("button", { name: "Imprimer" }).click();
    await expect(page.getByRole("status").first()).toContainText("C'est noté");
    expect(calls.registers[0]).toMatchObject({ p_frame_line1: "Chez Léa & Tom", p_frame_line2: "Pendaison" });
    expect(calls.prints[0]).toMatchObject({ p_frame_line1: "Chez Léa & Tom", p_frame_line2: "Pendaison" });
  });

  /** Scenario: Titre modifiable (par défaut) — comme aujourd'hui. */
  test("sans réglage : le titre se modifie comme aujourd'hui", async ({ page }) => {
    const calls = await openPreview(page);
    await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();
    await expect(page.getByTestId("frame-title-locked")).toHaveCount(0);
    await page.getByLabel("Votre petit mot").fill("Tonton Michel");
    await page.getByRole("button", { name: "C'est bon" }).click();
    await page.getByRole("button", { name: "Garder pour plus tard" }).click();
    await expect(page.getByRole("heading", { name: "Photo enregistrée" })).toBeVisible();
    expect(calls.registers[0]).toMatchObject({ p_frame_line1: "Tonton Michel" });
  });

  /**
   * Cas limite: petit téléphone (320 × 568) — le titre verrouillé, le champ du
   * sous-titre et « C'est bon » restent visibles.
   */
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    test(`${size.width} × ${size.height} : titre, deuxième ligne et « C'est bon » visibles`, async ({ page }) => {
      await page.setViewportSize(size);
      await openPreview(page, { frame_title_locked: true });
      await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();
      for (const el of [
        page.getByTestId("frame-title-locked"),
        page.getByLabel("Deuxième ligne (facultative)"),
        page.getByRole("button", { name: "C'est bon" }),
      ]) {
        await expect(el).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    });
  }
});

test.describe("admin", () => {
  /**
   * Scenario: Verrouiller le titre
   *   Given l'admin désactive « Les invités peuvent modifier le titre »
   *   Then le réglage est enregistré
   * Scenario: Déverrouiller
   */
  test("« Les invités peuvent modifier le titre » : activé par défaut, enregistré dans les deux sens", async ({
    page,
  }) => {
    await page.goto(`/dev/admin/evenements/${EVENT}/tirage`);
    const toggle = page.getByRole("switch", { name: /Les invités peuvent modifier le titre/ });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(page.getByTestId("section-text-saved")).toHaveText(/Enregistré/);
    await expect(toggle).not.toBeChecked();
    await expect(page.getByTestId("preview-title-locked")).toBeVisible();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(page.getByTestId("preview-title-locked")).toHaveCount(0);
    await expect(page.getByTestId("frame-title-lock-calls")).toHaveText("true|false");
  });

  test("session expirée : message, et l'interrupteur revient", async ({ page }) => {
    await page.goto(`/dev/admin/evenements/${EVENT}/tirage?verrou=refus`);
    const toggle = page.getByRole("switch", { name: /Les invités peuvent modifier le titre/ });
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
  const setLock = (admin: string, eventId: string, locked: boolean | null) =>
    db.service<Record<string, unknown>>("admin_set_frame_title_lock", admin, eventId, locked);

  async function register(f: Pick<Fixture, "userId" | "eventId">, line1: string, line2: string) {
    const photoId = randomUUID();
    await db.as("authenticated", f.userId, (client) =>
      client.query(
        `select public.register_photo($1, $2, false, false, null::int, null::int,
           null::float8, null::float8, null::float8, null::float8, $3::text, $4::text)`,
        [photoId, f.eventId, line1, line2]
      )
    );
    return photoId;
  }
  const printWith = (f: Fixture, photoId: string, line1: string | null, line2: string | null) =>
    db.as("authenticated", f.userId, async (client) =>
      (
        await client.query("select public.create_print_job($1, $2, $3, $4) as r", [
          photoId,
          randomUUID(),
          line1,
          line2,
        ])
      ).rows[0].r
    );
  const lines = async (table: "photos" | "print_jobs", column: string, id: string) =>
    (
      await db.admin.query(`select frame_line1, frame_line2 from public.${table} where ${column} = $1`, [id])
    ).rows[0];

  /**
   * Scenario: Verrouiller le titre — enregistré, tracé, reçu par les invités.
   * Scenario: Titre modifiable (par défaut)
   */
  test("modifiable par défaut ; verrou tracé et reçu par les invités", async () => {
    const f = await db.seed();
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    const join = async () =>
      (
        await db.as("authenticated", f.userId, (client) =>
          client.query("select public.join_event($1) as r", [rows[0].access_token])
        )
      ).rows[0].r.event.frame_title_locked;
    expect(await join()).toBe(false);

    const admin = await adminUser();
    expect(await setLock(admin, f.eventId, true)).toEqual({ result: "applied", frame_title_locked: true });
    expect(await join()).toBe(true);
    const trace = await db.admin.query("select action, admin_user_id from public.admin_actions where event_id = $1", [
      f.eventId,
    ]);
    expect(trace.rows).toEqual([{ action: "set_frame_title_lock", admin_user_id: admin }]);
  });

  /**
   * Scenario: Le serveur impose le titre
   *   When un téléphone envoie une photo avec un autre titre
   *   Then la photo et son tirage portent le titre de l'événement
   *   And la deuxième ligne de l'invité est gardée
   */
  test("verrouillé : la photo et son tirage portent le titre de l'événement, la deuxième ligne est gardée", async () => {
    const f = await db.seed();
    await db.admin.query("update public.events set frame_title = 'Chez Léa & Tom' where id = $1", [f.eventId]);
    const free = await register(f, "Tonton Michel", "Avant");
    await setLock(await adminUser(), f.eventId, true);

    const photoId = await register(f, "Autre titre", "Pendaison");
    expect(await lines("photos", "id", photoId)).toEqual({ frame_line1: "Chez Léa & Tom", frame_line2: "Pendaison" });

    const job = await printWith(f, photoId, "Encore un autre", "Pendaison");
    expect(job.result).toBe("created");
    expect(await lines("print_jobs", "photo_id", photoId)).toEqual({
      frame_line1: "Chez Léa & Tom",
      frame_line2: "Pendaison",
    });

    // A photo sent before the lock keeps its texts (SCRUM-79).
    expect(await lines("photos", "id", free)).toEqual({ frame_line1: "Tonton Michel", frame_line2: "Avant" });
    await printWith(f, free, null, null);
    expect(await lines("print_jobs", "photo_id", free)).toEqual({ frame_line1: "Tonton Michel", frame_line2: "Avant" });
  });

  test("sans texte d'événement : le nom de l'événement", async () => {
    const f = await db.seed();
    await setLock(await adminUser(), f.eventId, true);
    const photoId = await register(f, "Autre titre", "");
    const { rows } = await db.admin.query("select name from public.events where id = $1", [f.eventId]);
    expect((await lines("photos", "id", photoId)).frame_line1).toBe(rows[0].name);
  });

  test("déverrouillé : le titre de l'invité revient", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    await setLock(admin, f.eventId, true);
    await setLock(admin, f.eventId, false);
    const photoId = await register(f, "Tonton Michel", "");
    expect((await lines("photos", "id", photoId)).frame_line1).toBe("Tonton Michel");
  });

  test("valeur absente, événement inconnu ou purgé : refusé, sans trace", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    expect(await setLock(admin, f.eventId, null)).toEqual({ result: "invalid" });
    expect(await setLock(admin, randomUUID(), true)).toEqual({ result: "not_found" });
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [f.eventId]);
    expect(await setLock(admin, f.eventId, true)).toEqual({ result: "not_found" });
    const trace = await db.admin.query("select count(*)::int as n from public.admin_actions where event_id = $1", [
      f.eventId,
    ]);
    expect(trace.rows[0].n).toBe(0);
  });

  /**
   * Scenario: Droits
   *   Given un invité ou un opérateur
   *   Then il ne peut pas changer le verrou du titre
   * (The operator has no database role of their own: their actions go
   * through the server with checked functions, none of which touches it.)
   */
  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : verrou refusé`, async () => {
      const f = await db.seed();
      const user = role === "anon" ? null : f.userId;
      await expect(
        db.as(role, user, (client) =>
          client.query("select public.admin_set_frame_title_lock($1, $2, true)", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      const direct = await db
        .as(role, user, (client) =>
          client.query("update public.events set frame_title_locked = true where id = $1", [f.eventId])
        )
        .then((r) => r.rowCount, () => 0);
      expect(direct).toBe(0);
    });
  }
});
