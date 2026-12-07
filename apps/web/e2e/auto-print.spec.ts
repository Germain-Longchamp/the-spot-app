import { test, expect, Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { badgeOf } from "../lib/guest/print-badge";
import { waitingText } from "../lib/guest/album";
import { autoPrintMessage, runOperatorAction } from "../lib/operator/actions";
import { operatorStatusLabel, PanelJob } from "../lib/operator/panel";
import { guestStatusLabel } from "../lib/print/job-status";

/** SCRUM-71: validation of each print, or automatic printing (screens). */

const mode = (page: Page) => page.getByRole("radiogroup", { name: "Mode d'impression" });
const jobs = (page: Page) => page.getByTestId("job");

test.describe("panneau opérateur", () => {
  /**
   * Scenario: Un nouvel événement démarre en manuel
   *   When l'opérateur ouvre son panneau
   *   Then le mode affiché est « Validation de chaque tirage »
   */
  test("le mode actuel est visible, validation par défaut", async ({ page }) => {
    await page.goto("/dev/operator-panel");

    await expect(mode(page).getByRole("radio", { name: "Validation de chaque tirage" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await expect(mode(page).getByRole("radio", { name: "Impression automatique" })).toHaveAttribute(
      "aria-checked",
      "false"
    );
    await expect(page.getByTestId("auto-print-help")).toHaveText("Chaque demande attend que vous la lanciez.");
    await expect(page.getByText("Impression automatique : les photos partent sans validation.")).toHaveCount(0);
  });

  test("passer en automatique : l'équipe est prévenue que les photos ne sont pas vues", async ({ page }) => {
    await page.goto("/dev/operator-panel");

    await mode(page).getByRole("radio", { name: "Impression automatique" }).click();

    await expect(page.getByRole("status")).toContainText("auto_print true");
    await expect(mode(page).getByRole("radio", { name: "Impression automatique" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await expect(page.getByTestId("auto-print-help")).toContainText("sans être vues par l'équipe");
    // Stays in the header, whatever the view.
    await page.getByRole("tab", { name: "Paramètres" }).click();
    await expect(page.getByText("Impression automatique : les photos partent sans validation.")).toBeVisible();
  });

  test("toucher le mode déjà choisi n'envoie rien", async ({ page }) => {
    await page.goto("/dev/operator-panel?auto");

    await mode(page).getByRole("radio", { name: "Impression automatique" }).click();

    await expect(page.getByText("Action de test")).toHaveCount(0);
  });

  test("en automatique : plus de bouton Lancer, l'annulation reste possible", async ({ page }) => {
    await page.goto("/dev/operator-panel?auto");
    const queue = page.getByRole("region", { name: "File d'attente" });

    await expect(queue.getByRole("button", { name: "Lancer" })).toHaveCount(0);
    await expect(queue.getByTestId("job").first()).toContainText("Lancement en cours");
    await expect(queue.getByTestId("job").nth(1)).toContainText("Validée, partira à son tour");
    await expect(queue.getByRole("button", { name: "Annuler" })).toHaveCount(2);
  });

  test("le panneau tient sur un téléphone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/dev/operator-panel?auto");

    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(360);
    await expect(jobs(page).first()).toBeVisible();
  });
});

test.describe("action du serveur", () => {
  const clientAnswering = (data: unknown) => {
    const calls: { fn: string; args: unknown }[] = [];
    const client = {
      rpc: async (fn: string, args: unknown) => {
        calls.push({ fn, args });
        return { data, error: null };
      },
    };
    return { client: client as unknown as SupabaseClient, calls };
  };

  test("le changement de mode appelle set_auto_print pour l'événement du lien", async () => {
    const { client, calls } = clientAnswering({ result: "applied", authorized: 2 });

    const message = await runOperatorAction(client, "e1", { type: "auto_print", enabled: true });

    expect(calls).toEqual([{ fn: "set_auto_print", args: { p_event_id: "e1", p_enabled: true } }]);
    expect(message).toBe(
      "Impression automatique : les tirages partent sans validation. Les 2 demandes en attente partent à l'impression."
    );
  });

  test("les messages disent ce qui se passe, sans jargon", () => {
    expect(autoPrintMessage(true, 0)).toBe("Impression automatique : les tirages partent sans validation.");
    expect(autoPrintMessage(true, 1)).toContain("La demande en attente part à l'impression.");
    expect(autoPrintMessage(false, 0)).toBe(
      "Validation de chaque tirage : les nouvelles demandes attendent votre feu vert."
    );
  });

  test("un échec garde un message clair", async () => {
    const { client } = clientAnswering({ result: "not_found" });

    expect(await runOperatorAction(client, "e1", { type: "auto_print", enabled: false })).toBe(
      "Cette demande est introuvable."
    );
  });
});

test.describe("textes", () => {
  const job = (authorized: boolean): PanelJob => ({
    id: "j",
    status: "PENDING",
    authorized,
    createdAt: "2026-12-07T10:00:00.000Z",
    lastError: null,
    photoUrl: null,
  });

  test("côté opérateur : seule la première demande validée est en lancement", () => {
    expect(operatorStatusLabel(job(false), 1)).toBe("En attente");
    expect(operatorStatusLabel(job(true), 1)).toBe("Lancement en cours");
    expect(operatorStatusLabel(job(true), 3)).toBe("Validée, partira à son tour");
    expect(operatorStatusLabel(job(true))).toBe("Lancement en cours");
  });

  /**
   * Scenario: Impression automatique
   *   Then l'invité voit sa place dans la file, sans « En attente de validation »
   */
  test("côté invité : une demande validée est dans la file, sans validation", () => {
    expect(guestStatusLabel("PENDING", true)).toBe("Dans la file d'impression");
    expect(guestStatusLabel("PENDING")).toBe("En attente de validation par l'équipe");
    expect(waitingText({ ahead: 2, authorized: true })).toBe("2 photos avant la vôtre");
    expect(waitingText({ ahead: null, authorized: true })).toBe("Dans la file d'impression");
    expect(waitingText({ ahead: null, authorized: false })).toBe("En attente de validation par l'équipe");
    expect(badgeOf({ status: "PENDING", authorized: true }).text).toBe("Dans la file");
    expect(badgeOf({ status: "PENDING", authorized: false }).text).toBe("En attente de validation");
    expect(badgeOf({ status: "DONE", authorized: true }).text).toBe("Prête à récupérer");
  });

  test("aucun texte invité ne montre de statut brut", () => {
    for (const text of [
      guestStatusLabel("PENDING", true),
      waitingText({ ahead: null, authorized: true }),
      badgeOf({ status: "PENDING", authorized: true }).text,
    ]) {
      expect(text).not.toMatch(/PENDING|PRINTING|STUCK|authorized/);
    }
  });
});
