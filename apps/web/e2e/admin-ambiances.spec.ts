import { randomUUID } from "crypto";
import { test, expect } from "@playwright/test";
import { textColorFor } from "../lib/admin/frame-style";
import { ambianceList } from "../lib/print/ambiances";
import { plain } from "./support/images";
import { Fixture, TestDb } from "./support/test-db";

// SCRUM-90 — The admin chooses the default ambiance of the prints and the
// ones the guests may choose, in place of the paper, colour and font settings.

const EVENT = "11111111-1111-4111-8111-111111111111";
const TIRAGE = `/dev/admin/evenements/${EVENT}/tirage`;

test.describe("règles", () => {
  test("liste enregistrée : ambiances connues seulement, dans l'ordre de la bibliothèque", () => {
    expect(ambianceList(["sauge", "inconnue", "riviera", "sauge"])).toEqual(["riviera", "sauge"]);
    expect(ambianceList(null)).toEqual([]);
  });

  /** Scenario: Ambiance Personnalisée — une couleur de texte lisible. */
  test("image sombre : texte blanc ; image claire : texte encre", async () => {
    expect(await textColorFor(await plain(1200, 1800, [30, 25, 60]))).toBe("white");
    expect(await textColorFor(await plain(1200, 1800, [245, 240, 225]))).toBe("ink");
  });
});

