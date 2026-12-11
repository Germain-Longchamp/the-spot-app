import { randomUUID } from "crypto";
import { test, expect, Page } from "@playwright/test";
import * as web from "../lib/print/layout";
import * as agent from "../../print-agent/src/layout";
import { composePage } from "../../print-agent/src/compose";
import { SupabaseJobStore, SupabaseLike } from "../../print-agent/src/supabase-store";
import { lowContrast } from "../components/admin/frame-style-picker";
import { normalizeBackground } from "../lib/admin/frame-style";
import { makePhotoPage, type PageStore, type PhotoPageRow } from "../lib/print/photo-page";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { inspect, near, plain, Rgb, sharp, stripes } from "./support/images";
import { takePhoto } from "./support/camera";
import { TestDb } from "./support/test-db";

// SCRUM-85 — The admin chooses the paper of the prints (white, cream or an
// image) and the colour of the band's texts. A photo keeps the paper and the
// colour of the moment it was sent.

const CREAM: Rgb = [0xf6, 0xee, 0xe3];
const RASPBERRY: Rgb = [0xad, 0x35, 0x4e];
const NAVY: Rgb = [0x1f, 0x4e, 0x5f];
const WHITE: Rgb = [255, 255, 255];
const BLUE: Rgb = [40, 90, 160];
const GREEN: Rgb = [40, 160, 70];
const RED: Rgb = [200, 40, 40];
const { page: sheet, photo } = web.pageLayoutPx();
/** The band below the photo, down to the page's foot. */
const band = { top: photo.top + photo.height, height: sheet.height - photo.top - photo.height };

/** Pixels close to a colour in a zone, one in four. */
async function count(image: Buffer, color: Rgb, x0: number, x1: number, y0: number, y1: number) {
  const page = await inspect(image);
  let n = 0;
  for (let y = Math.round(y0); y < y1; y += 2) {
    for (let x = Math.round(x0); x < x1; x += 2) if (near(page.at(x, y), color, 30)) n++;
  }
  return n;
}

const frame = (over: Partial<web.FrameText> = {}): web.FrameText => ({
  line1: "Crémaillère",
  line2: "Lyon",
  font: "inter",
  ...over,
});

test.describe("règles", () => {
  test("le site et l'agent ont les mêmes fonds et couleurs", () => {
    expect(agent.FRAME_BACKGROUNDS).toEqual(web.FRAME_BACKGROUNDS);
    expect(agent.FRAME_TEXT_COLORS).toEqual(web.FRAME_TEXT_COLORS);
    expect(web.FRAME_BACKGROUND_IDS).toEqual(["white", "cream", "image"]);
    expect(web.FRAME_TEXT_COLOR_IDS).toEqual(["raspberry", "ink", "navy", "white"]);
  });

  test("valeur absente ou inconnue : blanc, framboise et gris, comme avant", () => {
    for (const value of [undefined, null, "", "pink"]) {
      expect(web.frameBackgroundOf(value)).toBe("white");
      expect(web.frameTextColorOf(value)).toBe("raspberry");
    }
    expect(web.titleStyle("inter").color).toBe(web.BAND.line1.color);
    expect(web.subtitleStyle().color).toBe(web.BAND.line2.color);
  });

  /**
   * Scenario: Couleur peu lisible
   *   Given le fond « Crème » et le texte « Blanc »
   *   Then l'admin voit « Peu lisible sur ce fond » (contraste sous 4,5:1)
   */
  test("contraste : blanc sur crème ou sur blanc est peu lisible, les autres non", () => {
    expect(lowContrast({ background: "cream", textColor: "white" })).toBe(true);
    expect(lowContrast({ background: "white", textColor: "white" })).toBe(true);
    for (const textColor of ["raspberry", "ink", "navy"] as const) {
      expect(lowContrast({ background: "cream", textColor })).toBe(false);
      expect(lowContrast({ background: "white", textColor })).toBe(false);
    }
    // On an image, the admin checks the preview: no verdict.
    expect(lowContrast({ background: "image", textColor: "white" })).toBe(false);
  });
});

