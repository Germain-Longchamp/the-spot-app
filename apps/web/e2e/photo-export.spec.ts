import { readFile } from "fs/promises";
import { randomUUID } from "crypto";
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unzipSync, strFromU8 } from "fflate";
import { exportFileName, exportFolder, prepareExport, EXPORT_LINK_LIFETIME_S } from "../lib/admin/export";
import { buildExportZip, EXPORT_TRIES } from "../lib/admin/export-zip";
import { TestDb } from "./support/test-db";

// SCRUM-33 — An admin exports every photo of an event as one zip, with one
// folder for the event, to hand them to the organiser.

const DEV = "/dev/admin";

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
  type Export = {
    result: string;
    event_name?: string;
    event_date?: string | null;
    photos?: { path: string; created_at: string }[];
  };
  const exportPhotos = (admin: string, eventId: string) =>
    db.service<Export>("admin_export_photos", admin, eventId);
  const traces = async (eventId: string) =>
    (
      await db.admin.query(
        "select action, admin_user_id from public.admin_actions where event_id = $1",
        [eventId]
      )
    ).rows;
  async function photoAt(eventId: string, guestId: string, path: string, at: string, published = false) {
    const id = randomUUID();
    await db.admin.query(
      `insert into public.photos (id, event_id, guest_id, storage_path, created_at, is_published)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, eventId, guestId, path, at, published]
    );
    return id;
  }

  /**
   * Scenario: Export nominal
   *   Given l'événement contient des photos
   *   When un administrateur demande l'export
   *   Then il obtient un zip contenant un dossier avec toutes les photos
   * Hypothèse : toutes les photos envoyées, publiées en galerie ou non.
   * Règle : l'export est tracé.
   */
  test("toutes les photos, partagées ou non, dans l'ordre d'arrivée ; export tracé", async () => {
    const f = await db.seed();
    await db.admin.query("update public.photos set created_at = '2027-01-15T09:00:00Z' where id = $1", [f.photoId]);
    await db.admin.query("update public.events set name = 'Salon démo', event_date = '2027-01-15' where id = $1", [f.eventId]);
    const other = await db.seedGuest(f.eventId);
    await db.admin.query("update public.photos set created_at = '2027-01-15T11:00:00Z' where id = $1", [other.photoId]);
    await photoAt(f.eventId, other.guestId, "e/g/shared.jpg", "2027-01-15T10:00:00Z", true);
    const admin = await adminUser();

    const result = await exportPhotos(admin, f.eventId);
    expect(result).toMatchObject({ result: "applied", event_name: "Salon démo", event_date: "2027-01-15" });
    expect(result.photos!.map((p) => p.path)).toEqual(["test/photo.jpg", "e/g/shared.jpg", "test/photo.jpg"]);
    expect(result.photos!.map((p) => new Date(p.created_at).toISOString())).toEqual([
      "2027-01-15T09:00:00.000Z",
      "2027-01-15T10:00:00.000Z",
      "2027-01-15T11:00:00.000Z",
    ]);
    expect(await traces(f.eventId)).toEqual([{ action: "export_photos", admin_user_id: admin }]);
  });

  /**
   * Scenario: Photo supprimée
   *   Given une photo a été supprimée
   *   When j'exporte l'événement
   *   Then elle n'est pas dans le zip
   */
  test("une photo supprimée n'est pas exportée", async () => {
    const f = await db.seed();
    await photoAt(f.eventId, f.guestId, "e/g/kept.jpg", "2027-01-15T10:00:00Z");
    await db.admin.query("update public.photos set deleted_at = now() where id = $1", [f.photoId]);

    const result = await exportPhotos(await adminUser(), f.eventId);
    expect(result.photos!.map((p) => p.path)).toEqual(["e/g/kept.jpg"]);
  });

  test("seules les photos de cet événement", async () => {
    const f = await db.seed();
    const elsewhere = await db.seed();
    await db.admin.query("update public.photos set storage_path = 'ailleurs.jpg' where id = $1", [elsewhere.photoId]);

    const result = await exportPhotos(await adminUser(), f.eventId);
    expect(result.photos!.map((p) => p.path)).toEqual(["test/photo.jpg"]);
  });

  /**
   * Scenario: Événement vide
   *   Given l'événement ne contient aucune photo
   *   When je demande l'export
   *   Then je reçois un message clair plutôt qu'un fichier vide
   * (la base renvoie une liste vide, sans trace ; le message est testé à l'écran)
   */
  test("événement sans photo : liste vide, rien n'est tracé", async () => {
    const f = await db.seed();
    await db.admin.query("update public.photos set deleted_at = now() where id = $1", [f.photoId]);

    expect((await exportPhotos(await adminUser(), f.eventId)).photos).toEqual([]);
    expect(await traces(f.eventId)).toEqual([]);
  });

  test("événement inconnu", async () => {
    expect(await exportPhotos(await adminUser(), randomUUID())).toEqual({ result: "not_found" });
  });

  /**
   * Scenario: Droits insuffisants
   *   Given je ne suis pas administrateur
   *   When je tente d'accéder à l'export
   *   Then l'accès est refusé
   */
  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : export refusé`, async () => {
      const f = await db.seed();
      await expect(
        db.as(role, role === "anon" ? null : f.userId, (client) =>
          client.query("select public.admin_export_photos($1, $2)", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      expect(await traces(f.eventId)).toEqual([]);
    });
  }
});

test.describe("côté serveur de l'admin", () => {
  const EVENT = "11111111-1111-4111-8111-111111111111";

  function fakeClient(answer: Record<string, unknown>, missing: string[] = []) {
    const calls: unknown[] = [];
    const client = {
      rpc: async (fn: string, args: unknown) => {
        calls.push({ fn, args });
        return { data: answer, error: null };
      },
      storage: {
        from: (bucket: string) => ({
          createSignedUrls: async (paths: string[], lifetime: number) => {
            calls.push({ bucket, paths, lifetime });
            return {
              data: paths.map((path) => ({
                path,
                signedUrl: missing.includes(path) ? null : `https://stockage.test/${path}?jeton`,
                error: missing.includes(path) ? "Object not found" : null,
              })),
              error: null,
            };
          },
        }),
      },
    } as unknown as SupabaseClient;
    return { client, calls };
  }

  /**
   * Hypothèse : nom de fichier = ordre d'arrivée puis heure d'envoi (heure de Paris).
   */
  test("un dossier pour l'événement, des noms lisibles dans l'ordre d'arrivée", async () => {
    const { client, calls } = fakeClient({
      result: "applied",
      event_name: "Salon démo",
      event_date: "2027-01-15",
      photos: [
        { path: "e/g/a.jpg", created_at: "2027-01-15T09:02:11Z" },
        { path: "e/g/b.jpg", created_at: "2027-01-15T13:30:00Z" },
      ],
    });

    expect(await prepareExport(client, "admin", EVENT)).toEqual({
      kind: "ready",
      zipName: "salon-demo-2027-01-15.zip",
      files: [
        { name: "salon-demo-2027-01-15/001-10h02m11.jpg", url: "https://stockage.test/e/g/a.jpg?jeton" },
        { name: "salon-demo-2027-01-15/002-14h30m00.jpg", url: "https://stockage.test/e/g/b.jpg?jeton" },
      ],
    });
    expect(calls).toEqual([
      { fn: "admin_export_photos", args: { p_admin_user_id: "admin", p_event_id: EVENT } },
      { bucket: "photos", paths: ["e/g/a.jpg", "e/g/b.jpg"], lifetime: EXPORT_LINK_LIFETIME_S },
    ]);
  });

  test("liens de téléchargement de courte durée (15 minutes au plus)", () => {
    expect(EXPORT_LINK_LIFETIME_S).toBeLessThanOrEqual(15 * 60);
  });

  test("noms : numéros complétés pour rester dans l'ordre, dossier sans accents ni espaces", () => {
    expect(exportFileName(6, 40, "2027-07-04T22:05:09Z")).toBe("007-00h05m09.jpg");
    expect(exportFileName(999, 1200, "2027-01-15T09:00:00Z")).toBe("1000-10h00m00.jpg");
    expect(exportFolder("Mariage Camille & Hugo !", null)).toBe("mariage-camille-hugo");
    expect(exportFolder("🎉", "2027-06-12")).toBe("evenement-2027-06-12");
  });

  test("événement vide : pas de lien demandé", async () => {
    const { client, calls } = fakeClient({ result: "applied", event_name: "X", event_date: null, photos: [] });
    expect(await prepareExport(client, "admin", EVENT)).toEqual({ kind: "empty" });
    expect(calls).toHaveLength(1);
  });

  test("fichier absent du stockage : laissé de côté, le reste part", async () => {
    const { client } = fakeClient(
      {
        result: "applied",
        event_name: "X",
        event_date: null,
        photos: [
          { path: "a.jpg", created_at: "2027-01-15T09:00:00Z" },
          { path: "b.jpg", created_at: "2027-01-15T09:01:00Z" },
        ],
      },
      ["a.jpg"]
    );
    const result = await prepareExport(client, "admin", EVENT);
    expect(result.kind === "ready" && result.files.map((f) => f.name)).toEqual(["x/002-10h01m00.jpg"]);
  });

  test("identifiant d'événement invalide ou événement inconnu : erreur, rien n'est demandé de plus", async () => {
    const bad = fakeClient({ result: "applied", photos: [] });
    expect(await prepareExport(bad.client, "admin", "pas-un-uuid")).toEqual({ kind: "error" });
    expect(bad.calls).toHaveLength(0);
    const unknown = fakeClient({ result: "not_found" });
    expect(await prepareExport(unknown.client, "admin", EVENT)).toEqual({ kind: "error" });
    expect(unknown.calls).toHaveLength(1);
  });
});

test.describe("assemblage du zip", () => {
  const files = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ name: `salon/${String(i + 1).padStart(3, "0")}.jpg`, url: `u${i}` }));
  const respond = (body: string, status = 200) => new Response(status === 200 ? body : null, { status });

  async function unzip(blob: Blob) {
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    return Object.fromEntries(Object.entries(entries).map(([name, bytes]) => [name, strFromU8(bytes)]));
  }

  /**
   * Cas limite : plusieurs centaines de photos, dans l'ordre, avec la progression.
   */
  test("300 photos : toutes dans le zip, dans l'ordre, progression jusqu'au bout", async () => {
    const progress: number[] = [];
    // Answers arrive out of order: the zip keeps the order of arrival anyway.
    const fetcher = async (url: string) => {
      await new Promise((r) => setTimeout(r, Number(url.slice(1)) % 3));
      return respond(`contenu ${url}`);
    };
    const outcome = await buildExportZip(files(300), (p) => progress.push(p.done), fetcher);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome).toMatchObject({ added: 300, missing: 0 });
    const content = await unzip(outcome.zip);
    expect(Object.keys(content)).toEqual(files(300).map((f) => f.name));
    expect(content["salon/042.jpg"]).toBe("contenu u41");
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(300);
  });

  test("un fichier introuvable est laissé de côté et compté", async () => {
    const outcome = await buildExportZip(files(3), undefined, async (url) =>
      url === "u1" ? respond("", 404) : respond(url)
    );
    expect(outcome).toMatchObject({ kind: "done", added: 2, missing: 1 });
    if (outcome.kind === "done") expect(Object.keys(await unzip(outcome.zip))).toEqual(["salon/001.jpg", "salon/003.jpg"]);
  });

  test("réseau qui hoquette : nouvel essai ; réseau coupé : l'export s'arrête", async () => {
    let failures = 1;
    const flaky = await buildExportZip(files(2), undefined, async (url) => {
      if (url === "u0" && failures-- > 0) throw new TypeError("Failed to fetch");
      return respond(url);
    });
    expect(flaky).toMatchObject({ kind: "done", added: 2 });

    let tries = 0;
    const down = await buildExportZip(files(2), undefined, async (url) => {
      if (url === "u1") {
        tries++;
        return respond("", 503);
      }
      return respond(url);
    });
    expect(down).toEqual({ kind: "failed" });
    expect(tries).toBe(EXPORT_TRIES);
  });
});

