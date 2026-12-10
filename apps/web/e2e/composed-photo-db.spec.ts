import { test, expect } from "@playwright/test";
import { randomUUID } from "crypto";
import { Fixture, TestDb } from "./support/test-db";

// SCRUM-79 — Every photo keeps its band's texts and gets its whole page; the
// gallery, the deletion, the purge and the export follow the page.

let db: TestDb;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  db = await TestDb.start();
});

test.afterAll(async () => {
  await db?.stop();
});

async function register(f: Pick<Fixture, "userId" | "eventId">, line1: string, line2: string, published = false) {
  const photoId = randomUUID();
  const r = await db.as("authenticated", f.userId, async (client) =>
    (
      await client.query(
        `select public.register_photo($1, $2, $3, false, null::int, null::int,
           null::float8, null::float8, null::float8, null::float8, $4::text, $5::text) as r`,
        [photoId, f.eventId, published, line1, line2]
      )
    ).rows[0].r as { result: string }
  );
  return { photoId, result: r.result };
}

const photo = async (photoId: string) =>
  (await db.admin.query("select * from public.photos where id = $1", [photoId])).rows[0];

/** What the server does once the page is made (app/e/[token]/actions.ts). */
async function pageMade(photoId: string) {
  const p = await photo(photoId);
  const page = p.storage_path.replace(/\.jpg$/, "-print.jpg");
  const thumb = p.storage_path.replace(/\.jpg$/, "-print-thumb.jpg");
  await db.admin.query("update public.photos set print_path = $2, print_thumb_path = $3 where id = $1", [
    photoId,
    page,
    thumb,
  ]);
  for (const name of [p.storage_path, page, thumb]) {
    await db.admin.query("insert into storage.objects (bucket_id, name) values ('photos', $1)", [name]);
  }
  return { page, thumb, file: p.storage_path as string };
}

/**
 * Scenario: Photo gardée pour plus tard
 *   Then la photo est enregistrée avec son texte et sa police
 */
test("le texte et la police sont gardés sur la photo, imprimée ou non", async () => {
  const f = await db.seed();
  await db.admin.query("update public.events set frame_font = 'dancing' where id = $1", [f.eventId]);

  const { photoId, result } = await register(f, "Tonton Michel", "Mariage 2027");

  expect(result).toBe("created");
  const p = await photo(photoId);
  expect([p.frame_line1, p.frame_line2, p.frame_font]).toEqual(["Tonton Michel", "Mariage 2027", "dancing"]);
  expect(p.print_path).toBeNull();
});

test("ligne 1 vide : le titre de l'événement, comme sur le papier ; trop long : refusé", async () => {
  const f = await db.seed();
  await db.admin.query("update public.events set frame_title = 'Camille & Hugo' where id = $1", [f.eventId]);

  const empty = await register(f, "  ", "");
  expect((await photo(empty.photoId)).frame_line1).toBe("Camille & Hugo");
  expect((await photo(empty.photoId)).frame_line2).toBeNull();

  const long = await register(f, "x".repeat(31), "");
  expect(long.result).toBe("invalid_frame_text");
  expect(await photo(long.photoId)).toBeUndefined();
});

test("téléphone d'avant (ancien register_photo) : le texte de l'événement", async () => {
  const f = await db.seed();
  const photoId = randomUUID();
  await db.as("authenticated", f.userId, (client) =>
    client.query("select public.register_photo($1, $2, false, false)", [photoId, f.eventId])
  );
  expect((await photo(photoId)).frame_line1).toBe("Salon test");
});

/**
 * Règle : un tirage demandé plus tard reprend le texte enregistré sur la photo.
 */
test("un tirage demandé plus tard reprend le texte et la police de la photo", async () => {
  const f = await db.seed();
  await db.admin.query("update public.events set frame_font = 'abril' where id = $1", [f.eventId]);
  const { photoId } = await register(f, "Tonton Michel", "14 juin");
  // The organiser changes the font afterwards: the photo keeps its own.
  await db.admin.query("update public.events set frame_font = 'courier' where id = $1", [f.eventId]);

  await db.as("authenticated", f.userId, (client) =>
    client.query("select public.create_print_job($1, $2)", [photoId, randomUUID()])
  );
  const job = (await db.admin.query("select * from public.print_jobs where photo_id = $1", [photoId])).rows[0];
  expect([job.frame_line1, job.frame_line2, job.frame_font]).toEqual(["Tonton Michel", "14 juin", "abril"]);
});

test("un tirage avec ses propres textes les garde", async () => {
  const f = await db.seed();
  const { photoId } = await register(f, "Tonton Michel", "");
  await db.as("authenticated", f.userId, (client) =>
    client.query("select public.create_print_job($1, $2, $3, $4)", [photoId, randomUUID(), "Autre", "Texte"])
  );
  const job = (await db.admin.query("select * from public.print_jobs where photo_id = $1", [photoId])).rows[0];
  expect([job.frame_line1, job.frame_line2]).toEqual(["Autre", "Texte"]);
});

