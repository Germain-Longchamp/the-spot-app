import { randomUUID } from "crypto";
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { setFrameFont } from "../lib/admin/events";
import { frameOf } from "../lib/guest/album";
import * as web from "../lib/print/layout";
import * as agent from "../../print-agent/src/layout";
import { baselineEm, layBand, measureEm, missingChars } from "../../print-agent/src/band";
import { composePage } from "../../print-agent/src/compose";
import { SupabaseJobStore, SupabaseLike } from "../../print-agent/src/supabase-store";
import { mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { stripes } from "./support/images";
import { TestDb } from "./support/test-db";
import { takePhoto } from "./support/camera";

// SCRUM-72 — The admin chooses the print title's font among four. A print
// keeps the font it was requested with; the subtitle stays in Inter capitals.

const DEV = "/dev/admin";
const FONTS = ["inter", "abril", "dancing", "courier"] as const;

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
  const setFont = (admin: string, eventId: string, font: string | null) =>
    db.service<{ result: string; frame_font?: string }>("admin_set_frame_font", admin, eventId, font);
  const fontOf = async (eventId: string) =>
    (await db.admin.query("select frame_font from public.events where id = $1", [eventId])).rows[0]
      .frame_font as string;

  async function request(eventId: string, userId: string, photoId: string) {
    const { job_id } = await db.createPrintJob(userId, photoId, randomUUID());
    await db.admin.query("update public.print_jobs set authorized_at = now() where id = $1", [job_id]);
    return job_id!;
  }

  /**
   * Scenario: Police par défaut
   *   Given un événement dont la police n'a jamais été choisie
   *   When un invité demande un tirage
   *   Then le titre est imprimé en Inter, comme aujourd'hui
   */
  test("par défaut : Inter", async () => {
    const f = await db.seed({ limit: 5 });
    expect(await fontOf(f.eventId)).toBe("inter");
    const job = await request(f.eventId, f.userId, f.photoId);
    const claimed = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect(claimed.job_id).toBe(job);
    expect((claimed.frame as { font: string }).font).toBe("inter");
  });

  /**
   * Scenario: Choix de la police par l'admin
   *   When il choisit « Dancing Script » pour le titre
   *   Then le choix est enregistré et tracé dans le journal des actions admin
   *   And les nouveaux tirages de l'événement ont leur titre en Dancing Script
   */
  test("choix enregistré, tracé, et pris par les nouveaux tirages", async () => {
    const f = await db.seed({ limit: 5 });
    const admin = await adminUser();
    expect(await setFont(admin, f.eventId, "dancing")).toEqual({ result: "applied", frame_font: "dancing" });
    expect(await fontOf(f.eventId)).toBe("dancing");
    const trace = await db.admin.query(
      "select action, admin_user_id from public.admin_actions where event_id = $1",
      [f.eventId]
    );
    expect(trace.rows).toEqual([{ action: "set_frame_font", admin_user_id: admin }]);

    // A photo taken after the choice (SCRUM-79: a photo keeps its font).
    const photo = await db.seedPhoto(f.eventId, f.guestId);
    await request(f.eventId, f.userId, photo);
    const claimed = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect(claimed.frame).toMatchObject({ line1: expect.any(String), line2: null, font: "dancing" });
  });

  /**
   * Scenario: Tirage déjà demandé
   *   Given un tirage demandé quand la police était Inter
   *   When l'admin choisit ensuite Abril Fatface
   *   Then ce tirage est imprimé en Inter
   */
  test("un tirage garde la police de sa demande", async () => {
    const f = await db.seed({ limit: 5 });
    const before = await request(f.eventId, f.userId, f.photoId);
    await setFont(await adminUser(), f.eventId, "abril");

    const first = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect(first.job_id).toBe(before);
    expect((first.frame as { font: string }).font).toBe("inter");
    await db.service("transition_print_job", before, "DONE", "agent", 1, "agent-test", null);

    // A new photo takes the new font; a new print of the old photo keeps the
    // font of its page (SCRUM-79), shown in the gallery.
    await request(f.eventId, f.userId, await db.seedPhoto(f.eventId, f.guestId));
    const second = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect((second.frame as { font: string }).font).toBe("abril");
    await db.service("transition_print_job", second.job_id, "DONE", "agent", 1, "agent-test", null);

    await request(f.eventId, f.userId, f.photoId);
    const again = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect((again.frame as { font: string }).font).toBe("inter");
  });

  test("tirage demandé avant cette version : Inter", async () => {
    const f = await db.seed({ limit: 5 });
    const job = await request(f.eventId, f.userId, f.photoId);
    await db.admin.query("update public.print_jobs set frame_font = null where id = $1", [job]);
    await setFont(await adminUser(), f.eventId, "courier");
    const claimed = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect((claimed.frame as { font: string }).font).toBe("inter");
  });

  test("liste fermée : une valeur inconnue est refusée, sans trace", async () => {
    const f = await db.seed();
    const admin = await adminUser();
    for (const bad of ["comic", "", null, "INTER"]) {
      expect(await setFont(admin, f.eventId, bad)).toEqual({ result: "invalid" });
    }
    expect(await fontOf(f.eventId)).toBe("inter");
    expect(
      (await db.admin.query("select count(*)::int n from public.admin_actions where event_id = $1", [f.eventId]))
        .rows[0].n
    ).toBe(0);
    // The tables refuse it too, even written directly.
    await expect(
      db.admin.query("update public.events set frame_font = 'comic' where id = $1", [f.eventId])
    ).rejects.toThrow(/events_frame_font_check/);
    expect(await setFont(admin, randomUUID(), "abril")).toEqual({ result: "not_found" });
  });

  /**
   * Scenario: Droits
   *   Given un invité ou un opérateur
   *   When il tente de changer la police d'un événement
   *   Then le changement est refusé
   * (The operator acts through the server with their link: no function of
   * theirs touches the font.)
   */
  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : changement refusé`, async () => {
      const f = await db.seed();
      const user = role === "anon" ? null : f.userId;
      await expect(
        db.as(role, user, (client) =>
          client.query("select public.admin_set_frame_font($1, $2, 'abril')", [f.userId, f.eventId])
        )
      ).rejects.toThrow(/permission denied/);
      const direct = await db
        .as(role, user, (client) =>
          client.query("update public.events set frame_font = 'abril' where id = $1", [f.eventId])
        )
        .then((r) => r.rowCount, () => 0);
      expect(direct).toBe(0);
      expect(await fontOf(f.eventId)).toBe("inter");
    });
  }

  test("les invités reçoivent la police de l'événement", async () => {
    const f = await db.seed();
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    const join = async () =>
      (
        await db.as("authenticated", f.userId, (client) =>
          client.query("select public.join_event($1) as r", [rows[0].access_token])
        )
      ).rows[0].r.event.frame_font;
    expect(await join()).toBe("inter");
    await setFont(await adminUser(), f.eventId, "courier");
    expect(await join()).toBe("courier");
  });

  test("un événement purgé n'a plus de réglage à changer", async () => {
    const f = await db.seed();
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [f.eventId]);
    expect(await setFont(await adminUser(), f.eventId, "abril")).toEqual({ result: "not_found" });
  });
});

test.describe("agent d'impression", () => {
  test("le site et l'agent ont la même liste de polices", () => {
    expect(agent.FRAME_FONTS).toEqual(web.FRAME_FONTS);
    expect(web.FRAME_FONT_IDS).toEqual([...FONTS]);
    for (const font of FONTS) expect(agent.titleStyle(font)).toEqual(web.titleStyle(font));
  });

  test("valeur absente ou inconnue : Inter, sans erreur", () => {
    for (const value of [undefined, null, "", "comic", 3, "__proto__", "toString"]) {
      expect(web.frameFontOf(value)).toBe("inter");
    }
    expect(web.titleStyle("comic")).toEqual(web.titleStyle("inter"));
  });

  test("l'agent lit la police du tirage ; inconnue : Inter", async () => {
    const answer = (frame: unknown) =>
      ({
        rpc: async () => ({
          data: { result: "claimed", job_id: "j1", attempt: 1, storage_path: "e/p.jpg", frame },
          error: null,
        }),
      }) as unknown as SupabaseLike;
    const config = { eventId: "e", agentId: "a", bucket: "photos", downloadTimeoutMs: 1000 };
    const frameOfAnswer = async (frame: unknown) => (await new SupabaseJobStore(answer(frame), config).claim())?.frame;

    expect(await frameOfAnswer({ line1: "Salon", line2: null, font: "dancing" })).toMatchObject({
      line1: "Salon",
      line2: null,
      font: "dancing",
    });
    expect((await frameOfAnswer({ line1: "Salon", font: "comic" }))?.font).toBe("inter");
    // A server older than the agent: no font.
    expect((await frameOfAnswer({ line1: "Salon" }))?.font).toBe("inter");
  });

  /**
   * Scenario: Sous-titre inchangé
   *   Given un tirage avec un titre et un sous-titre
   *   When la police du titre est Courier Prime
   *   Then le sous-titre reste en Inter capitales
   */
  test("sous-titre en Inter capitales, quelle que soit la police du titre", () => {
    for (const font of FONTS) {
      const [title, subtitle] = layBand({ line1: "Camille & Hugo", line2: "14 juin 2027", font });
      expect(title.style.font).toBe(font);
      expect(subtitle.style).toEqual(web.BAND.line2);
      expect(subtitle.text).toBe("14 JUIN 2027");
    }
  });

  /**
   * Scenario: Titre long
   *   Given un titre long et une police plus large qu'Inter
   *   When le tirage est composé
   *   Then le titre est réduit jusqu'à la taille minimale, puis coupé, sans déborder de la bande
   */
  test("titre long : réduit puis coupé, jamais plus large que la bande", () => {
    const room = web.bandTextWidthMm();
    for (const font of FONTS) {
      const style = web.titleStyle(font);
      const [short] = layBand({ line1: "Salon", font });
      expect(short.sizeMm).toBeCloseTo(style.sizeMm, 5);

      const [long] = layBand({ line1: "Salon des métiers d'art de Lyon", font });
      expect(measureEm(long.text, long.style) * long.sizeMm).toBeLessThanOrEqual(room + 1e-6);
      expect(long.sizeMm).toBeGreaterThanOrEqual(style.minSizeMm - 1e-9);
      expect(long.sizeMm).toBeLessThanOrEqual(style.sizeMm);
    }
    // Courier Prime is the widest: this title ends cut.
    expect(layBand({ line1: "Salon des métiers d'art de Lyon", font: "courier" })[0].text).toMatch(/…$/);
  });

  test("accents français dans chaque police, aucun caractère manquant", () => {
    const text = "Éloïse & Noël — « ça » œuvre à Gaëtan, où ?";
    for (const font of FONTS) {
      const style = web.titleStyle(font);
      expect(missingChars(text, style), font).toEqual([]);
    }
  });

  test("Inter garde ses mesures ; les autres polices sont posées dans la ligne", () => {
    expect(baselineEm(web.BAND.line1)).toBeCloseTo(web.BAND.ascender, 3);
    for (const font of FONTS) {
      const em = baselineEm(web.titleStyle(font));
      expect(em).toBeGreaterThan(0.7);
      expect(em).toBeLessThan(web.BAND.lineHeight);
    }
  });

  test("une page se compose dans chaque police", async () => {
    const photo = await stripes(400, 500, [[200, 120, 90]]);
    const sizes = new Set<number>();
    for (const font of FONTS) {
      const page = await composePage(photo, {
        crop: null,
        frame: { line1: "Camille & Hugo", line2: "14 juin 2027", font },
        dpi: 100,
      });
      sizes.add(page.length);
    }
    // Four different drawings of the title.
    expect(sizes.size).toBe(4);
  });
});

test.describe("côté serveur de l'admin", () => {
  const EVENT = "11111111-1111-4111-8111-111111111111";
  function fakeClient(answer: Record<string, unknown>) {
    const calls: unknown[] = [];
    const client = {
      rpc: async (fn: string, args: unknown) => {
        calls.push({ fn, args });
        return { data: answer, error: null };
      },
    } as unknown as SupabaseClient;
    return { client, calls };
  }

  test("police envoyée telle quelle", async () => {
    const { client, calls } = fakeClient({ result: "applied", frame_font: "abril" });
    expect(await setFrameFont(client, "admin", EVENT, "abril")).toEqual({ kind: "applied", frameFont: "abril" });
    expect(calls).toEqual([
      { fn: "admin_set_frame_font", args: { p_admin_user_id: "admin", p_event_id: EVENT, p_frame_font: "abril" } },
    ]);
  });

  test("police inconnue : rien n'est envoyé", async () => {
    const { client, calls } = fakeClient({ result: "applied" });
    expect(await setFrameFont(client, "admin", EVENT, "comic")).toEqual({ kind: "error" });
    expect(calls).toHaveLength(0);
  });

  test("« Vos tirages » : chaque tirage avec sa police", () => {
    expect(frameOf("Salon", null, "dancing")).toEqual({ line1: "Salon", line2: null, font: "dancing" });
    expect(frameOf("Salon", null, null)).toEqual({ line1: "Salon", line2: null, font: "inter" });
  });
});

test.describe("écran de l'admin", () => {
  async function openEvent(page: import("@playwright/test").Page, query = "") {
    await page.goto(`${DEV}/evenements/11111111-1111-4111-8111-111111111111/tirage${query}`);
    return page.getByRole("form", { name: "Texte du cadre" });
  }

  test("quatre polices avec le titre dans chacune ; le choix est enregistré et l'aperçu suit", async ({ page }) => {
    const form = await openEvent(page);
    const group = form.getByRole("group", { name: "Police du titre" });
    await expect(group.getByRole("radio")).toHaveCount(4);
    for (const label of ["Inter · Moderne", "Abril Fatface · Affiche", "Dancing Script · Manuscrite", "Courier Prime · Machine à écrire"]) {
      await expect(group.getByText(label)).toBeVisible();
    }
    await expect(group.getByRole("radio", { name: /Inter/ })).toBeChecked();
    // Each choice shows the event's title in its own font.
    const sample = form.getByTestId("frame-font-dancing").locator("span").first();
    await expect(sample).toHaveText("Salon démo");
    expect(await sample.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Dancing/i);

    const line = form.getByTestId("frame-title-preview").getByTestId("print-line1");
    await expect(line).toHaveAttribute("data-font", "inter");

    await form.getByTestId("frame-font-dancing").click();
    await expect(form.getByRole("status")).toHaveText(
      "Police enregistrée : Dancing Script, sur les prochains tirages."
    );
    await expect(page.getByTestId("frame-font-calls")).toHaveText("dancing");
    await expect(group.getByRole("radio", { name: /Dancing Script/ })).toBeChecked();
    await expect(line).toHaveAttribute("data-font", "dancing");
    expect(await line.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Dancing/i);
    // The title typed follows in the choices.
    await form.getByRole("textbox").fill("Camille & Hugo");
    await expect(sample).toHaveText("Camille & Hugo");
  });

  test("session expirée : message, et le choix revient à l'ancienne police", async ({ page }) => {
    const form = await openEvent(page, "?police=refus");
    await form.getByTestId("frame-font-abril").click();
    await expect(form.getByRole("alert")).toHaveText("Votre session a expiré. Reconnectez-vous.");
    await expect(form.getByRole("radio", { name: /Inter/ })).toBeChecked();
    await expect(form.getByTestId("print-line1")).toHaveAttribute("data-font", "inter");
  });
});

test.describe("côté invité", () => {
  /**
   * Scenario: Aperçu fidèle
   *   Given la police de l'événement est Abril Fatface
   *   When l'invité ouvre l'aperçu de son tirage
   *   Then le titre de l'aperçu est en Abril Fatface
   */
  test("l'aperçu du tirage porte la police de l'événement", async ({ page }) => {
    await mockGuestBackend(page, { event: { name: "Salon démo", frame_font: "abril" } });
    await mockPhotoBackend(page);
    await page.goto("/e/jeton-de-test");
    await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
    await takePhoto(page, await stripes(800, 1000, [[200, 120, 90]]));
    const title = page.getByTestId("print-line1");
    await expect(title).toHaveText("Salon démo");
    await expect(title).toHaveAttribute("data-font", "abril");
    expect(await title.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Abril/i);
  });

  test("ancienne version du serveur (pas de police) : Inter", async ({ page }) => {
    await mockGuestBackend(page, { event: { name: "Salon démo" } });
    await mockPhotoBackend(page);
    await page.goto("/e/jeton-de-test");
    await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
    await takePhoto(page, await stripes(800, 1000, [[200, 120, 90]]));
    await expect(page.getByTestId("print-line1")).toHaveAttribute("data-font", "inter");
  });
});