test.describe("onglet Tirage", () => {
  /** Scenario: Anciens réglages retirés */
  test("plus de choix du fond, de la couleur du texte ni de la police", async ({ page }) => {
    await page.goto(TIRAGE);
    await expect(page.getByText("Ambiance par défaut", { exact: true })).toBeVisible();
    await expect(page.getByText("Fond du tirage", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Couleur du texte", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Police du titre", { exact: true })).toHaveCount(0);
  });

  /** Scenario: Choisir l'ambiance par défaut — enregistré, l'aperçu suit. */
  test("Solaire par défaut : enregistré, l'aperçu suit", async ({ page }) => {
    await page.goto(TIRAGE);
    const preview = page.getByTestId("frame-title-preview");
    await expect(page.getByRole("radio", { name: "Classique" })).toBeChecked();
    await expect(preview.getByTestId("print-page")).toHaveAttribute("data-background", "white");
    await page.getByTestId("ambiance-default-solaire").click();
    await expect(page.getByText("Enregistré : les tirages seront en Solaire par défaut.")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Solaire" })).toBeChecked();
    await expect(preview.getByTestId("print-page")).toHaveAttribute("data-background", "image");
    await expect(page.getByTestId("ambiance-calls")).toHaveText("solaire");
    // The default one is always offered, and cannot be unticked.
    await expect(page.getByTestId("ambiance-offered-solaire").getByRole("checkbox")).toBeChecked();
    await expect(page.getByTestId("ambiance-offered-solaire").getByRole("checkbox")).toBeDisabled();
  });

  /** Scenario: Proposer des ambiances / N'en proposer aucune autre */
  test("cocher Riviera et Sauge, tout cocher, aucune", async ({ page }) => {
    await page.goto(TIRAGE);
    await page.getByTestId("ambiance-offered-sauge").click();
    await expect(page.getByText("Enregistré : les invités choisissent parmi 2 ambiances.")).toBeVisible();
    await page.getByTestId("ambiance-offered-riviera").click();
    await expect(page.getByText("Enregistré : les invités choisissent parmi 3 ambiances.")).toBeVisible();
    await expect(page.getByTestId("ambiance-offered-riviera").getByRole("checkbox")).toBeChecked();
    await page.getByRole("button", { name: "Tout cocher" }).click();
    // Personnalisée needs an image first.
    await expect(page.getByText("Enregistré : les invités choisissent parmi 9 ambiances.")).toBeVisible();
    await expect(page.getByTestId("ambiance-offered-personnalisee").getByRole("checkbox")).toBeDisabled();
    await page.getByRole("button", { name: "Aucune" }).click();
    await expect(page.getByText("Enregistré : les invités n'ont pas d'autre ambiance à choisir.")).toBeVisible();
    await expect(page.getByTestId("offered-calls")).toHaveText(
      "sauge|riviera,sauge|creme,solaire,aube,crepuscule,riviera,sauge,nuit_ete,cerise|aucune"
    );
  });

  /** Scenario: Ambiance Personnalisée — « Votre image », puis par défaut ou proposée. */
  test("« Votre image » : envoyée, mise par défaut, montrée sous la photo", async ({ page }) => {
    await page.goto(TIRAGE);
    const tile = page.getByTestId("ambiance-default-personnalisee");
    await expect(tile).toContainText("Votre image");
    const chooser = page.waitForEvent("filechooser");
    await tile.click();
    await (await chooser).setFiles({ name: "fond.png", mimeType: "image/png", buffer: await plain(600, 900, [245, 240, 225]) });
    await expect(page.getByText(/votre image est l'ambiance par défaut/)).toBeVisible();
    await expect(page.getByRole("radio", { name: "Personnalisée" })).toBeChecked();
    await expect(page.getByTestId("ambiance-image-calls")).toHaveText("image:defaut");
    const printPage = page.getByTestId("frame-title-preview").getByTestId("print-page");
    await expect(printPage).toHaveAttribute("data-background", "image");
    // Once sent, it may be offered as the others; replacing it keeps the default.
    await page.getByTestId("ambiance-default-classique").click();
    await expect(page.getByTestId("ambiance-offered-personnalisee").getByRole("checkbox")).toBeEnabled();
    await page.getByTestId("ambiance-image-replace").setInputFiles({
      name: "autre.png",
      mimeType: "image/png",
      buffer: await plain(600, 900, [30, 25, 60]),
    });
    await expect(page.getByText("Image enregistrée pour l'ambiance Personnalisée.", { exact: false })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Classique" })).toBeChecked();
  });

  test("pas une image : refusée, rien n'est envoyé", async ({ page }) => {
    await page.goto(TIRAGE);
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("ambiance-default-personnalisee").click();
    await (await chooser).setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
    await expect(page.getByText("Choisissez une image JPG ou PNG.")).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("ambiance-image-calls")).toHaveText("");
    await expect(page.getByRole("radio", { name: "Classique" })).toBeChecked();
  });

  /** Cas limite: envoi échoué — message et « Réessayer », l'ambiance par défaut ne change pas. */
  test("réseau coupé pendant l'envoi : message, « Réessayer »", async ({ page }) => {
    await page.goto(`${TIRAGE}?fond=reseau`);
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("ambiance-default-personnalisee").click();
    await (await chooser).setFiles({ name: "fond.png", mimeType: "image/png", buffer: await plain(600, 900, [30, 25, 60]) });
    await expect(page.getByText("Le réglage n'a pas été enregistré.", { exact: false })).toHaveAttribute("role", "alert");
    await expect(page.getByRole("radio", { name: "Classique" })).toBeChecked();
    await page.getByRole("button", { name: "Réessayer" }).click();
    await expect(page.getByRole("radio", { name: "Personnalisée" })).toBeChecked();
  });

  /** Cas limite: session expirée — message, le choix revient. */
  test("session expirée : message, et le choix revient", async ({ page }) => {
    await page.goto(`${TIRAGE}?ambiance=refus`);
    await page.getByTestId("ambiance-default-aube").click();
    await expect(page.getByText("Votre session a expiré. Reconnectez-vous.")).toHaveAttribute("role", "alert");
    await expect(page.getByRole("radio", { name: "Classique" })).toBeChecked();
    await page.getByTestId("ambiance-offered-aube").click();
    await expect(page.getByTestId("ambiance-offered-aube").getByRole("checkbox")).not.toBeChecked();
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
  const setDefault = (admin: string, eventId: string, ambiance: string | null) =>
    db.service<Record<string, unknown>>("admin_set_frame_ambiance", admin, eventId, ambiance);
  const setOffered = (admin: string, eventId: string, ambiances: string[] | null) =>
    db.service<Record<string, unknown>>("admin_set_offered_ambiances", admin, eventId, ambiances);
  const traces = async (eventId: string) =>
    (
      await db.admin.query("select action from public.admin_actions where event_id = $1 order by created_at", [
        eventId,
      ])
    ).rows.map((r) => r.action);

  async function send(f: Pick<Fixture, "userId" | "eventId">, ambiance?: string) {
    const photoId = randomUUID();
    const args = [photoId, f.eventId, false, false, null, null, null, null, null, null, "", ""];
    await db.as("authenticated", f.userId, (client) =>
      ambiance === undefined
        ? client.query(
            `select public.register_photo($1, $2, $3, $4, $5::int, $6::int, $7::float8, $8::float8,
               $9::float8, $10::float8, $11::text, $12::text)`,
            args
          )
        : client.query(
            `select public.register_photo($1, $2, $3, $4, $5::int, $6::int, $7::float8, $8::float8,
               $9::float8, $10::float8, $11::text, $12::text, $13::text)`,
            [...args, ambiance]
          )
    );
    return (
      await db.admin.query("select frame_ambiance, frame_background_path from public.photos where id = $1", [photoId])
    ).rows[0];
  }
  async function join(f: Fixture) {
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    return (
      await db.as("authenticated", f.userId, (client) =>
        client.query("select public.join_event($1) as r", [rows[0].access_token])
      )
    ).rows[0].r.event;
  }

  /** Scenario: Choisir l'ambiance par défaut — enregistré, tracé, imprimé en Solaire. */
  test("Solaire par défaut : enregistré, tracé, la photo sans choix est en Solaire", async () => {
    const f = await db.seed();
    expect(await setDefault(await adminUser(), f.eventId, "solaire")).toEqual({
      result: "applied",
      frame_ambiance: "solaire",
    });
    expect(await traces(f.eventId)).toEqual(["set_frame_ambiance"]);
    expect(await send(f)).toEqual({ frame_ambiance: "solaire", frame_background_path: "ambiances/solaire.jpg" });
  });

  /** Scenario: Proposer des ambiances — reçues par les invités, dans l'ordre. */
  test("Riviera et Sauge proposées : reçues par les invités et acceptées", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    await setDefault(admin, f.eventId, "solaire");
    expect(await setOffered(admin, f.eventId, ["sauge", "riviera", "sauge"])).toEqual({
      result: "applied",
      offered_ambiances: ["riviera", "sauge"],
    });
    expect(await traces(f.eventId)).toEqual(["set_frame_ambiance", "set_offered_ambiances"]);
    const event = await join(f);
    expect(event.frame_ambiance).toBe("solaire");
    expect(event.offered_ambiances).toEqual(["riviera", "sauge"]);
    expect((await send(f, "sauge")).frame_ambiance).toBe("sauge");
  });

  /** Scenario: N'en proposer aucune autre */
  test("aucune : liste vide", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    await setOffered(admin, f.eventId, ["aube"]);
    expect(await setOffered(admin, f.eventId, [])).toEqual({ result: "applied", offered_ambiances: [] });
    expect((await join(f)).offered_ambiances).toEqual([]);
  });

  /** Scenario: Ambiance retirée pendant la soirée */
  test("Cerise décochée après le choix de l'invité : le tirage prend l'ambiance par défaut", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    await setDefault(admin, f.eventId, "aube");
    await setOffered(admin, f.eventId, ["cerise"]);
    await setOffered(admin, f.eventId, []);
    expect((await send(f, "cerise")).frame_ambiance).toBe("aube");
  });

  /** Scenario: Ambiance Personnalisée — seulement avec une image envoyée. */
  test("Personnalisée : refusée sans image, acceptée ensuite ; les invités reçoivent l'image", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    expect(await setDefault(admin, f.eventId, "personnalisee")).toEqual({ result: "invalid" });
    expect(await setOffered(admin, f.eventId, ["personnalisee"])).toEqual({ result: "invalid" });
    const path = `${f.eventId}/frame-background/${randomUUID()}.jpg`;
    await db.service("admin_set_frame_style", admin, f.eventId, "image", path, "ink");
    await db.service("admin_set_frame_style", admin, f.eventId, "white", null, "raspberry");
    expect(await setOffered(admin, f.eventId, ["personnalisee"])).toMatchObject({ result: "applied" });
    expect((await join(f)).frame_background_path).toBe(path);
    expect(await setDefault(admin, f.eventId, "personnalisee")).toMatchObject({ result: "applied" });
    expect(await send(f)).toEqual({ frame_ambiance: "personnalisee", frame_background_path: path });
  });

  /** Scenario: Nouvel événement */
  test("nouvel événement : Classique, aucune autre proposée", async () => {
    const admin = await adminUser();
    const created = await db.service<{ result: string; event_id: string }>(
      "admin_create_event",
      admin,
      randomUUID(),
      "Crémaillère",
      "2027-01-09",
      randomUUID() + randomUUID(),
      randomUUID().slice(0, 6).toUpperCase(),
      `hash-${randomUUID()}`
    );
    const { rows } = await db.admin.query(
      "select frame_ambiance, offered_ambiances from public.events where id = $1",
      [created.event_id]
    );
    expect(rows[0]).toEqual({ frame_ambiance: "classique", offered_ambiances: [] });
  });

  test("valeur inconnue, événement inconnu ou purgé : refusé, sans trace", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    expect(await setDefault(admin, f.eventId, "inconnue")).toEqual({ result: "invalid" });
    expect(await setDefault(admin, f.eventId, null)).toEqual({ result: "invalid" });
    expect(await setOffered(admin, f.eventId, ["aube", "inconnue"])).toEqual({ result: "invalid" });
    expect(await setOffered(admin, f.eventId, null)).toEqual({ result: "invalid" });
    expect(await setDefault(admin, randomUUID(), "aube")).toEqual({ result: "not_found" });
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [f.eventId]);
    expect(await setDefault(admin, f.eventId, "aube")).toEqual({ result: "not_found" });
    expect(await setOffered(admin, f.eventId, ["aube"])).toEqual({ result: "not_found" });
    expect(await traces(f.eventId)).toEqual([]);
  });

  /**
   * Scenario: Droits — ni un invité ni un opérateur (qui passe par le serveur,
   * sans rôle de base de données à lui).
   */
  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : ni ambiance par défaut ni ambiances proposées`, async () => {
      const f = await db.seed();
      const user = role === "anon" ? null : f.userId;
      await expect(
        db.as(role, user, (c) => c.query("select public.admin_set_frame_ambiance($1, $2, 'aube')", [f.userId, f.eventId]))
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.as(role, user, (c) =>
          c.query("select public.admin_set_offered_ambiances($1, $2, array['aube'])", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      const direct = await db
        .as(role, user, (c) =>
          c.query("update public.events set frame_ambiance = 'aube', offered_ambiances = '{aube}' where id = $1", [
            f.eventId,
          ])
        )
        .then((r) => r.rowCount)
        .catch(() => 0);
      expect(direct).toBe(0);
    });
  }
});
