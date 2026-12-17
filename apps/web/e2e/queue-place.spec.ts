import { test, expect, Page } from "@playwright/test";
import type { PrintJobStatus } from "../lib/print/job-status";
import { json, mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { takePhoto } from "./support/camera";

// SCRUM-95 — after "Imprimer": "Votre photo est la 3e", live, and the queue in one tap.

const URL = "/e/jeton-de-test";
const POLL_MS = 5_000;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T14:00:00Z") });
});

/**
 * The guest's requests and the queue. Change `status` and `ahead` to move the
 * request along; `fail` cuts the network.
 */
async function printPhoto(page: Page, initial: { ahead: number | null }) {
  await mockGuestBackend(page);
  await mockPhotoBackend(page);
  const state = {
    photoId: "",
    status: "PENDING" as PrintJobStatus,
    ahead: initial.ahead,
    fail: false,
  };
  const row = () => ({
    id: "job-1",
    photo_id: state.photoId,
    status: state.status,
    created_at: "2026-11-06T13:59:00.000Z",
    authorized_at: null,
  });
  await page.route("**/rest/v1/print_jobs?**", (route) => {
    if (state.fail) return route.abort("internetdisconnected");
    return json(route, state.photoId ? [row()] : []);
  });
  await page.route("**/rest/v1/rpc/guest_queue_positions", (route) => {
    if (state.fail) return route.abort("internetdisconnected");
    return json(
      route,
      state.status === "PENDING" && state.ahead !== null
        ? [{ photo_id: state.photoId, ahead: state.ahead }]
        : []
    );
  });
  await page.route("**/rest/v1/photos?**", (route) => json(route, []));
  await page.route("**/rest/v1/rpc/create_print_job", (route) => {
    state.photoId = route.request().postDataJSON().p_photo_id;
    return json(route, { result: "created", job_id: "job-1" });
  });

  await page.goto(URL);
  await page.getByRole("button", { name: "Prendre une photo" }).waitFor();
  await takePhoto(page, PNG);
  await expect(page.getByRole("img", { name: "Votre photo" })).toBeVisible();
  await page.getByRole("button", { name: "Imprimer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "C'est parti pour l'impression !" })).toBeVisible();
  return state;
}

const place = (page: Page) => page.getByTestId("queue-place");

/**
 * Scenario: Place dans la file après « Imprimer »
 *   Given 2 demandes en attente avant la mienne
 *   When je lance l'impression de ma photo
 *   Then je vois en grand « Votre photo est la 3e » et « 2 photos avant la vôtre »
 *
 * Scenario: Statut de l'imprimante
 *   Then le statut de l'imprimante est visible
 */
test("après « Imprimer » : « Votre photo est la 3e », l'imprimante visible", async ({ page }) => {
  await printPhoto(page, { ahead: 2 });

  await expect(place(page)).toContainText("Votre photo est la");
  await expect(page.getByTestId("queue-place-number")).toHaveText("3e");
  await expect(place(page)).toContainText("dans la file d'attente");
  await expect(place(page)).toContainText("2 photos avant la vôtre");
  await expect(place(page)).toHaveAccessibleName(/Votre photo est la 3e dans la file d'attente/);
  await expect(page.getByTestId("printer-status")).toBeVisible();
});

/**
 * Scenario: Mise à jour en direct
 *   Given je suis sur l'écran de suivi, 3e dans la file
 *   When une demande avant la mienne est imprimée
 *   Then l'écran affiche « 2e » sans que je touche à rien
 *
 * Scenario: Les états suivants
 *   When ma demande devient la prochaine, puis part à l'impression, puis est prête
 *   Then je vois « C'est la prochaine ! », puis « En cours d'impression… », puis « Prête ! Venez la récupérer »
 */
test("la place se met à jour seule, puis les états suivants", async ({ page }) => {
  const state = await printPhoto(page, { ahead: 2 });
  await expect(page.getByTestId("queue-place-number")).toHaveText("3e");

  state.ahead = 1;
  await page.clock.runFor(POLL_MS);
  await expect(page.getByTestId("queue-place-number")).toHaveText("2e");
  await expect(place(page)).toContainText("1 photo avant la vôtre");

  state.ahead = 0;
  await page.clock.runFor(POLL_MS);
  await expect(place(page)).toHaveText("C'est la prochaine !");

  state.status = "PRINTING";
  await page.clock.runFor(POLL_MS);
  await expect(place(page)).toHaveText("En cours d'impression…");

  state.status = "DONE";
  await page.clock.runFor(POLL_MS);
  await expect(place(page)).toContainText("Prête !");
  await expect(place(page)).toContainText("Venez la récupérer");
});

/**
 * Scenario: Aller à la file d'attente
 *   When je touche « Voir la file d'attente »
 *   Then j'arrive sur « Vos tirages »
 *   And la carte de ma photo montre la même place, mise à jour au même rythme
 */
test("« Voir la file d'attente » ouvre « Vos tirages », avec la même place", async ({ page }) => {
  const state = await printPhoto(page, { ahead: 2 });
  // "Vos tirages" reads the photo through the album.
  await page.route("**/rest/v1/photos?**", (route) =>
    json(route, [
      {
        id: state.photoId,
        storage_path: `x/${state.photoId}.jpg`,
        thumb_path: null,
        is_published: false,
        created_at: "2026-11-06T13:59:00.000Z",
      },
    ])
  );
  await expect(page.getByTestId("queue-place-number")).toHaveText("3e");

  await page.getByRole("button", { name: "Voir la file d'attente" }).click();

  await expect(page.getByRole("heading", { name: "Vos tirages" })).toBeVisible();
  const card = page.getByTestId("print-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("img", { name: "3e dans la file" })).toBeVisible();
  await expect(card).toContainText("2 photos avant la vôtre");

  state.ahead = 1;
  await page.clock.runFor(POLL_MS);
  await expect(card.getByRole("img", { name: "2e dans la file" })).toBeVisible();
});

test("« Retour à l'accueil » reste là, en lien", async ({ page }) => {
  await printPhoto(page, { ahead: 2 });
  await page.getByRole("button", { name: "Retour à l'accueil" }).click();
  await expect(page.getByRole("button", { name: "Prendre une photo" })).toBeVisible();
});

/**
 * Scenario: Réseau perdu
 *   Given la place ne peut pas être lue
 *   Then aucun chiffre n'est affiché
 *   And je vois le dernier état connu et que la page se mettra à jour toute seule
 */
test("place illisible : aucun chiffre, et le réseau coupé est dit", async ({ page }) => {
  const state = await printPhoto(page, { ahead: null });
  await expect(page.getByTestId("my-prints")).toContainText("En attente de validation par l'équipe");
  await expect(place(page)).toHaveCount(0);

  state.fail = true;
  // The client retries a failed read for a few seconds before giving up.
  await page.clock.runFor(POLL_MS * 4);
  await expect(page.getByTestId("my-prints")).toContainText("Connexion perdue", { timeout: 15_000 });
  await expect(page.getByTestId("queue-place-number")).toHaveCount(0);
});

test("impressions en pause : la place reste, avec un mot", async ({ page }) => {
  await printPhoto(page, { ahead: 2 });
  await expect(page.getByTestId("queue-place-number")).toHaveText("3e");

  // The team pauses printing after the request.
  await page.route("**/rest/v1/rpc/get_print_availability", (route) => json(route, "paused"));
  await page.clock.runFor(POLL_MS);
  await expect(page.getByTestId("queue-place-number")).toHaveText("3e");
  await expect(place(page)).toContainText("Les impressions reprennent bientôt");
});
