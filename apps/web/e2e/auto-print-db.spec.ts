import { test, expect } from "@playwright/test";
import { randomUUID } from "crypto";
import { Fixture, TestDb } from "./support/test-db";

/** SCRUM-71: validation of each print, or automatic printing (database). */

let db: TestDb;

test.beforeAll(async () => {
  // Starting Postgres alongside the dev server can take over 30 s on a busy machine.
  test.setTimeout(120_000);
  db = await TestDb.start();
});

test.afterAll(async () => {
  await db?.stop();
});

const setAuto = (eventId: string, enabled: boolean) =>
  db.service<{ result: string; authorized?: number }>("set_auto_print", eventId, enabled);

const claim = (eventId: string) =>
  db.service<{ result: string; job_id?: string }>("claim_print_job", eventId, "agent-test");

async function request(f: Fixture) {
  const outcome = await db.createPrintJob(f.userId, f.photoId, randomUUID());
  return outcome;
}

const job = async (id: string) =>
  (await db.admin.query("select * from public.print_jobs where id = $1", [id])).rows[0];

const autoPrint = async (eventId: string) =>
  (await db.admin.query("select auto_print from public.events where id = $1", [eventId]))
    .rows[0].auto_print as boolean;

const actions = async (eventId: string) =>
  (
    await db.admin.query(
      "select action from public.operator_actions where event_id = $1 order by created_at",
      [eventId]
    )
  ).rows.map((row) => row.action);

/**
 * Scenario: Un nouvel événement démarre en manuel
 *   Given un événement vient d'être créé
 *   Then il est en « Validation de chaque tirage »
 */
test("un nouvel événement démarre en validation de chaque tirage", async () => {
  const f = await db.seed();
  expect(await autoPrint(f.eventId)).toBe(false);
});

/**
 * Scenario: Impression automatique
 *   Given l'opérateur a choisi « Impression automatique »
 *   When un invité demande un tirage
 *   Then le tirage a le feu vert sans action de l'opérateur
 */
test("en automatique, la demande a son feu vert et l'agent la prend", async () => {
  const f = await db.seed();
  expect((await setAuto(f.eventId, true)).result).toBe("applied");

  const { result, job_id } = await request(f);

  expect(result).toBe("created");
  expect((await job(job_id!)).authorized_at).not.toBeNull();
  expect(await claim(f.eventId)).toMatchObject({ result: "claimed", job_id });
});

test("en automatique, l'agent prend les demandes une à une, dans l'ordre", async () => {
  const f = await db.seed();
  await setAuto(f.eventId, true);
  const first = (await request(f)).job_id;
  const second = (await request(f)).job_id;

  expect((await claim(f.eventId)).job_id).toBe(first);
  // One print at a time: the second waits for the first to end.
  expect((await claim(f.eventId)).result).toBe("busy");
  await db.service("transition_print_job", first, "DONE", "agent", 1);
  expect((await claim(f.eventId)).job_id).toBe(second);
});

/**
 * Scenario: Mode manuel inchangé
 *   Given le mode est « Validation de chaque tirage »
 *   When un invité demande un tirage
 *   Then le tirage attend que l'opérateur le lance
 */
test("en validation, la demande attend l'opérateur", async () => {
  const f = await db.seed();
  const { job_id } = await request(f);

  expect((await job(job_id!)).authorized_at).toBeNull();
  expect((await claim(f.eventId)).result).toBe("empty");
});

/**
 * Scenario: Bascule vers l'automatique avec des tirages en attente
 *   Given deux tirages attendent la validation
 *   When l'opérateur passe en « Impression automatique »
 *   Then les deux tirages reçoivent le feu vert, dans leur ordre d'arrivée
 */
test("passer en automatique donne le feu vert aux demandes en attente", async () => {
  const f = await db.seed();
  const first = (await request(f)).job_id;
  const second = (await request(f)).job_id;

  expect(await setAuto(f.eventId, true)).toEqual({ result: "applied", authorized: 2 });

  expect((await job(first!)).authorized_at).not.toBeNull();
  expect((await job(second!)).authorized_at).not.toBeNull();
  expect((await claim(f.eventId)).job_id).toBe(first);
});

test("passer en automatique ne touche pas aux demandes terminées ou annulées", async () => {
  const f = await db.seed();
  const cancelled = (await request(f)).job_id!;
  await db.service("operator_job_action", f.eventId, cancelled, "cancel");

  expect((await setAuto(f.eventId, true)).authorized).toBe(0);
  expect((await job(cancelled)).authorized_at).toBeNull();
});

/**
 * Scenario: Retour au manuel
 *   Given le mode est automatique et un tirage a déjà le feu vert
 *   When l'opérateur repasse en « Validation de chaque tirage »
 *   Then ce tirage reste en file
 *   And la demande suivante attend la validation
 */
