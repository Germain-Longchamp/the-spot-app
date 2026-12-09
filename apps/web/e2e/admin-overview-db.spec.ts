import { test, expect } from "@playwright/test";
import { randomUUID } from "crypto";
import { TestDb } from "./support/test-db";

// SCRUM-74 — the admin list (search, filter, sort, pages) and an event's
// figures, read in the database by functions for the service role only.

let db: TestDb;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  db = await TestDb.start();
});

test.afterAll(async () => {
  await db?.stop();
});

interface ListAnswer {
  total: number;
  events: {
    id: string;
    name: string;
    event_date: string | null;
    status: string;
    short_code: string;
    photos: number;
    prints: number;
    last_activity: string | null;
    purged_at: string | null;
  }[];
}

const list = (search: string | null, state: string | null, sort: string | null, page = 1, size = 25) =>
  db.service<ListAnswer>("admin_list_events", search, state, sort, page, size);

/** A distinct word in each test's names: the tests share one database. */
const tag = () => `t${randomUUID().slice(0, 8)}`;

async function event(
  name: string,
  options: {
    date?: string | null;
    status?: "open" | "closed";
    code?: string;
    purgeStarted?: boolean;
    purged?: boolean;
    createdAt?: string;
  } = {}
) {
  const id = randomUUID();
  await db.admin.query(
    `insert into public.events
       (id, name, event_date, status, access_token, short_code, purge_started_at, purged_at, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now()))`,
    [
      id,
      name,
      options.date ?? null,
      options.status ?? "open",
      randomUUID() + randomUUID(),
      options.code ?? randomUUID().slice(0, 6).toUpperCase(),
      options.purgeStarted || options.purged ? new Date().toISOString() : null,
      options.purged ? new Date().toISOString() : null,
      options.createdAt ?? null,
    ]
  );
  return id;
}

async function photo(eventId: string, guestId: string, at?: string) {
  const id = await db.seedPhoto(eventId, guestId);
  if (at) await db.admin.query("update public.photos set created_at = $2 where id = $1", [id, at]);
  return id;
}

async function job(eventId: string, guestId: string, photoId: string, status: string, at?: string) {
  await db.admin.query(
    `insert into public.print_jobs (event_id, photo_id, guest_id, status, idempotency_key, created_at)
     values ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now()))`,
    [eventId, photoId, guestId, status, randomUUID(), at ?? null]
  );
}

/**
 * Scenario: Liste des événements
 *   Given 60 événements
 *   Then 25 par page, les plus récents en premier
 *   And chaque ligne porte le nom, la date, l'état, les photos, les tirages, la dernière activité
 */
test("60 événements : 25 par page, les plus récents d'abord, avec leurs chiffres", async () => {
  const t = tag();
  for (let i = 0; i < 60; i++) {
    const day = String((i % 28) + 1).padStart(2, "0");
    const month = String(Math.floor(i / 28) + 1).padStart(2, "0");
    await event(`${t} n°${i}`, { date: `2027-${month}-${day}` });
  }

  const first = await list(t, null, null, 1);
  expect(first.total).toBe(60);
  expect(first.events).toHaveLength(25);
  const dates = first.events.map((e) => e.event_date!);
  expect(dates).toEqual([...dates].sort().reverse());
  expect(first.events[0].event_date).toBe("2027-03-04");

  const third = await list(t, null, null, 3);
  expect(third.events).toHaveLength(10);
  const all = [...first.events, ...(await list(t, null, null, 2)).events, ...third.events];
  expect(new Set(all.map((e) => e.id)).size).toBe(60);
  expect(Object.keys(first.events[0]).sort()).toEqual(
    [
      "created_at",
      "event_date",
      "id",
      "last_activity",
      "name",
      "photos",
      "prints",
      "purge_started_at",
      "purged_at",
      "short_code",
      "status",
    ].sort()
  );
});

test("sans date : après les événements datés, les plus récemment créés d'abord", async () => {
  const t = tag();
  await event(`${t} ancien`, { createdAt: "2026-01-01T00:00:00Z" });
  await event(`${t} récent`, { createdAt: "2026-06-01T00:00:00Z" });
  await event(`${t} daté`, { date: "2027-01-01" });
  const answer = await list(t, null, "date");
  expect(answer.events.map((e) => e.name)).toEqual([`${t} daté`, `${t} récent`, `${t} ancien`]);
});