/**
 * Scenario: Galerie / Isolation
 *   Then la galerie donne l'image complète ; un invité d'un autre événement ne la voit pas
 */
test("galerie : la page d'une photo partagée se lit par les invités de l'événement, pas par les autres", async () => {
  const f = await db.seed();
  await db.admin.query("update public.events set gallery_enabled = true, gallery_visible = true where id = $1", [
    f.eventId,
  ]);
  const { photoId } = await register(f, "Tonton Michel", "", true);
  const files = await pageMade(photoId);

  const neighbour = await db.seedGuest(f.eventId);
  const view = await db.as("authenticated", neighbour.userId, async (client) =>
    (await client.query("select print_path, print_thumb_path from public.gallery_photos where id = $1", [photoId]))
      .rows[0]
  );
  expect(view).toEqual({ print_path: files.page, print_thumb_path: files.thumb });
  const seen = await db.as("authenticated", neighbour.userId, async (client) =>
    (await client.query("select name from storage.objects")).rows.map((r) => r.name as string)
  );
  expect(seen).toEqual(expect.arrayContaining([files.page, files.thumb]));

  const other = await db.seed();
  await db.admin.query("update public.events set gallery_enabled = true, gallery_visible = true where id = $1", [
    other.eventId,
  ]);
  const stranger = await db.as("authenticated", other.userId, async (client) =>
    (await client.query("select name from storage.objects")).rows.map((r) => r.name as string)
  );
  expect(stranger).not.toContain(files.page);
  expect(stranger).not.toContain(files.thumb);
});

test("photo non partagée : sa page reste à son auteur", async () => {
  const f = await db.seed();
  await db.admin.query("update public.events set gallery_enabled = true, gallery_visible = true where id = $1", [
    f.eventId,
  ]);
  const { photoId } = await register(f, "Tonton Michel", "", false);
  const files = await pageMade(photoId);

  const author = await db.as("authenticated", f.userId, async (client) =>
    (await client.query("select name from storage.objects")).rows.map((r) => r.name as string)
  );
  expect(author).toEqual(expect.arrayContaining([files.page, files.thumb]));
  const neighbour = await db.seedGuest(f.eventId);
  const seen = await db.as("authenticated", neighbour.userId, async (client) =>
    (await client.query("select name from storage.objects")).rows.map((r) => r.name as string)
  );
  expect(seen).not.toContain(files.page);
});

/**
 * Scenario: Suppression
 *   Then son image complète et sa miniature sont effacées aussi
 */
test("suppression par l'équipe : la page part avec la photo, et ses textes", async () => {
  const f = await db.seed();
  const { photoId } = await register(f, "Tonton Michel", "Bisous");
  const files = await pageMade(photoId);

  const outcome = await db.service<{ result: string; paths: string[] }>("operator_delete_photo", f.eventId, photoId);

  expect(outcome.result).toBe("applied");
  expect(outcome.paths).toEqual(expect.arrayContaining([files.file, files.page, files.thumb]));
  const p = await photo(photoId);
  expect([p.frame_line1, p.frame_line2]).toEqual([null, null]);
});

test("purge : les pages sont dans la liste des fichiers à effacer", async () => {
  const f = await db.seed();
  const { photoId } = await register(f, "Tonton Michel", "");
  const files = await pageMade(photoId);
  await db.admin.query("update public.events set status = 'closed' where id = $1", [f.eventId]);
  const admin = randomUUID();
  await db.admin.query("insert into auth.users (id) values ($1)", [admin]);

  const started = await db.service<{ result: string; paths: string[] }>(
    "admin_purge_event_start",
    admin,
    f.eventId,
    "Salon test"
  );

  expect(started.result).toBe("started");
  expect(started.paths).toEqual(expect.arrayContaining([files.file, files.page, files.thumb]));
});

/**
 * Scenario: Export
 *   Then le ZIP contient les images complètes, et aucune photo brute
 */
test("export : la page de chaque photo, la photo seule quand elle n'en a pas", async () => {
  const f = await db.seed();
  const withPage = await register(f, "Tonton Michel", "");
  const files = await pageMade(withPage.photoId);
  const older = await db.seedPhoto(f.eventId, (await photo(withPage.photoId)).guest_id);
  const admin = randomUUID();
  await db.admin.query("insert into auth.users (id) values ($1)", [admin]);

  const exported = await db.service<{ result: string; photos: { path: string }[] }>(
    "admin_export_photos",
    admin,
    f.eventId
  );

  const paths = exported.photos.map((p) => p.path);
  expect(paths).toContain(files.page);
  expect(paths).not.toContain(files.file);
  expect(paths).toContain((await photo(older)).storage_path);
});