test("repasser en validation garde le feu vert déjà donné", async () => {
  const f = await db.seed();
  await setAuto(f.eventId, true);
  const queued = (await request(f)).job_id!;

  expect(await setAuto(f.eventId, false)).toEqual({ result: "applied", authorized: 0 });
  const next = (await request(f)).job_id!;

  expect((await job(queued)).authorized_at).not.toBeNull();
  expect((await job(next)).authorized_at).toBeNull();
  expect(await autoPrint(f.eventId)).toBe(false);
});

/**
 * Scenario: Pause prioritaire
 *   Given le mode est automatique et l'impression est en pause
 *   When un invité demande un tirage
 *   Then rien n'est imprimé tant que l'opérateur n'a pas repris
 */
test("en pause, rien ne part, même en automatique", async () => {
  const f = await db.seed();
  await setAuto(f.eventId, true);
  const queued = (await request(f)).job_id!;
  await db.service("set_printing_paused", f.eventId, true);

  expect((await request(f)).result).toBe("printing_paused");
  expect((await claim(f.eventId)).result).toBe("paused");

  await db.service("set_printing_paused", f.eventId, false);
  expect((await claim(f.eventId)).job_id).toBe(queued);
});

/**
 * Scenario: Limite d'impressions
 *   Given le mode est automatique et la limite de l'événement est atteinte
 *   When un invité demande un tirage
 *   Then la demande est refusée avec le message habituel
 */
test("la limite d'impressions s'applique en automatique", async () => {
  const f = await db.seed({ limit: 1 });
  await setAuto(f.eventId, true);

  expect((await request(f)).result).toBe("created");
  expect((await request(f)).result).toBe("print_limit_reached");
});

/** Cas limite : double appui de l'invité en automatique. */
test("un double appui en automatique ne crée qu'une demande", async () => {
  const f = await db.seed();
  await setAuto(f.eventId, true);
  const key = randomUUID();

  const [a, b] = await Promise.all([
    db.createPrintJob(f.userId, f.photoId, key),
    db.createPrintJob(f.userId, f.photoId, key),
  ]);

  expect(a.job_id).toBe(b.job_id);
  expect(await db.jobCount(f.guestId)).toBe(1);
});

/** L'opérateur peut annuler une demande qui a son feu vert, tant qu'elle n'a pas commencé. */
test("une demande en file automatique peut encore être annulée", async () => {
  const f = await db.seed();
  await setAuto(f.eventId, true);
  const queued = (await request(f)).job_id!;

  const outcome = await db.service<{ result: string }>(
    "operator_job_action",
    f.eventId,
    queued,
    "cancel"
  );

  expect(outcome.result).toBe("applied");
  expect((await claim(f.eventId)).result).toBe("empty");
});

/** Cas limite : événement fermé. */
test("événement fermé : les demandes restent refusées en automatique", async () => {
  const f = await db.seed({ status: "closed" });
  await setAuto(f.eventId, true);

  expect((await request(f)).result).toBe("event_closed");
});

test.describe("changement tracé et protégé", () => {
  /**
   * Scenario: Changement tracé et protégé
   *   When l'opérateur change de mode
   *   Then une ligne est ajoutée dans operator_actions
   *   And un invité ou un autre événement ne peut pas changer ce mode
   */
  test("chaque changement de mode est tracé", async () => {
    const f = await db.seed();
    await setAuto(f.eventId, true);
    await setAuto(f.eventId, false);

    expect(await actions(f.eventId)).toEqual(["auto_print_on", "auto_print_off"]);
  });

  test("changer le mode d'un événement ne touche pas les autres", async () => {
    const mine = await db.seed();
    const other = await db.seed();

    await setAuto(mine.eventId, true);
    const { job_id } = await request(other);

    expect(await autoPrint(other.eventId)).toBe(false);
    expect((await job(job_id!)).authorized_at).toBeNull();
    expect(await actions(other.eventId)).toEqual([]);
  });

  test("un invité ne peut pas appeler set_auto_print", async () => {
    const f = await db.seed();

    await expect(
      db.as("authenticated", f.userId, (client) =>
        client.query("select public.set_auto_print($1, true)", [f.eventId])
      )
    ).rejects.toThrow(/permission denied/);
  });

  test("un invité ne peut pas changer le mode en écrivant dans l'événement", async () => {
    const f = await db.seed();

    await db
      .as("authenticated", f.userId, (client) =>
        client.query("update public.events set auto_print = true where id = $1", [f.eventId])
      )
      .catch(() => undefined);

    expect(await autoPrint(f.eventId)).toBe(false);
  });

  test("un événement inconnu ou en cours de purge n'est pas trouvé", async () => {
    const f = await db.seed();
    await db.admin.query("update public.events set purge_started_at = now() where id = $1", [
      f.eventId,
    ]);

    expect((await setAuto(randomUUID(), true)).result).toBe("not_found");
    expect((await setAuto(f.eventId, true)).result).toBe("not_found");
    expect(await autoPrint(f.eventId)).toBe(false);
  });
});
