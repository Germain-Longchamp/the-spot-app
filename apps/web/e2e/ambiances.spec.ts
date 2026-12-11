import { randomUUID } from "crypto";
import { readFile } from "fs/promises";
import path from "path";
import { test, expect } from "@playwright/test";
import { composePage } from "../../print-agent/src/compose";
import {
  AMBIANCE_IDS,
  AMBIANCES,
  ambianceOf,
  ambiancePreviewSrc,
  ambianceStoragePath,
  type AmbianceId,
} from "../lib/print/ambiances";
import { inspect, near, plain, sharp } from "./support/images";
import { Fixture, TestDb } from "./support/test-db";

// SCRUM-88 — Ambiances: a library of ready-made styles (paper, colour of the
// texts, font). The database fills the photo's style from the ambiance; the
// agent and the page read that style as before.

const PUBLIC = path.join(__dirname, "..", "public");
const file = (src: string) => path.join(PUBLIC, src);

test.describe("bibliothèque", () => {
  test("dix ambiances, dans l'ordre", () => {
    expect(AMBIANCE_IDS.map((id) => AMBIANCES[id].label)).toEqual([
      "Classique",
      "Crème",
      "Solaire",
      "Aube",
      "Crépuscule",
      "Riviera",
      "Sauge",
      "Nuit d'été",
      "Cerise",
      "Personnalisée",
    ]);
    expect(ambianceOf("riviera")).toBe("riviera");
    expect(ambianceOf("inconnue")).toBeNull();
    expect(ambianceOf(null)).toBeNull();
  });

  /**
   * Scenario: Même rendu partout
   *   Then l'aperçu léger, la page entière et le tirage ont le même cadrage du fond
   * (same 2:3 shape, so both are laid on the page the same way)
   */
  for (const id of AMBIANCE_IDS.filter((id) => AMBIANCES[id].image)) {
    test(`${id} : image 1200 × 1800 et aperçu léger 400 × 600, mêmes couleurs`, async () => {
      const full = await readFile(file(`ambiances/${id}.jpg`));
      const light = await readFile(file(ambiancePreviewSrc(id)!.slice(1)));
      expect(await sharp(full).metadata()).toMatchObject({ width: 1200, height: 1800, format: "jpeg" });
      expect(await sharp(light).metadata()).toMatchObject({ width: 400, height: 600, format: "jpeg" });
      expect(light.length).toBeLessThan(60_000);
      const big = await inspect(await sharp(full).resize(400, 600).jpeg().toBuffer());
      const small = await inspect(light);
      for (const [x, y] of [[20, 20], [380, 20], [200, 300], [20, 580], [380, 580]]) {
        expect(near(big.at(x, y), small.at(x, y), 12)).toBe(true);
      }
    });
  }

  /**
   * Scenario: Imprimer dans une ambiance
   *   Then la page entière et le tirage ont le fond Riviera, le texte blanc et la police de Riviera
   */
  test("page composée avec le fond Riviera : l'image remplit les bords", async () => {
    const background = await readFile(file("ambiances/riviera.jpg"));
    const page = await composePage(await plain(800, 1000, [40, 40, 40]), {
      crop: null,
      frame: { line1: "Chez Léa", line2: "", font: "inter", background: "image", textColor: "white" },
      backgroundImage: background,
    });
    const printed = await inspect(page);
    const original = await inspect(await sharp(background).resize(printed.width, printed.height).toBuffer());
    expect(near(printed.at(8, 8), original.at(8, 8), 14)).toBe(true);
    expect(near(printed.at(printed.width - 8, 8), original.at(printed.width - 8, 8), 14)).toBe(true);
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

  const setEvent = (eventId: string, set: string, values: unknown[] = []) =>
    db.admin.query(`update public.events set ${set} where id = $1`, [eventId, ...values]);

  /** Sends a photo as a phone of this version, with or without an ambiance. */
  async function send(f: Pick<Fixture, "userId" | "eventId">, ambiance?: string | null) {
    const photoId = randomUUID();
    const args = [photoId, f.eventId, false, false, null, null, null, null, null, null, "", ""];
    const r = await db.as("authenticated", f.userId, async (client) =>
      ambiance === undefined
        ? client.query(
            `select public.register_photo($1, $2, $3, $4, $5::int, $6::int, $7::float8, $8::float8,
               $9::float8, $10::float8, $11::text, $12::text) as r`,
            args
          )
        : client.query(
            `select public.register_photo($1, $2, $3, $4, $5::int, $6::int, $7::float8, $8::float8,
               $9::float8, $10::float8, $11::text, $12::text, $13::text) as r`,
            [...args, ambiance]
          )
    );
    expect(r.rows[0].r.result).toBe("created");
    return photoId;
  }
  const styleOf = async (photoId: string) =>
    (
      await db.admin.query(
        `select frame_ambiance, frame_background, frame_background_path, frame_text_color, frame_font
         from public.photos where id = $1`,
        [photoId]
      )
    ).rows[0];
  const expected = (id: AmbianceId) => ({
    frame_ambiance: id,
    frame_background: AMBIANCES[id].background,
    frame_background_path: ambianceStoragePath(id),
    frame_text_color: AMBIANCES[id].textColor,
    frame_font: AMBIANCES[id].font,
  });

  test("le catalogue de la base est celui de l'application", async () => {
    const { rows } = await db.admin.query(
      "select id, label, background, background_path, text_color, font from public.ambiances order by position"
    );
    expect(rows).toEqual(
      AMBIANCE_IDS.map((id) => ({
        id,
        label: AMBIANCES[id].label,
        background: AMBIANCES[id].background,
        background_path: ambianceStoragePath(id),
        text_color: AMBIANCES[id].textColor,
        font: AMBIANCES[id].font,
      }))
    );
  });

  test("catalogue : lisible par tous, modifiable par personne", async () => {
    const f = await db.seed();
    for (const [role, user] of [["anon", null], ["authenticated", f.userId]] as const) {
      const read = await db.as(role, user, (c) => c.query("select count(*)::int as n from public.ambiances"));
      expect(read.rows[0].n).toBe(10);
      await expect(
        db.as(role, user, (c) => c.query("update public.ambiances set font = 'inter' where id = 'sauge'"))
      ).rejects.toThrow(/permission denied/);
    }
  });

  /** Nothing changes until the admin chooses an ambiance (SCRUM-90). */
  test("sans ambiance : le style de l'événement, comme avant", async () => {
    const f = await db.seed();
    await setEvent(f.eventId, "frame_background = 'cream', frame_text_color = 'navy', frame_font = 'abril'");
    for (const photoId of [await send(f), await send(f, null), await send(f, "riviera")]) {
      expect(await styleOf(photoId)).toEqual({
        frame_ambiance: null,
        frame_background: "cream",
        frame_background_path: null,
        frame_text_color: "navy",
        frame_font: "abril",
      });
    }
  });

  /**
   * Scenario: Sans choix de l'invité
   *   Given un événement dont l'ambiance par défaut est « Crème »
   *   Then elle est imprimée en Crème
   */
  test("ambiance par défaut « Crème » : la photo sans choix est en Crème", async () => {
    const f = await db.seed();
    await setEvent(f.eventId, "frame_ambiance = 'creme', frame_font = 'abril'");
    expect(await styleOf(await send(f))).toEqual(expected("creme"));
    expect(await styleOf(await send(f, null))).toEqual(expected("creme"));
  });

  /**
   * Scenario: Imprimer dans une ambiance
   *   Given une photo envoyée avec l'ambiance « Riviera »
   *   Then le tirage a le fond Riviera, le texte blanc et la police de Riviera
   */
  test("« Riviera » proposée et choisie : la photo et l'agent ont le style Riviera", async () => {
    const f = await db.seed({ limit: 5 });
    await setEvent(f.eventId, "frame_ambiance = 'classique', offered_ambiances = '{solaire,riviera}'");
    const photoId = await send(f, "riviera");
    expect(await styleOf(photoId)).toEqual(expected("riviera"));

    const { job_id } = await db.createPrintJob(f.userId, photoId, randomUUID());
    await db.admin.query("update public.print_jobs set authorized_at = now() where id = $1", [job_id]);
    await db.admin.query("update public.print_jobs set status = 'CANCELLED' where photo_id = $1", [f.photoId]);
    const claimed = await db.service<Record<string, unknown>>("claim_print_job", f.eventId, "agent-test");
    expect(claimed.frame).toMatchObject({
      background: "image",
      background_path: "ambiances/riviera.jpg",
      text_color: "white",
      font: "inter",
    });
  });

  /**
   * Scenario: Ambiance inconnue ou non proposée
   *   Then la photo prend l'ambiance par défaut de l'événement
   */
  test("ambiance non proposée ou inconnue : l'ambiance par défaut", async () => {
    const f = await db.seed();
    await setEvent(f.eventId, "frame_ambiance = 'sauge', offered_ambiances = '{solaire}'");
    expect(await styleOf(await send(f, "cerise"))).toEqual(expected("sauge"));
    expect(await styleOf(await send(f, "n-importe-quoi"))).toEqual(expected("sauge"));
    expect(await styleOf(await send(f, "solaire"))).toEqual(expected("solaire"));
  });

  /**
   * Scenario: Ambiance Personnalisée
   *   Given l'admin a envoyé une image de fond sombre
   *   Then le tirage a ce fond et un texte clair
   */
  test("« Personnalisée » : l'image de l'événement et sa couleur ; sans image, le style de l'événement", async () => {
    const f = await db.seed();
    const image = `${f.eventId}/frame-background/${randomUUID()}.jpg`;
    await setEvent(f.eventId, "frame_ambiance = 'personnalisee', frame_background_path = $2, frame_text_color = 'white'", [
      image,
    ]);
    expect(await styleOf(await send(f))).toEqual({
      frame_ambiance: "personnalisee",
      frame_background: "image",
      frame_background_path: image,
      frame_text_color: "white",
      frame_font: "inter",
    });

    const g = await db.seed();
    await setEvent(g.eventId, "frame_ambiance = 'personnalisee'");
    expect((await styleOf(await send(g))).frame_ambiance).toBeNull();
  });

  test("une photo garde son ambiance quand l'événement change", async () => {
    const f = await db.seed();
    await setEvent(f.eventId, "frame_ambiance = 'aube'");
    const photoId = await send(f);
    await setEvent(f.eventId, "frame_ambiance = 'cerise'");
    expect(await styleOf(photoId)).toEqual(expected("aube"));
  });

  test("le téléphone reçoit l'ambiance par défaut et celles proposées", async () => {
    const f = await db.seed();
    await setEvent(f.eventId, "frame_ambiance = 'solaire', offered_ambiances = '{riviera,sauge}'");
    const { rows } = await db.admin.query("select access_token from public.events where id = $1", [f.eventId]);
    const joined = await db.as("authenticated", f.userId, (c) =>
      c.query("select public.join_event($1) as r", [rows[0].access_token])
    );
    expect(joined.rows[0].r.event).toMatchObject({ frame_ambiance: "solaire", offered_ambiances: ["riviera", "sauge"] });
  });
});
