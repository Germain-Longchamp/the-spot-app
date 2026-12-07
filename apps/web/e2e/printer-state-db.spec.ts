import { test, expect } from "@playwright/test";
import { randomUUID } from "crypto";
import { Fixture, TestDb } from "./support/test-db";

/** SCRUM-26: the printer's state travels with the sign of life (database). */

let db: TestDb;

test.beforeAll(async () => {
  // Starting Postgres alongside the dev server can take over 30 s on a busy machine.
  test.setTimeout(120_000);
  db = await TestDb.start();
});

test.afterAll(async () => {
  await db?.stop();
});

const beat = (eventId: string, state: string | null, reason: string | null = null, agent = "agent-test") =>
  state === null
    ? db.service("record_agent_heartbeat", eventId, agent, null, null)
    : db.service("record_agent_heartbeat", eventId, agent, null, null, state, reason);

const seenAgo = (eventId: string, seconds: number) =>
  db.admin.query(
    `update public.agent_heartbeats set last_seen_at = now() - make_interval(secs => $2)
     where event_id = $1`,
    [eventId, seconds]
  );

async function guestStatus(f: Fixture) {
  return db.as("authenticated", f.userId, async (client) => {
    const { rows } = await client.query("select public.get_printer_status($1) as online", [f.eventId]);
    return rows[0].online as boolean;
  });
}

const detail = (eventId: string) =>
  db.service<{ agent: string; printer: string | null; reason: string | null }>("get_printer_detail", eventId);

/**
 * Scenario: Imprimante prête
 *   Given l'agent donne signe de vie et voit l'imprimante active sans erreur
 *   Then la pastille invité affiche que l'imprimante est prête
 */
test("agent vivant et imprimante prête : prête", async () => {
  const f = await db.seed();
  await beat(f.eventId, "ready");

  expect(await guestStatus(f)).toBe(true);
  expect(await detail(f.eventId)).toEqual({ agent: "online", printer: "ready", reason: null });
});

/**
 * Scenario: Imprimante débranchée, Mac allumé
 *   Given l'agent tourne normalement
 *   And le câble USB de l'imprimante est débranché
 *   Then la pastille invité affiche l'indisponibilité
 *   And le panneau opérateur affiche « Imprimante débranchée »
 *   When le câble est rebranché
 *   Then les pastilles repassent à « prête »
 */
test("imprimante débranchée puis rebranchée : indisponible puis prête", async () => {
  const f = await db.seed();
  await beat(f.eventId, "unplugged", "Imprimante débranchée ou éteinte");

  expect(await guestStatus(f)).toBe(false);
  expect(await detail(f.eventId)).toEqual({
    agent: "online",
    printer: "unplugged",
    reason: "Imprimante débranchée ou éteinte",
  });

  await beat(f.eventId, "ready");
  expect(await guestStatus(f)).toBe(true);
  expect((await detail(f.eventId)).reason).toBeNull();
});

test("erreur ou pause de l'imprimante : indisponible", async () => {
  for (const state of ["error", "stopped"]) {
    const f = await db.seed();
    await beat(f.eventId, state, "Plus de papier");
    expect(await guestStatus(f)).toBe(false);
  }
});

test("état inconnu : l'impression n'est pas bloquée", async () => {
  const f = await db.seed();
  await beat(f.eventId, "unknown");

  expect(await guestStatus(f)).toBe(true);
});

test("un agent d'avant cette version (sans état) reste lu comme avant", async () => {
  const f = await db.seed();
  await beat(f.eventId, null);

  expect(await guestStatus(f)).toBe(true);
  expect(await detail(f.eventId)).toEqual({ agent: "online", printer: null, reason: null });
});

/**
 * Scenario: Agent arrêté
 *   Given l'agent ne donne plus signe de vie depuis 60 secondes
 *   Then la pastille invité affiche l'indisponibilité
 *   And le panneau opérateur indique que l'ordinateur ne répond plus
 */
test("agent muet depuis 60 s : indisponible, même si l'imprimante était prête", async () => {
  const f = await db.seed();
  await beat(f.eventId, "ready");
  await seenAgo(f.eventId, 61);

  expect(await guestStatus(f)).toBe(false);
  expect(await detail(f.eventId)).toEqual({ agent: "offline", printer: null, reason: null });
});

test("un état inattendu est enregistré comme inconnu, le motif est borné", async () => {
  const f = await db.seed();
  await beat(f.eventId, "on-fire", "x".repeat(500));

  const row = (
    await db.admin.query("select printer_state, printer_reason from public.agent_heartbeats where event_id = $1", [
      f.eventId,
    ])
  ).rows[0];
  expect(row.printer_state).toBe("unknown");
  expect(row.printer_reason).toHaveLength(200);
});

test("deux agents : la pastille suit celui dont l'imprimante marche", async () => {
  const f = await db.seed();
  await beat(f.eventId, "unplugged", "Imprimante débranchée ou éteinte", "agent-a");
  await beat(f.eventId, "ready", null, "agent-b");

  expect(await guestStatus(f)).toBe(true);
  expect((await detail(f.eventId)).printer).toBe("ready");
});

test("imprimante hors service : l'opérateur ne peut pas lancer", async () => {
  const f = await db.seed();
  const { job_id } = await db.createPrintJob(f.userId, f.photoId, randomUUID());
  await beat(f.eventId, "error", "Plus de papier");

  const outcome = await db.service<{ result: string }>("start_print_job", f.eventId, job_id);

  expect(outcome.result).toBe("agent_offline");
});

test("l'ancien signal (4 arguments) garde le job en vie comme avant", async () => {
  const f = await db.seed();
  await db.service("record_agent_heartbeat", f.eventId, "agent-test", null, null);
  await beat(f.eventId, "ready");

  const rows = (
    await db.admin.query("select count(*)::int as n from public.agent_heartbeats where event_id = $1", [f.eventId])
  ).rows[0];
  expect(rows.n).toBe(1);
});

test.describe("droits", () => {
  test("un invité ne peut ni envoyer un état ni lire le détail", async () => {
    const f = await db.seed();

    for (const sql of [
      "select public.record_agent_heartbeat($1, 'x', null, null, 'ready', null)",
      "select public.get_printer_detail($1)",
    ]) {
      await expect(
        db.as("authenticated", f.userId, (client) => client.query(sql, [f.eventId]))
      ).rejects.toThrow(/permission denied/);
    }
  });

  test("un invité ne voit pas l'état d'un autre événement", async () => {
    const mine = await db.seed();
    const other = await db.seed();
    await beat(other.eventId, "ready");

    const otherStatus = await db.as("authenticated", mine.userId, async (client) => {
      const { rows } = await client.query("select public.get_printer_status($1) as online", [other.eventId]);
      return rows[0].online as boolean;
    });
    expect(otherStatus).toBe(false);
  });
});
