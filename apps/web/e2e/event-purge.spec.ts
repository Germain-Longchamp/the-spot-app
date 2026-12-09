import { randomUUID } from "crypto";
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { purgeEvent } from "../lib/admin/purge";
import { TestDb } from "./support/test-db";

// SCRUM-35 — An admin purges a closed event: photos, prints, guests and
// settings are deleted for good, after typing the event's name. A bare row is
// left so that the old QR code leads nowhere and the trace survives.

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
  const start = (admin: string, eventId: string, name: string | null) =>
    db.service<{ result: string; paths?: string[] }>("admin_purge_event_start", admin, eventId, name);
  const finish = (admin: string, eventId: string, files = 0) =>
    db.service<{ result: string; report?: Record<string, number> }>(
      "admin_purge_event_finish",
      admin,
      eventId,
      files
    );
  const count = async (table: string, eventId: string) =>
    (await db.admin.query(`select count(*)::int n from public.${table} where event_id = $1`, [eventId])).rows[0]
      .n as number;

  /** A closed event with what a real day leaves behind. */
  async function eventWithData(name = "Mariage Camille et Hugo") {
    const f = await db.seed({ limit: 10 });
    await db.admin.query(
      "update public.events set name = $2, frame_title = 'Camille & Hugo' where id = $1",
      [f.eventId, name]
    );
    await db.admin.query(
      "update public.photos set storage_path = $2, thumb_path = $3 where id = $1",
      [f.photoId, `${f.eventId}/${f.guestId}/${f.photoId}.jpg`, `${f.eventId}/${f.guestId}/${f.photoId}-thumb.jpg`]
    );
    const other = await db.seedGuest(f.eventId);
    // A print that went through the agent: it has a history.
    const { job_id } = await db.createPrintJob(f.userId, f.photoId, randomUUID());
    await db.admin.query("update public.print_jobs set authorized_at = now() where id = $1", [job_id]);
    await db.service("claim_print_job", f.eventId, "agent-test");
    await db.service("transition_print_job", job_id, "DONE", "agent", 1, "agent-test", null);
    await db.createPrintJob(other.userId, other.photoId, randomUUID());
    await db.admin.query(
      "insert into public.agent_heartbeats (event_id, agent_id, last_seen_at) values ($1, 'mac-salon', now())",
      [f.eventId]
    );
    await db.admin.query(
      "insert into public.event_operator_tokens (event_id, token_hash) values ($1, $2)",
      [f.eventId, randomUUID()]
    );
    await db.admin.query(
      "insert into public.app_errors (source, event_id, message) values ('web', $1, 'test')",
      [f.eventId]
    );
    await db.service("set_event_open", f.eventId, false);
    const { rows } = await db.admin.query("select access_token, short_code from public.events where id = $1", [
      f.eventId,
    ]);
    return { ...f, other, name, accessToken: rows[0].access_token as string, shortCode: rows[0].short_code as string };
  }

  /**
   * Scenario: Purge d'un événement clôturé
   *   Given l'événement est clôturé
   *   When l'équipe lance la purge après confirmation
   *   Then toutes ses photos, jobs, identités et réglages sont supprimés
   *   And un compte rendu est produit
   */
  test("tout est supprimé, il ne reste qu'une ligne vide ; compte rendu tracé", async () => {
    const e = await eventWithData();
    const untouched = await eventWithData("Autre événement");
    const admin = await adminUser();

    const started = await start(admin, e.eventId, " Mariage Camille et Hugo ");
    expect(started.result).toBe("started");
    expect(started.paths).toEqual(
      expect.arrayContaining([
        `${e.eventId}/${e.guestId}/${e.photoId}.jpg`,
        `${e.eventId}/${e.guestId}/${e.photoId}-thumb.jpg`,
        "test/photo.jpg",
      ])
    );

    expect(await finish(admin, e.eventId, 3)).toEqual({
      result: "purged",
      report: { photos: 2, prints: 2, guests: 2, files: 3 },
    });

    for (const table of [
      "photos",
      "print_jobs",
      "guests",
      "agent_heartbeats",
      "event_operator_tokens",
      "operator_actions",
      "app_errors",
    ]) {
      expect(await count(table, e.eventId), table).toBe(0);
    }
    const history = await db.admin.query(
      "select count(*)::int n from public.print_job_events pe left join public.print_jobs j on j.id = pe.job_id where j.id is null"
    );
    expect(history.rows[0].n).toBe(0);

    const { rows } = await db.admin.query("select * from public.events where id = $1", [e.eventId]);
    expect(rows[0]).toMatchObject({
      name: "Événement purgé",
      frame_title: null,
      status: "closed",
      gallery_visible: false,
      print_limit: null,
    });
    expect(rows[0].access_token).not.toBe(e.accessToken);
    expect(rows[0].short_code).not.toBe(e.shortCode);
    expect(rows[0].purged_at).not.toBeNull();

    const trace = await db.admin.query(
      "select action, admin_user_id, details from public.admin_actions where event_id = $1",
      [e.eventId]
    );
    expect(trace.rows).toEqual([
      { action: "purge_event", admin_user_id: admin, details: { photos: 2, prints: 2, guests: 2, files: 3 } },
    ]);

    // The other event has kept everything.
    expect(await count("photos", untouched.eventId)).toBe(2);
    expect(await count("guests", untouched.eventId)).toBe(2);
    expect(await count("print_jobs", untouched.eventId)).toBe(2);
  });

  /**
   * Scenario: Événement encore ouvert
   *   Given l'événement est ouvert
   *   When l'équipe tente de lancer la purge
   *   Then elle est refusée avec un message explicite (codé "open", message à l'écran)
   */
  test("événement ouvert : refusé, rien ne change", async () => {
    const e = await eventWithData();
    await db.service("set_event_open", e.eventId, true);

    expect(await start(await adminUser(), e.eventId, e.name)).toEqual({ result: "open" });
    const { rows } = await db.admin.query("select purge_started_at from public.events where id = $1", [e.eventId]);
    expect(rows[0].purge_started_at).toBeNull();
    expect(await finish(await adminUser(), e.eventId)).toEqual({ result: "not_started" });
    expect(await count("photos", e.eventId)).toBe(2);
  });

  /**
   * Scenario: Confirmation manquante
   *   When la confirmation n'est pas fournie
   *   Then rien n'est supprimé
   */
  for (const typed of [null, "", "Mariage Camille", "mariage camille et hugo"]) {
    test(`confirmation ${JSON.stringify(typed)} : rien n'est supprimé`, async () => {
      const e = await eventWithData();
      expect(await start(await adminUser(), e.eventId, typed)).toEqual({ result: "wrong_name" });
      expect(await finish(await adminUser(), e.eventId)).toEqual({ result: "not_started" });
      expect(await count("photos", e.eventId)).toBe(2);
      expect(await count("admin_actions", e.eventId)).toBe(0);
    });
  }

  /**
   * Scenario: Accès après purge
   *   Given l'événement a été purgé
   *   When un invité ouvre l'ancien QR
   *   Then il voit un message neutre et aucune donnée
   */
  test("après purge : l'ancien QR ne mène à rien, l'événement ne se rouvre pas", async () => {
    const e = await eventWithData();
    const admin = await adminUser();
    await start(admin, e.eventId, e.name);
    await finish(admin, e.eventId);

    const guest = await adminUser();
    const join = await db.as("authenticated", guest, (client) =>
      client.query("select public.join_event($1) as r", [e.accessToken])
    );
    expect(join.rows[0].r).toEqual({ result: "invalid" });
    expect(await db.service("set_event_open", e.eventId, true)).toEqual({ result: "not_found" });
    expect(await start(admin, e.eventId, "Événement purgé")).toEqual({ result: "already_purged" });
    expect(await finish(admin, e.eventId)).toEqual({ result: "already_purged" });
  });

  /**
   * Cas limite : purge interrompue en cours de route → reprise possible.
   */
  test("interrompue après le début : on la relance, elle va au bout ; plus de réouverture entre-temps", async () => {
    const e = await eventWithData();
    const admin = await adminUser();
    expect((await start(admin, e.eventId, e.name)).result).toBe("started");
    // The files went, the answer was lost: the operator cannot reopen meanwhile.
    expect(await db.service("set_event_open", e.eventId, true)).toEqual({ result: "not_found" });

    expect((await start(admin, e.eventId, e.name)).result).toBe("started");
    expect((await finish(admin, e.eventId, 0)).result).toBe("purged");
  });

  test("événement inconnu", async () => {
    expect(await start(await adminUser(), randomUUID(), "x")).toEqual({ result: "not_found" });
    expect(await finish(await adminUser(), randomUUID())).toEqual({ result: "not_found" });
  });

  /** Réservée à l'équipe. */
  for (const role of ["anon", "authenticated"] as const) {
    test(`${role} : purge refusée`, async () => {
      const e = await eventWithData();
      for (const sql of [
        "select public.admin_purge_event_start($1, $2, $3)",
        "select public.admin_purge_event_finish($1, $2, 0)",
      ]) {
        const args = sql.includes("$3") ? [e.userId, e.eventId, e.name] : [e.userId, e.eventId];
        await expect(
          db.as(role, role === "anon" ? null : e.userId, (client) => client.query(sql, args))
        ).rejects.toThrow(/permission denied/);
      }
      expect(await count("photos", e.eventId)).toBe(2);
    });
  }
});