/**
 * Scenario: Recherche
 *   Given « Mariage Camille et Hugo » de code « MARI23 »
 *   When l'admin tape « camille » ou « MARI23 »
 *   Then seul cet événement est listé
 */
test("recherche par nom, sans tenir compte des majuscules, ou par code court", async () => {
  const t = tag();
  const code = `M${randomUUID().slice(0, 5).toUpperCase()}`;
  const id = await event(`Mariage Camille et Hugo ${t}`, { code });
  await event(`Salon ${t}`);

  for (const search of [`camille et hugo ${t}`, code, code.toLowerCase(), `  ${code} `]) {
    const answer = await list(search, null, null);
    expect(answer.total, search).toBe(1);
    expect(answer.events[0].id).toBe(id);
  }
});

test("les caractères spéciaux de la recherche sont pris à la lettre", async () => {
  const t = tag();
  await event(`${t} 100% fun`);
  await event(`${t} 100 fun`);
  expect((await list(`${t} 100%`, null, null)).total).toBe(1);
  expect((await list(`${t}_`, null, null)).total).toBe(0);
});

/**
 * Scenario: Filtre et tri
 *   Given des événements ouverts, fermés et purgés
 *   When l'admin choisit « Fermés » puis trie par nom
 *   Then seuls les fermés sont listés, par ordre alphabétique
 */
test("filtre par état et tri par nom", async () => {
  const t = tag();
  await event(`${t} Ouvert`);
  await event(`${t} zèbre`, { status: "closed" });
  await event(`${t} Alpha`, { status: "closed" });
  await event(`${t} Milieu`, { status: "closed" });
  await event(`${t} En purge`, { status: "closed", purgeStarted: true });
  await event(`${t} Purgé`, { status: "closed", purged: true });

  const closed = await list(t, "closed", "name");
  expect(closed.events.map((e) => e.name)).toEqual([`${t} Alpha`, `${t} Milieu`, `${t} zèbre`]);
  expect((await list(t, "open", null)).events.map((e) => e.name)).toEqual([`${t} Ouvert`]);
  expect((await list(t, "purging", null)).events.map((e) => e.name)).toEqual([`${t} En purge`]);
  expect((await list(t, "purged", null)).events.map((e) => e.name)).toEqual([`${t} Purgé`]);
  // Unknown state: everything.
  expect((await list(t, "n'importe quoi", null)).total).toBe(6);
});

test("tri par dernière activité : dernière photo ou dernier tirage", async () => {
  const t = tag();
  const quiet = await event(`${t} calme`);
  const byPhoto = await event(`${t} photo`);
  const byPrint = await event(`${t} tirage`);
  const g1 = await db.seedGuest(byPhoto);
  await db.admin.query("update public.photos set created_at = '2026-12-01' where id = $1", [g1.photoId]);
  await photo(byPhoto, g1.guestId, "2026-12-05T10:00:00Z");
  const g2 = await db.seedGuest(byPrint);
  await db.admin.query("update public.photos set created_at = '2026-12-01' where id = $1", [g2.photoId]);
  await job(byPrint, g2.guestId, g2.photoId, "DONE", "2026-12-06T10:00:00Z");

  const answer = await list(t, null, "activity");
  expect(answer.events.map((e) => e.id)).toEqual([byPrint, byPhoto, quiet]);
  expect(answer.events[2].last_activity).toBeNull();
  expect(new Date(answer.events[0].last_activity!).toISOString()).toBe("2026-12-06T10:00:00.000Z");
});

test("compteurs de la liste : photos, et tirages imprimés seulement", async () => {
  const t = tag();
  const id = await event(t);
  const g = await db.seedGuest(id);
  const p2 = await photo(id, g.guestId);
  await job(id, g.guestId, g.photoId, "DONE");
  await job(id, g.guestId, p2, "DONE");
  await job(id, g.guestId, p2, "PENDING");
  await job(id, g.guestId, p2, "CANCELLED");

  const row = (await list(t, null, null)).events[0];
  expect(row.photos).toBe(2);
  expect(row.prints).toBe(2);
});

