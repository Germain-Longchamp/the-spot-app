import { test, expect } from "@playwright/test";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { allowedEmails, isAdmin } from "../lib/admin/allowed";
import { createEvent, resetOperatorLink } from "../lib/admin/events";
import { hashOperatorToken } from "../lib/operator/access";

const KEY = "4b1d7f9e-2c3a-4e5f-8a6b-7c8d9e0f1a2b";

test.describe("accès", () => {
  /**
   * Scenario: Accès refusé
   *   When une personne non connectée ouvre /admin
   *   Then l'accès est refusé
   */
  test("non connecté : formulaire de connexion, aucune donnée d'événement", async ({ page }) => {
    const response = await page.goto("/admin");

    expect(response!.headers()["x-robots-tag"]).toContain("noindex");
    expect(response!.headers()["cache-control"]).toContain("no-store");
    expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page.getByRole("heading", { name: "Espace admin" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByTestId("event-row")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("/e/");
  });

  /**
   * SCRUM-74 — Scenario: Réservé aux admins
   *   When elle ouvre /admin/evenements ou la fiche d'un événement
   *   Then l'accès est refusé côté serveur, et aucune donnée n'est renvoyée
   */
  for (const path of [
    "/admin/evenements?q=salon",
    "/admin/evenements/11111111-1111-4111-8111-111111111111/vue-d-ensemble",
    "/admin/evenements/11111111-1111-4111-8111-111111111111/donnees",
  ]) {
    test(`non connecté sur ${path.split("?")[0]} : connexion, rien d'autre`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response!.headers()["cache-control"]).toContain("no-store");
      await expect(page.getByLabel("Email")).toBeVisible();
      const html = await response!.text();
      for (const leak of ["event-row", "stat-photos", "Vue d'ensemble", "/e/", "Événement introuvable"]) {
        expect(html, leak).not.toContain(leak);
      }
    });
  }

  test("mauvais mot de passe : message clair, sans dire si l'email existe", async ({ page }) => {
    await page.route("**/auth/v1/token?grant_type=password", (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "invalid_credentials", message: "Invalid login credentials" }),
      })
    );
    await page.goto("/admin");

    await page.getByLabel("Email").fill("quelquun@example.com");
    await page.getByLabel("Mot de passe").fill("pas-le-bon");
    await page.getByRole("button", { name: "Se connecter" }).click();

    await expect(
      page.getByRole("alert").filter({ hasText: "Email ou mot de passe incorrect." })
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Invalid login");
  });

  const user = (extra: Partial<User>): User =>
    ({
      id: "u1",
      email: "glongchamp8@gmail.com",
      email_confirmed_at: "2026-11-11T10:00:00Z",
      is_anonymous: false,
      ...extra,
    }) as User;
  const allowed = allowedEmails(" GLongchamp8@gmail.com , alisonmedici@gmail.com,");

  test("la liste ADMIN_EMAILS est lue sans espaces ni majuscules", () => {
    expect(allowed).toEqual(["glongchamp8@gmail.com", "alisonmedici@gmail.com"]);
    expect(allowedEmails("")).toEqual([]);
  });

  test("seul un email confirmé et autorisé ouvre l'espace admin", () => {
    expect(isAdmin(user({}), allowed)).toBe(true);
    expect(isAdmin(user({ email: "GLONGCHAMP8@gmail.com" }), allowed)).toBe(true);
    // A guest's anonymous session, an unconfirmed or unknown email: refused.
    expect(isAdmin(user({ is_anonymous: true }), allowed)).toBe(false);
    expect(isAdmin(user({ email: undefined }), allowed)).toBe(false);
    expect(isAdmin(user({ email_confirmed_at: undefined }), allowed)).toBe(false);
    expect(isAdmin(user({ email: "intrus@example.com" }), allowed)).toBe(false);
    expect(isAdmin(null, allowed)).toBe(false);
    // An empty list lets nobody in.
    expect(isAdmin(user({}), [])).toBe(false);
  });
});

test.describe("serveur", () => {
  function fakeClient(answers: { result: string; event_id?: string }[]) {
    const calls: Record<string, unknown>[] = [];
    const client = {
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        calls.push(args);
        return { data: answers.shift(), error: null };
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: {
                id: "e1",
                name: "Mariage Dupont",
                event_date: null,
                status: "open",
                access_token: "jeton",
                short_code: "ABCDEF",
                created_at: "2026-11-11T10:00:00Z",
              },
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;
    return { client, calls };
  }

  test("collision de code : nouveau tirage, transparent", async () => {
    const { client, calls } = fakeClient([
      { result: "collision" },
      { result: "created", event_id: "e1" },
    ]);

    const outcome = await createEvent(client, "admin", { name: "Mariage", date: "", creationKey: KEY });

    expect(outcome.kind).toBe("created");
    expect(calls).toHaveLength(2);
    expect(calls[0].p_short_code).not.toBe(calls[1].p_short_code);
    expect(calls[0].p_creation_key).toBe(calls[1].p_creation_key);
  });

  test("seul le hash du lien opérateur part vers la base", async () => {
    const { client, calls } = fakeClient([{ result: "created", event_id: "e1" }]);

    const outcome = await createEvent(client, "admin", { name: "Mariage", date: "", creationKey: KEY });

    if (outcome.kind !== "created") throw new Error(outcome.kind);
    const token = outcome.operatorPath.replace("/operateur/", "");
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(calls[0].p_operator_token_hash).toBe(hashOperatorToken(token));
    expect(JSON.stringify(calls)).not.toContain(token);
    expect(String(calls[0].p_access_token).length).toBeGreaterThanOrEqual(32);
    expect(calls[0].p_short_code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  test("nom vide ou date invalide : refusé avant la base", async () => {
    const { client, calls } = fakeClient([]);

    expect(await createEvent(client, "a", { name: " ", date: "", creationKey: KEY })).toMatchObject({
      kind: "invalid",
    });
    expect(
      await createEvent(client, "a", { name: "X", date: "2027-13-45", creationKey: KEY })
    ).toMatchObject({ kind: "invalid" });
    expect(calls).toHaveLength(0);
  });

  test("nouveau lien opérateur : hash en base, lien rendu une fois", async () => {
    const { client, calls } = fakeClient([{ result: "applied" }]);

    const outcome = await resetOperatorLink(client, "admin", KEY);

    const token = outcome!.operatorPath.replace("/operateur/", "");
    expect(calls[0]).toMatchObject({ p_event_id: KEY, p_operator_token_hash: hashOperatorToken(token) });
    expect(await resetOperatorLink(fakeClient([]).client, "admin", "pas-un-uuid")).toBeNull();
  });
});