test.describe("côté serveur de l'admin", () => {
  const EVENT = "11111111-1111-4111-8111-111111111111";

  /**
   * Storage holds the files of the database, plus one without a row (a
   * photo sent halfway) and a file at the folder's root.
   */
  function fakeClient(options: {
    start?: Record<string, unknown>;
    removeFails?: boolean;
    listFails?: boolean;
  }) {
    const calls: { fn: string; args?: unknown }[] = [];
    const folders: Record<string, { name: string; id: string | null }[]> = {
      [EVENT]: [
        { name: "invite-1", id: null },
        { name: "invite-2", id: null },
        { name: "perdu.jpg", id: "f0" },
      ],
      [`${EVENT}/invite-1`]: [
        { name: "a.jpg", id: "f1" },
        { name: "a-thumb.jpg", id: "f2" },
      ],
      [`${EVENT}/invite-2`]: [{ name: "orpheline.jpg", id: "f3" }],
    };
    const client = {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        if (fn === "admin_purge_event_start") {
          return {
            data: options.start ?? {
              result: "started",
              paths: [`${EVENT}/invite-1/a.jpg`, `${EVENT}/invite-1/a-thumb.jpg`],
            },
            error: null,
          };
        }
        return {
          data: { result: "purged", report: { photos: 1, prints: 1, guests: 2, files: args.p_files } },
          error: null,
        };
      },
      storage: {
        from: () => ({
          list: async (prefix: string) => {
            calls.push({ fn: "list", args: prefix });
            if (options.listFails) return { data: null, error: new Error("réseau") };
            return { data: folders[prefix] ?? [], error: null };
          },
          remove: async (paths: string[]) => {
            calls.push({ fn: "remove", args: [...paths].sort() });
            if (options.removeFails) return { data: null, error: new Error("réseau") };
            return { data: paths.map((name) => ({ name })), error: null };
          },
        }),
      },
    } as unknown as SupabaseClient;
    return { client, calls };
  }

  test("fichiers d'abord (y compris ceux sans enregistrement), puis les lignes ; compte rendu", async () => {
    const { client, calls } = fakeClient({});
    expect(await purgeEvent(client, "admin", EVENT, "Salon démo")).toEqual({
      kind: "purged",
      report: { photos: 1, prints: 1, guests: 2, files: 4 },
    });
    expect(calls[0]).toEqual({
      fn: "admin_purge_event_start",
      args: { p_admin_user_id: "admin", p_event_id: EVENT, p_confirm_name: "Salon démo" },
    });
    expect(calls.find((c) => c.fn === "remove")?.args).toEqual(
      [
        `${EVENT}/invite-1/a-thumb.jpg`,
        `${EVENT}/invite-1/a.jpg`,
        `${EVENT}/invite-2/orpheline.jpg`,
        `${EVENT}/perdu.jpg`,
      ].sort()
    );
    // The rows go last, once the files are gone.
    expect(calls.at(-1)).toEqual({
      fn: "admin_purge_event_finish",
      args: { p_admin_user_id: "admin", p_event_id: EVENT, p_files: 4 },
    });
  });

  for (const refused of ["open", "wrong_name", "already_purged"] as const) {
    test(`refus « ${refused} » : aucun fichier touché`, async () => {
      const { client, calls } = fakeClient({ start: { result: refused } });
      expect(await purgeEvent(client, "admin", EVENT, "x")).toEqual({ kind: refused });
      expect(calls.map((c) => c.fn)).toEqual(["admin_purge_event_start"]);
    });
  }

  /**
   * Cas limite : purge interrompue → les lignes restent, pour reprendre sans
   * laisser de fichiers orphelins.
   */
  test("suppression de fichiers en échec : interrompue, les lignes ne sont pas effacées", async () => {
    const { client, calls } = fakeClient({ removeFails: true });
    expect(await purgeEvent(client, "admin", EVENT, "Salon démo")).toEqual({ kind: "interrupted" });
    expect(calls.map((c) => c.fn)).not.toContain("admin_purge_event_finish");
  });

  test("liste des fichiers en échec : interrompue, rien n'est supprimé", async () => {
    const { client, calls } = fakeClient({ listFails: true });
    expect(await purgeEvent(client, "admin", EVENT, "Salon démo")).toEqual({ kind: "interrupted" });
    expect(calls.map((c) => c.fn)).not.toContain("remove");
    expect(calls.map((c) => c.fn)).not.toContain("admin_purge_event_finish");
  });

  test("identifiant invalide : rien n'est demandé", async () => {
    const { client, calls } = fakeClient({});
    expect(await purgeEvent(client, "admin", "pas-un-uuid", "x")).toEqual({ kind: "error" });
    expect(calls).toHaveLength(0);
  });
});