test("pages hors limites : bornées, jamais d'erreur", async () => {
  const t = tag();
  await event(t);
  expect((await list(t, null, null, 0, 25)).events).toHaveLength(1);
  expect((await list(t, null, null, 99, 25)).events).toEqual([]);
  expect((await list(t, null, null, 1, 100000)).events).toHaveLength(1);
  expect((await list(t, null, null, 1, 0)).events).toHaveLength(1);
});

test("quelques centaines d'événements : la recherche et les pages restent en base", async () => {
  const t = tag();
  await db.admin.query(
    `insert into public.events (name, access_token, short_code, event_date)
     select $1 || ' n°' || i, md5(random()::text) || md5(random()::text), upper(substr(md5(random()::text), 1, 8)),
            date '2027-01-01' + i
     from generate_series(1, 400) i`,
    [t]
  );
  const started = Date.now();
  const page = await list(t, null, "activity", 8, 25);
  expect(page.total).toBe(400);
  expect(page.events).toHaveLength(25);
  expect((await list(`${t} n°399`, null, null)).total).toBe(1);
  expect(Date.now() - started).toBeLessThan(5000);
});

/**
 * Scenario: Chiffres de la vue d'ensemble
 *   Given 12 photos, 8 tirages imprimés, 2 en attente et 1 en échec
 *   Then il lit ces nombres, le nombre d'invités et la dernière activité
 */
test("vue d'ensemble : photos, publiées, tirages par état, invités, reste, dernière activité", async () => {
  const id = await event(tag());
  await db.admin.query("update public.events set print_limit = 20 where id = $1", [id]);
  const a = await db.seedGuest(id);
  const b = await db.seedGuest(id);
  await db.seedGuest(id);
  const photos = [a.photoId, b.photoId];
  for (let i = 0; i < 9; i++) photos.push(await photo(id, a.guestId));
  await db.admin.query("update public.photos set is_published = true where id = any($1)", [photos.slice(0, 5)]);
  for (let i = 0; i < 8; i++) await job(id, a.guestId, photos[2], "DONE");
  for (let i = 0; i < 2; i++) await job(id, a.guestId, photos[2], "PENDING");
  await job(id, a.guestId, photos[2], "FAILED");
  await job(id, a.guestId, photos[2], "CANCELLED");
  await job(id, a.guestId, photos[2], "STUCK", "2027-02-01T12:00:00Z");

  const overview = await db.service<Record<string, unknown>>("admin_event_overview", id);
  expect(overview).toMatchObject({
    photos: 12,
    published: 5,
    guests: 3,
    prints: { DONE: 8, PENDING: 2, PRINTING: 0, STUCK: 1, FAILED: 1, CANCELLED: 1 },
    print_limit: 20,
    remaining: 8,
    agent_last_seen: null,
    printer_state: null,
    printer_online: false,
  });
  expect(new Date(overview.last_activity as string).toISOString()).toBe("2027-02-01T12:00:00.000Z");
});

test("vue d'ensemble : l'ordinateur d'impression et l'imprimante", async () => {
  const id = await event(tag());
  await db.admin.query(
    `insert into public.agent_heartbeats (agent_id, event_id, last_seen_at, printer_state)
     values ('salon', $1, now(), 'error')`,
    [id]
  );
  const overview = await db.service<Record<string, unknown>>("admin_event_overview", id);
  expect(overview.printer_state).toBe("error");
  expect(overview.printer_online).toBe(false);
  expect(overview.agent_last_seen).not.toBeNull();
  expect(overview.remaining).toBeNull();
});

test("vue d'ensemble d'un événement inconnu : rien", async () => {
  expect(await db.service("admin_event_overview", randomUUID())).toBeNull();
});

/**
 * Scenario: Réservé aux admins
 *   Then aucun chiffre ni aucune donnée n'est renvoyé hors du serveur
 */
test("ni un invité ni un compte connecté ne peuvent appeler ces fonctions", async () => {
  const id = await event(tag());
  for (const role of ["anon", "authenticated"] as const) {
    await expect(
      db.as(role, randomUUID(), (c) =>
        c.query("select public.admin_list_events(null, null, null, 1, 25)")
      )
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(role, randomUUID(), (c) => c.query("select public.admin_event_overview($1)", [id]))
    ).rejects.toThrow(/permission denied/);
  }
});