test.describe("page composée", () => {
  /**
   * Scenario: Fond crème et texte framboise
   *   Given l'admin choisit le fond « Crème » et le texte « Framboise »
   *   When un invité envoie une photo
   *   Then la page imprimée a un fond crème et un texte framboise
   */
  test("fond crème, texte framboise", async () => {
    const image = await composePage(await plain(800, 1000, BLUE), {
      crop: null,
      frame: frame({ background: "cream", textColor: "raspberry" }),
    });
    // The borders are cream, the photo on top, the title raspberry.
    expect(near((await inspect(image)).at(10, 10), CREAM, 6)).toBe(true);
    expect(near((await inspect(image)).at(sheet.width / 2, sheet.height - 10), CREAM, 6)).toBe(true);
    expect(near((await inspect(image)).at(photo.left + photo.width / 2, photo.top + photo.height / 2), BLUE)).toBe(true);
    expect(await count(image, RASPBERRY, photo.left, photo.left + photo.width, band.top, band.top + band.height)).toBeGreaterThan(100);
  });

  test("texte bleu nuit sur les deux lignes", async () => {
    const image = await composePage(await plain(800, 1000, BLUE), {
      crop: null,
      frame: frame({ textColor: "navy" }),
    });
    expect(await count(image, NAVY, photo.left, photo.left + photo.width, band.top, band.top + band.height)).toBeGreaterThan(150);
    expect(await count(image, RASPBERRY, photo.left, photo.left + photo.width, band.top, band.top + band.height)).toBe(0);
  });

  /**
   * Scenario: Fond image
   *   Given l'admin envoie une image de 1200 × 1800 px
   *   When un invité envoie une photo
   *   Then l'image remplit la page sous la photo, bords et pied compris
   */
  test("l'image remplit la page sous la photo, bords et pied compris", async () => {
    const image = await composePage(await plain(800, 1000, BLUE), {
      crop: null,
      frame: frame({ background: "image", textColor: "white" }),
      backgroundImage: await plain(1200, 1800, GREEN),
    });
    const page = await inspect(image);
    expect(near(page.at(10, 10), GREEN)).toBe(true);
    expect(near(page.at(sheet.width - 10, sheet.height / 2), GREEN)).toBe(true);
    expect(near(page.at(20, sheet.height - 20), GREEN)).toBe(true);
    expect(near(page.at(photo.left + photo.width / 2, photo.top + photo.height / 2), BLUE)).toBe(true);
    expect(await count(image, WHITE, photo.left, photo.left + photo.width, band.top, band.top + band.height)).toBeGreaterThan(100);
  });

  /**
   * Scenario: Image d'un autre format
   *   Given une image carrée
   *   Then elle est recadrée au centre pour remplir le 10 × 15, sans déformation
   */
  test("une image carrée est recadrée au centre, jamais déformée", async () => {
    // Red sevenths on the sides: the middle two thirds of a square (what a 2:3
    // page keeps) are green; stretched, the page's sides would be red.
    const square = await stripes(900, 900, [RED, GREEN, GREEN, GREEN, GREEN, GREEN, RED]);
    const normalized = await normalizeBackground(square);
    const meta = await sharp(normalized!).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 1800]);
    const image = await composePage(await plain(800, 1000, BLUE), {
      crop: null,
      frame: frame({ background: "image" }),
      backgroundImage: square,
    });
    const page = await inspect(image);
    expect(near(page.at(5, sheet.height / 2), GREEN)).toBe(true);
    expect(near(page.at(sheet.width - 5, sheet.height / 2), GREEN)).toBe(true);
  });

  test("pas une image : refusée", async () => {
    expect(await normalizeBackground(Buffer.from("pas une image"))).toBeNull();
  });

  /** Cas limite: image introuvable au moment de fabriquer une page. */
  test("image illisible ou absente : fond blanc, la page est quand même faite", async () => {
    for (const backgroundImage of [Buffer.from("cassée"), null]) {
      const image = await composePage(await plain(800, 1000, BLUE), {
        crop: null,
        frame: frame({ background: "image" }),
        backgroundImage,
      });
      expect(near((await inspect(image)).at(10, 10), WHITE, 4)).toBe(true);
    }
  });

  /**
   * Scenario: Événement existant
   *   Given un événement sans réglage de fond
   *   Then ses tirages restent comme aujourd'hui (fond blanc, titre framboise)
   */
  test("sans réglage : la page d'avant, au pixel près", async () => {
    const original = await plain(800, 1000, BLUE);
    const before = await composePage(original, { crop: null, frame: { line1: "Salon", line2: "Lyon", font: "inter" } });
    const after = await composePage(original, {
      crop: null,
      frame: { line1: "Salon", line2: "Lyon", font: "inter", background: "white", textColor: "raspberry" },
    });
    expect(Buffer.compare(before, after)).toBe(0);
  });

  test("le serveur fabrique la page avec l'image de la photo", async () => {
    const row: PhotoPageRow = {
      id: "p1",
      storage_path: "e/g/p1.jpg",
      frame_line1: "Crémaillère",
      frame_line2: null,
      frame_font: "inter",
      frame_background: "image",
      frame_background_path: "e/frame-background/b.jpg",
      frame_text_color: "white",
      crop_x: null,
      crop_y: null,
      crop_w: null,
      crop_h: null,
      print_path: null,
      deleted_at: null,
    };
    const files = new Map<string, Buffer>([
      ["e/g/p1.jpg", await plain(800, 1000, BLUE)],
      ["e/frame-background/b.jpg", await plain(1200, 1800, GREEN)],
    ]);
    const uploads = new Map<string, Buffer>();
    const store: PageStore = {
      load: async () => row,
      download: async (path) => files.get(path) ?? null,
      upload: async (path, file) => (uploads.set(path, file), true),
      record: async () => true,
    };
    expect(await makePhotoPage(store, "p1")).toBe("made");
    const page = Array.from(uploads.entries()).find(([path]) => !path.includes("thumb"))![1];
    expect(near((await inspect(page)).at(10, 10), GREEN)).toBe(true);

    // The image gone meanwhile: white paper, the page is still made.
    files.delete("e/frame-background/b.jpg");
    uploads.clear();
    expect(await makePhotoPage(store, "p1")).toBe("made");
    const white = Array.from(uploads.entries()).find(([path]) => !path.includes("thumb"))![1];
    expect(near((await inspect(white)).at(10, 10), WHITE, 4)).toBe(true);
  });

  test("l'agent lit le fond, la couleur et l'image du job", async () => {
    const answer = (frame: unknown) =>
      ({
        rpc: async () => ({
          data: { result: "claimed", job_id: "j1", attempt: 1, storage_path: "e/p.jpg", frame },
          error: null,
        }),
      }) as unknown as SupabaseLike;
    const config = { eventId: "e", agentId: "a", bucket: "photos", downloadTimeoutMs: 1000 };
    const claim = async (frame: unknown) => new SupabaseJobStore(answer(frame), config).claim();

    const job = await claim({
      line1: "Salon",
      background: "image",
      background_path: "e/frame-background/b.jpg",
      text_color: "navy",
    });
    expect(job?.frame).toMatchObject({ background: "image", textColor: "navy" });
    expect(job?.backgroundPath).toBe("e/frame-background/b.jpg");
    // A plain paper: no image to fetch, even if a path came along.
    expect((await claim({ line1: "Salon", background: "cream", background_path: "x" }))?.backgroundPath).toBeNull();
    // Unknown values: white, raspberry.
    expect((await claim({ line1: "Salon", background: "pink", text_color: "gold" }))?.frame).toMatchObject({
      background: "white",
      textColor: "raspberry",
    });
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
  const setStyle = (admin: string, eventId: string, background: string, path: string | null, color: string) =>
    db.service<Record<string, unknown>>("admin_set_frame_style", admin, eventId, background, path, color);
  const styleOf = async (eventId: string) =>
    (
      await db.admin.query(
        "select frame_background, frame_background_path, frame_text_color from public.events where id = $1",
        [eventId]
      )
    ).rows[0];
  async function request(userId: string, photoId: string) {
    const { job_id } = await db.createPrintJob(userId, photoId, randomUUID());
    await db.admin.query("update public.print_jobs set authorized_at = now() where id = $1", [job_id]);
    return job_id!;
  }
  const imagePath = (eventId: string) => `${eventId}/frame-background/${randomUUID()}.jpg`;

  test("par défaut : fond blanc, texte framboise", async () => {
    const f = await db.seed({ limit: 5 });
    expect(await styleOf(f.eventId)).toEqual({
      frame_background: "white",
      frame_background_path: null,
      frame_text_color: "raspberry",
    });
    await request(f.userId, f.photoId);
    const claimed = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect(claimed.frame).toMatchObject({ background: "white", background_path: null, text_color: "raspberry" });
  });

  test("choix enregistré, tracé, gardé par la photo et envoyé à l'agent", async () => {
    const f = await db.seed({ limit: 5 });
    const admin = await adminUser();
    const path = imagePath(f.eventId);
    expect(await setStyle(admin, f.eventId, "image", path, "white")).toEqual({
      result: "applied",
      frame_background: "image",
      frame_background_path: path,
      frame_text_color: "white",
    });
    const trace = await db.admin.query("select action, admin_user_id from public.admin_actions where event_id = $1", [
      f.eventId,
    ]);
    expect(trace.rows).toEqual([{ action: "set_frame_style", admin_user_id: admin }]);

    const photo = await db.seedPhoto(f.eventId, f.guestId);
    // Changed after the photo was sent: the photo keeps the image.
    await setStyle(admin, f.eventId, "cream", null, "navy");
    await request(f.userId, photo);
    const claimed = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect(claimed.frame).toMatchObject({ background: "image", background_path: path, text_color: "white" });

    // Back to "Image": the last image, no new upload needed.
    expect(await setStyle(admin, f.eventId, "image", null, "ink")).toMatchObject({ frame_background_path: path });
  });

  test("valeurs refusées : liste fermée, image d'un autre dossier, image sans fichier", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    for (const [bg, path, color] of [
      ["pink", null, "ink"],
      ["white", null, "gold"],
      ["image", null, "ink"],
      ["image", `${randomUUID()}/frame-background/${randomUUID()}.jpg`, "ink"],
      ["image", `${f.eventId}/${f.guestId}/${randomUUID()}.jpg`, "ink"],
      ["image", `${f.eventId}/frame-background/../x.jpg`, "ink"],
    ] as const) {
      expect(await setStyle(admin, f.eventId, bg, path, color)).toEqual({ result: "invalid" });
    }
    expect(await setStyle(admin, randomUUID(), "white", null, "ink")).toEqual({ result: "not_found" });
    const trace = await db.admin.query("select count(*)::int as n from public.admin_actions where event_id = $1", [
      f.eventId,
    ]);
    expect(trace.rows[0].n).toBe(0);
  });

  /**
   * Scenario: Droits
   *   Given un invité ou un opérateur
   *   Then il ne peut ni envoyer ni remplacer l'image de fond
   *   And l'image d'un événement n'est pas lisible depuis un autre événement
   * (The operator acts through the server with their link: nothing of theirs
   * touches the style or the storage.)
   */
  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : ni réglage ni image de fond`, async () => {
      const f = await db.seed();
      const user = role === "anon" ? null : f.userId;
      await expect(
        db.as(role, user, (client) =>
          client.query("select public.admin_set_frame_style($1, $2, 'cream', null, 'ink')", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      const direct = await db
        .as(role, user, (client) =>
          client.query("update public.events set frame_text_color = 'white' where id = $1", [f.eventId])
        )
        .then((r) => r.rowCount, () => 0);
      expect(direct).toBe(0);
      await expect(
        db.as(role, user, (client) =>
          client.query("insert into storage.objects (bucket_id, name) values ('photos', $1)", [imagePath(f.eventId)])
        )
      ).rejects.toThrow(/row-level security/);
      expect((await styleOf(f.eventId)).frame_text_color).toBe("raspberry");
    });
  }

  test("l'image se lit depuis son événement, jamais depuis un autre", async () => {
    const mine = await db.seed();
    const other = await db.seed();
    const path = imagePath(mine.eventId);
    await db.admin.query("insert into storage.objects (bucket_id, name) values ('photos', $1)", [path]);
    const visible = (userId: string) =>
      db.as("authenticated", userId, async (client) =>
        (await client.query("select name from storage.objects where name = $1", [path])).rows.length
      );
    expect(await visible(mine.userId)).toBe(1);
    expect(await visible(other.userId)).toBe(0);
  });

  test("les invités reçoivent le fond et la couleur de l'événement", async () => {
    const f = await db.seed();
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    const join = async () =>
      (
        await db.as("authenticated", f.userId, (client) =>
          client.query("select public.join_event($1) as r", [rows[0].access_token])
        )
      ).rows[0].r.event;
    expect(await join()).toMatchObject({ frame_background: "white", frame_background_path: null, frame_text_color: "raspberry" });
    const path = imagePath(f.eventId);
    await setStyle(await adminUser(), f.eventId, "image", path, "navy");
    expect(await join()).toMatchObject({ frame_background: "image", frame_background_path: path, frame_text_color: "navy" });
  });

  test("un événement purgé n'a plus de réglage à changer", async () => {
    const f = await db.seed();
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [f.eventId]);
    expect(await setStyle(await adminUser(), f.eventId, "cream", null, "ink")).toEqual({ result: "not_found" });
  });
});

test.describe("admin", () => {
  async function openEvent(page: Page, query = "") {
    await page.goto(`/dev/admin/evenements/11111111-1111-4111-8111-111111111111/tirage${query}`);
    return page.getByRole("form", { name: "Texte du cadre" });
  }

  test("fond crème et texte framboise : enregistrés, l'aperçu suit", async ({ page }) => {
    const form = await openEvent(page);
    const preview = form.getByTestId("frame-title-preview");
    await expect(form.getByRole("radio", { name: "Blanc" }).first()).toBeChecked();
    await expect(preview.getByTestId("print-page")).toHaveAttribute("data-background", "white");

    await form.getByTestId("frame-background-cream").click();
    await expect(form.getByRole("status")).toContainText("fond crème");
    await expect(preview.getByTestId("print-page")).toHaveAttribute("data-background", "cream");
    expect(await preview.getByTestId("print-page").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      "rgb(246, 238, 227)"
    );
    await form.getByTestId("frame-text-color-navy").click();
    await expect(page.getByTestId("frame-style-calls")).toHaveText("cream:raspberry|cream:navy");
    expect(await preview.getByTestId("print-line1").evaluate((el) => getComputedStyle(el).color)).toBe("rgb(31, 78, 95)");
  });

  test("peu lisible : avertissement, et l'enregistrement se fait quand même", async ({ page }) => {
    const form = await openEvent(page);
    await form.getByTestId("frame-background-cream").click();
    await expect(form.getByRole("status")).toBeVisible();
    await form.getByTestId("frame-text-color-white").click();
    await expect(form.getByTestId("frame-style-contrast")).toHaveText(
      "Peu lisible sur ce fond : choisissez une couleur plus contrastée."
    );
    await expect(page.getByTestId("frame-style-calls")).toHaveText("cream:raspberry|cream:white");
  });

  test("image : envoyée, montrée sous la photo ; trop lourde ou pas une image : refusée", async ({ page }) => {
    const form = await openEvent(page);
    const file = form.getByTestId("frame-background-file");
    await file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
    await expect(form.getByRole("alert")).toHaveText("Choisissez une image JPG ou PNG.");
    await file.setInputFiles({
      name: "lourde.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    await expect(form.getByRole("alert")).toHaveText("L'image est trop lourde. Choisissez un fichier de moins de 10 Mo.");
    await expect(page.getByTestId("frame-style-calls")).toHaveText("");

    await file.setInputFiles({ name: "fond.png", mimeType: "image/png", buffer: await plain(600, 600, GREEN) });
    await expect(page.getByTestId("frame-style-calls")).toHaveText("image:raspberry:image");
    await expect(form.getByTestId("frame-title-preview").getByTestId("print-background")).toBeVisible();
    await expect(form.getByText("Remplacer l'image")).toBeVisible();

    // Back to white, then to the same image without a new file.
    await form.getByTestId("frame-background-white").click();
    await expect(form.getByTestId("frame-title-preview").getByTestId("print-background")).toHaveCount(0);
    await form.getByTestId("frame-background-image").click();
    await expect(page.getByTestId("frame-style-calls")).toHaveText("image:raspberry:image|white:raspberry|image:raspberry");
  });

  test("réseau coupé pendant l'envoi : message et « Réessayer »", async ({ page }) => {
    const form = await openEvent(page, "?fond=reseau");
    await form
      .getByTestId("frame-background-file")
      .setInputFiles({ name: "fond.png", mimeType: "image/png", buffer: await plain(400, 600, GREEN) });
    await expect(form.getByRole("alert")).toHaveText(
      "Le réglage n'a pas été enregistré. Vérifiez le réseau, puis réessayez."
    );
    await form.getByRole("button", { name: "Réessayer" }).click();
    await expect(page.getByTestId("frame-style-calls")).toHaveText("image:raspberry:image");
    await expect(form.getByRole("button", { name: "Réessayer" })).toHaveCount(0);
  });
});

test.describe("côté invité", () => {
  /** Scenario: Fond crème et texte framboise — And l'aperçu « Votre photo » montre le même rendu. */
  test("l'aperçu « Votre photo » a le fond et la couleur de l'événement", async ({ page }) => {
    await mockGuestBackend(page, {
      event: { name: "Crémaillère", frame_background: "cream", frame_text_color: "navy" },
    });
    await mockPhotoBackend(page);
    await page.goto("/e/jeton-de-test");
    await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
    await takePhoto(page, await stripes(800, 1000, [[200, 120, 90]]));
    const sheetEl = page.getByTestId("print-page").first();
    await expect(sheetEl).toHaveAttribute("data-background", "cream");
    expect(await sheetEl.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(246, 238, 227)");
    expect(await page.getByTestId("print-line1").first().evaluate((el) => getComputedStyle(el).color)).toBe(
      "rgb(31, 78, 95)"
    );
    // The hint keeps its grey (SCRUM-83).
    expect(await page.getByTestId("print-line2-hint").first().evaluate((el) => getComputedStyle(el).color)).toBe(
      "rgb(168, 153, 156)"
    );
  });

  test("ancienne version du serveur : fond blanc, titre framboise", async ({ page }) => {
    await mockGuestBackend(page, { event: { name: "Salon démo" } });
    await mockPhotoBackend(page);
    await page.goto("/e/jeton-de-test");
    await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
    await takePhoto(page, await stripes(800, 1000, [[200, 120, 90]]));
    await expect(page.getByTestId("print-page").first()).toHaveAttribute("data-background", "white");
    // Retried: the preview may still be redrawn when the page settles.
    await expect(page.getByTestId("print-line1").first()).toHaveCSS("color", "rgb(173, 53, 78)");
  });
});