test.describe("écran de l'admin", () => {
  async function openEvent(page: import("@playwright/test").Page, query = "") {
    await page.goto(DEV + query);
    await page.getByTestId("admin-event").getByRole("button", { expanded: false }).click();
    return page.getByRole("region", { name: "Export des photos" });
  }

  test("le zip téléchargé contient un dossier avec toutes les photos", async ({ page }) => {
    const panel = await openEvent(page);
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Exporter les photos" }).click();
    const file = await download;

    expect(file.suggestedFilename()).toBe("salon-demo-2027-01-15.zip");
    const entries = unzipSync(new Uint8Array(await readFile((await file.path())!)));
    expect(Object.keys(entries)).toEqual([
      "salon-demo-2027-01-15/001-10h02m11.jpg",
      "salon-demo-2027-01-15/002-10h05m40.jpg",
      "salon-demo-2027-01-15/003-11h30m00.jpg",
    ]);
    expect(strFromU8(entries["salon-demo-2027-01-15/003-11h30m00.jpg"])).toBe("photo 3");
    await expect(panel.getByRole("status")).toHaveText("Export terminé : 3 photos dans le fichier zip.");
  });

  test("photo introuvable : export quand même, et c'est dit", async ({ page }) => {
    const panel = await openEvent(page, "?export=missing");
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Exporter les photos" }).click();
    await download;
    await expect(panel.getByRole("status")).toHaveText(
      "Export terminé : 2 photos dans le fichier zip. 1 photo introuvable, non incluse."
    );
  });

  test("événement vide : un message clair, aucun fichier", async ({ page }) => {
    const panel = await openEvent(page, "?export=empty");
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await panel.getByRole("button", { name: "Exporter les photos" }).click();
    await expect(panel.getByRole("alert")).toHaveText("Aucune photo à exporter pour cet événement.");
    expect(downloaded).toBe(false);
  });

  test("session expirée : refus expliqué", async ({ page }) => {
    const panel = await openEvent(page, "?export=denied");
    await panel.getByRole("button", { name: "Exporter les photos" }).click();
    await expect(panel.getByRole("alert")).toHaveText("Votre session a expiré. Reconnectez-vous.");
  });
});