test.describe("écran de l'admin", () => {
  type Page = import("@playwright/test").Page;
  async function openEvent(page: Page, query = "?evenement=ferme") {
    await page.goto(`${DEV}/evenements/11111111-1111-4111-8111-111111111111/donnees${query}`);
    return page.getByRole("region", { name: "Suppression des données" });
  }

  test("confirmation par le nom, rappel d'export, puis compte rendu", async ({ page }) => {
    const panel = await openEvent(page);
    await panel.getByRole("button", { name: "Supprimer toutes les données…" }).click();
    const dialog = panel.getByRole("alertdialog", { name: "Confirmer la suppression" });
    await expect(dialog).toContainText("Avez-vous exporté les photos ?");

    const confirm = dialog.getByRole("button", { name: "Supprimer définitivement" });
    await expect(confirm).toBeDisabled();
    const input = dialog.getByRole("textbox");
    await input.fill("Salon");
    await expect(confirm).toBeDisabled();
    await input.press("Enter");
    await expect(page.getByTestId("purge-calls")).toHaveText("0");

    await input.fill("Salon démo");
    await confirm.click();
    const report = page.getByTestId("purge-report");
    await expect(report).toContainText("3 photos (5 fichiers), 2 tirages et 2 invités supprimés.");
    await expect(report).toContainText("Son QR code ne mène plus à rien.");
    await expect(page.getByTestId("event-state")).toHaveText("Données supprimées");
    await expect(page.getByRole("region", { name: "Export des photos" })).toHaveCount(0);
    await expect(page.getByTestId("purge-calls")).toHaveText("1");
  });

  test("annuler : rien n'est envoyé", async ({ page }) => {
    const panel = await openEvent(page);
    await panel.getByRole("button", { name: "Supprimer toutes les données…" }).click();
    await panel.getByRole("textbox").fill("Salon démo");
    await panel.getByRole("button", { name: "Annuler" }).click();
    await expect(panel.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByTestId("purge-calls")).toHaveText("0");
  });

  test("événement ouvert : pas de bouton, on explique qu'il faut le fermer", async ({ page }) => {
    const panel = await openEvent(page, "");
    await expect(panel).toContainText("Possible une fois l'événement fermé");
    await expect(panel.getByRole("button")).toHaveCount(0);
  });

  test("rouvert entre-temps : refus explicite", async ({ page }) => {
    const panel = await openEvent(page, "?evenement=ferme&purge=ouvert");
    await panel.getByRole("button", { name: "Supprimer toutes les données…" }).click();
    await panel.getByRole("textbox").fill("Salon démo");
    await panel.getByRole("button", { name: "Supprimer définitivement" }).click();
    await expect(panel.getByRole("alert")).toContainText("L'événement est encore ouvert.");
  });

  test("interrompue : message, puis bouton pour la relancer", async ({ page }) => {
    const panel = await openEvent(page, "?evenement=ferme&purge=interrompue");
    await panel.getByRole("button", { name: "Supprimer toutes les données…" }).click();
    await panel.getByRole("textbox").fill("Salon démo");
    await panel.getByRole("button", { name: "Supprimer définitivement" }).click();
    await expect(panel.getByRole("alert").last()).toContainText("La suppression s'est interrompue");
  });

  test("purge inachevée au chargement : on propose de la relancer", async ({ page }) => {
    const panel = await openEvent(page, "?evenement=purge-inachevee");
    await expect(panel.getByRole("alert")).toContainText("Une suppression a commencé sans se terminer.");
    await expect(panel.getByRole("button", { name: "Relancer la suppression…" })).toBeVisible();
  });

  test("événement déjà purgé : ni QR, ni export, ni réglage", async ({ page }) => {
    await page.goto(`${DEV}/evenements/11111111-1111-4111-8111-111111111111/donnees?evenement=purge`);
    await expect(page.getByTestId("purge-report")).toContainText("supprimées le 20 juillet 2027");
    await expect(page.getByRole("region", { name: "Export des photos" })).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Texte du cadre" })).toHaveCount(0);
    // Read only: no tab, no quick action.
    await expect(page.getByRole("navigation", { name: "Rubriques de l'événement" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Afficher le QR code" })).toHaveCount(0);
  });
});
