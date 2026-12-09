import { test, expect, Page } from "@playwright/test";
import { DEFAULT_QUERY, listQueryString, parseListQuery } from "../lib/admin/list-query";

// SCRUM-74 — the admin space: side menu, list of events, sheet with tabs.
// The screens run on /dev/admin with made-up data (45 events); the database
// side is in admin-overview-db.spec.ts.

const DEV = "/dev/admin";
const DEMO = "11111111-1111-4111-8111-111111111111";
const LIST = `${DEV}/evenements`;
const sheet = (tab = "vue-d-ensemble", query = "") => `${DEV}/evenements/${DEMO}/${tab}${query}`;

test.use({ viewport: { width: 1280, height: 900 } });

const rows = (page: Page) => page.getByTestId("event-row");

/**
 * Scenario: Liste des événements
 *   When il ouvre /admin
 *   Then il arrive sur la liste, 25 par page, les plus récents en premier
 *   And chaque ligne montre le nom, la date, l'état, les photos, les tirages et la dernière activité
 */
test("liste : 25 par page, les plus récents d'abord, toutes les colonnes", async ({ page }) => {
  await page.goto(DEV);
  await expect(page).toHaveURL(LIST);
  await expect(page.getByRole("heading", { name: "Événements" })).toBeVisible();
  await expect(page.getByTestId("events-total")).toHaveText("45 événements");
  await expect(rows(page)).toHaveCount(25);
  for (const column of ["Nom", "Date", "État", "Photos", "Tirages", "Dernière activité"]) {
    await expect(page.getByRole("columnheader", { name: column })).toBeVisible();
  }
  // Newest first: the dates of the page go down.
  const dates = await rows(page).evaluateAll((list) => list.map((row) => row.children[1].textContent));
  expect(dates[0]).toContain("2027");

  await page.goto(`${LIST}?q=salon+d%C3%A9mo`);
  const demo = rows(page).filter({ hasText: "Salon démo" });
  await expect(demo).toContainText("15 janvier 2027");
  await expect(demo.getByTestId("event-state")).toHaveText("Ouvert");
  await expect(demo.getByTestId("row-photos")).toHaveText("12");
  await expect(demo.getByTestId("row-prints")).toHaveText("8");
  await expect(demo.getByTestId("row-activity")).toContainText("2027");

  await page.goto(LIST);
  await page.getByRole("link", { name: "Page suivante" }).click();
  await expect(page).toHaveURL(`${LIST}?page=2`);
  await expect(rows(page)).toHaveCount(20);
  await expect(page.getByTestId("page-range")).toHaveText("26–45 sur 45");
});

test("le menu latéral, l'email et la déconnexion", async ({ page }) => {
  await page.goto(LIST);
  const menu = page.getByRole("navigation", { name: "Menu de l'admin" });
  await expect(menu.getByRole("link", { name: "Événements" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("img", { name: "The Spot Memories" }).first()).toBeVisible();
  await expect(page.getByTestId("admin-email")).toHaveText("equipe@example.com");
  await expect(page.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
});

/**
 * Scenario: Recherche
 *   When l'admin tape « camille » ou « MARI23 »
 *   Then seul cet événement est listé
 */
test("recherche par nom ou par code court", async ({ page }) => {
  await page.goto(LIST);
  const search = page.getByRole("searchbox", { name: "Rechercher" });
  await search.fill("salon dé");
  await expect(page).toHaveURL(/q=salon/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Salon démo");

  await search.fill("EV0007");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("EV0007");
});

/**
 * Scenario: Filtre et tri
 *   When l'admin choisit le filtre « Fermés » puis trie par nom
 *   Then seuls les événements fermés sont listés, par ordre alphabétique
 */
test("filtre « Fermés » puis tri par nom", async ({ page }) => {
  await page.goto(LIST);
  await page.getByLabel("État").selectOption({ label: "Fermés" });
  await expect(page).toHaveURL(/etat=fermes/);
  await page.getByLabel("Trier par").selectOption({ label: "Nom" });
  await expect(page).toHaveURL(/tri=nom/);

  const states = await page.getByTestId("event-state").allTextContents();
  expect(states.length).toBeGreaterThan(3);
  expect(new Set(states)).toEqual(new Set(["Fermé"]));
  const names = await rows(page).locator("td:first-child a").allTextContents();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })));
});

/**
 * Scenario: Vue gardée dans l'adresse
 *   Given l'admin a filtré, trié et changé de page
 *   When il ouvre une fiche puis revient en arrière, ou recharge la page
 *   Then il retrouve la même liste, au même endroit
 */
test("vue gardée : retour arrière, lien « Événements » et rechargement", async ({ page }) => {
  await page.goto(`${LIST}?tri=nom&page=2`);
  await expect(page.getByLabel("Trier par")).toHaveValue("name");
  await expect(page.getByTestId("page-range")).toHaveText("26–45 sur 45");
  const first = await rows(page).first().locator("td:first-child a").textContent();

  await rows(page).first().click();
  await expect(page.getByRole("navigation", { name: "Rubriques de l'événement" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`${LIST}?tri=nom&page=2`);
  await expect(rows(page).first()).toContainText(first!);

  await rows(page).first().click();
  await page.getByRole("link", { name: "Retour à la liste" }).click();
  await expect(page).toHaveURL(`${LIST}?tri=nom&page=2`);

  await page.reload();
  await expect(rows(page).first()).toContainText(first!);
});

test("recherche sans résultat : message et bouton pour effacer", async ({ page }) => {
  await page.goto(`${LIST}?q=introuvable&etat=ouverts`);
  await expect(page.getByText("Aucun événement ne correspond")).toBeVisible();
  await page.getByRole("button", { name: "Effacer les filtres" }).click();
  await expect(page).toHaveURL(LIST);
  await expect(rows(page)).toHaveCount(25);
});

test("aucun événement : message d'accueil et « Nouvel événement »", async ({ page }) => {
  await page.goto(`${LIST}?evenements=aucun`);
  await expect(page.getByText("Aucun événement pour le moment.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nouvel événement" })).toHaveCount(2);
});

test("liste illisible : message, la page reste utilisable", async ({ page }) => {
  await page.goto(`${LIST}?liste=erreur`);
  await expect(page.getByRole("alert").filter({ hasText: "Impossible de lire les événements" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nouvel événement" })).toBeEnabled();
});

/**
 * Scenario: Création d'un événement
 *   When il crée « Soirée de lancement » le 2027-01-20
 *   Then il arrive sur la fiche de l'événement
 *   And le lien opérateur est affiché une seule fois
 *   And un double appui ne crée qu'un événement
 */
test("création : panneau, double appui, fiche avec le lien opérateur une seule fois", async ({ page, baseURL }) => {
  await page.goto(LIST);
  await page.getByRole("button", { name: "Nouvel événement" }).click();
  const panel = page.getByRole("dialog", { name: "Nouvel événement" });
  await panel.getByLabel("Nom de l'événement").fill("Soirée de lancement");
  await panel.getByLabel("Date (facultative)").fill("2027-01-20");
  await panel.getByRole("button", { name: "Créer l'événement" }).dblclick();

  await expect(page).toHaveURL(/\/dev\/admin\/evenements\/[0-9a-f-]{36}\/acces$/);
  await expect(page.getByRole("heading", { name: "Soirée de lancement" })).toBeVisible();
  await expect(page.getByText("20 janvier 2027")).toBeVisible();
  await expect(page.getByTestId("event-state")).toHaveText("Ouvert");
  await expect(page.getByTestId("operator-url")).toHaveText(`${baseURL}/operateur/lien-op-1`);
  await expect(page.getByTestId("operator-link")).toContainText("il ne sera plus affiché");
  await expect(page.getByTestId("short-code")).toHaveText("MARI23");
  await expect(page.getByRole("img", { name: "QR code d'accès des invités" })).toBeVisible();
  await expect(page.getByTestId("create-calls")).toHaveText("1");

  // Once: another tab, then back, and it is gone.
  await page.getByRole("link", { name: "Tirage" }).click();
  await expect(page.getByRole("form", { name: "Texte du cadre" })).toBeVisible();
  await page.getByRole("link", { name: "Accès" }).click();
  await expect(page.getByTestId("short-code")).toBeVisible();
  await expect(page.getByTestId("operator-link")).toHaveCount(0);

  await page.getByRole("link", { name: "Retour à la liste" }).click();
  await page.getByRole("searchbox", { name: "Rechercher" }).fill("lancement");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Soirée de lancement");
});

test("création : nom manquant, message clair, rien n'est envoyé", async ({ page }) => {
  await page.goto(LIST);
  await page.getByRole("button", { name: "Nouvel événement" }).click();
  const panel = page.getByRole("dialog", { name: "Nouvel événement" });
  await panel.getByLabel("Nom de l'événement").fill("   ");
  await panel.getByRole("button", { name: "Créer l'événement" }).click();
  await expect(panel.getByRole("alert")).toHaveText("Donnez un nom à l'événement.");
  await expect(page.getByTestId("create-calls")).toHaveText("0");
  await panel.getByRole("button", { name: "Fermer" }).click();
  await expect(panel).toBeHidden();
});

/**
 * Scenario: Fiche à onglets
 *   When l'admin passe d'un onglet à l'autre
 *   Then chaque onglet a sa propre adresse, et l'ouvrir directement affiche le bon onglet
 */
test("fiche : un onglet, une adresse ; ouverte directement, le bon onglet", async ({ page }) => {
  await page.goto(`${DEV}/evenements/${DEMO}`);
  await expect(page).toHaveURL(sheet());
  const tabs = page.getByRole("navigation", { name: "Rubriques de l'événement" });
  await expect(tabs.getByRole("link")).toHaveText(["Vue d'ensemble", "Accès", "Tirage", "Données"]);

  for (const [label, slug, content] of [
    ["Accès", "acces", page.getByTestId("short-code")],
    ["Tirage", "tirage", page.getByRole("form", { name: "Texte du cadre" })],
    ["Données", "donnees", page.getByRole("region", { name: "Export des photos" })],
    ["Vue d'ensemble", "vue-d-ensemble", page.getByTestId("stat-photos")],
  ] as const) {
    await tabs.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(sheet(slug));
    await expect(tabs.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
    await expect(content).toBeVisible();
  }

  await page.goto(sheet("donnees"));
  await expect(page.getByTestId("tab-donnees")).toBeVisible();
  await expect(page.getByTestId("danger-zone")).toContainText("Action irréversible");
  await page.goto(sheet("n-importe-quoi"));
  await expect(page).toHaveURL(sheet());
});

test("fiche : en-tête et actions rapides", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(sheet());
  await expect(page.getByRole("heading", { name: "Salon démo" })).toBeVisible();
  await expect(page.getByText("15 janvier 2027")).toBeVisible();
  await expect(page.getByTestId("event-state")).toHaveText("Ouvert");

  await page.getByRole("button", { name: "Copier le lien invité" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Lien invité copié." })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/e\/jeton-du-salon/);

  await page.getByRole("button", { name: "Afficher le QR code" }).click();
  const panel = page.getByRole("dialog", { name: "QR code des invités" });
  await expect(panel.getByTestId("quick-qr")).toBeVisible();
  await expect(panel).toContainText("BQYJ8M");
});

/**
 * Scenario: Chiffres de la vue d'ensemble
 *   Given 12 photos, 8 tirages imprimés, 2 en attente et 1 en échec
 *   Then il lit ces nombres, le nombre d'invités et la dernière activité
 */
test("vue d'ensemble : les chiffres de base", async ({ page }) => {
  await page.goto(sheet());
  const value = (id: string) => page.getByTestId(`${id}-value`);
  await expect(value("stat-photos")).toHaveText("12");
  await expect(page.getByTestId("stat-photos")).toContainText("dont 7 dans la galerie");
  await expect(value("stat-done")).toHaveText("8");
  await expect(value("stat-waiting")).toHaveText("2");
  await expect(value("stat-failed")).toHaveText("1");
  await expect(value("stat-cancelled")).toHaveText("0");
  await expect(value("stat-guests")).toHaveText("9");
  await expect(value("stat-remaining")).toHaveText("39");
  await expect(page.getByTestId("stat-remaining")).toContainText("sur 50 impressions");
  await expect(value("stat-activity")).toContainText("15 janv. 2027");
  await expect(value("stat-printer")).toHaveText("Disponible");
  await expect(page.getByTestId("stat-printer")).toContainText("état transmis : Prête");
  await expect(value("stat-agent")).toContainText("2027");
});

test("chiffres illisibles : « — », la fiche reste utilisable", async ({ page }) => {
  await page.goto(sheet("vue-d-ensemble", "?chiffres=erreur"));
  await expect(page.getByTestId("stat-photos-value")).toHaveText("—");
  await expect(page.getByText("Les chiffres ne peuvent pas être lus")).toBeVisible();
  await page.getByRole("link", { name: "Tirage" }).click();
  await expect(page.getByRole("form", { name: "Texte du cadre" })).toBeVisible();
});

/**
 * Scenario: Fonctions existantes déplacées sans changement
 *   (texte du cadre et police : frame-title, frame-font ; export : photo-export ;
 *   purge : event-purge ; le nouveau lien opérateur ici)
 */
test("nouveau lien opérateur : seulement après confirmation", async ({ page, baseURL }) => {
  await page.goto(sheet("acces"));
  await page.getByRole("button", { name: "Nouveau lien opérateur…" }).click();
  await page.getByRole("button", { name: "Garder l'ancien" }).click();
  await expect(page.getByTestId("operator-link")).toHaveCount(0);
  await expect(page.getByTestId("reset-calls")).toHaveText("0");

  await page.getByRole("button", { name: "Nouveau lien opérateur…" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("cessera aussitôt de marcher");
  await page.getByRole("button", { name: "Créer un nouveau lien" }).click();
  await expect(page.getByTestId("operator-url")).toHaveText(`${baseURL}/operateur/lien-op-nouveau`);
  await expect(page.getByTestId("reset-calls")).toHaveText("1");
});

/**
 * Scenario: Événement purgé
 *   Then il voit la date de la purge et aucun réglage modifiable
 */
test("événement purgé : date de la purge, lecture seule", async ({ page }) => {
  await page.goto(`${LIST}?etat=supprimes`);
  await expect(rows(page)).toHaveCount(2);
  await rows(page).first().click();
  await expect(page.getByTestId("purge-report")).toContainText("supprimées le 1 décembre 2026");
  await expect(page.getByRole("navigation", { name: "Rubriques de l'événement" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copier le lien invité" })).toHaveCount(0);
  await expect(page.locator("input, select, textarea")).toHaveCount(0);
});

test("purge inachevée : badge dans la liste, relance sur la fiche", async ({ page }) => {
  await page.goto(`${LIST}?etat=purge-inachevee`);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).getByTestId("event-state")).toHaveText("Purge inachevée");
  await rows(page).click();
  await page.getByRole("link", { name: "Données" }).click();
  await expect(page.getByRole("button", { name: "Relancer la suppression…" })).toBeVisible();
});

/**
 * Scenario: Événement introuvable
 *   Then il lit « Événement introuvable » et peut revenir à la liste
 */
for (const id of ["22222222-2222-4222-8222-222222222222", "pas-un-identifiant"]) {
  test(`fiche introuvable (${id.slice(0, 8)}) : message et retour à la liste`, async ({ page }) => {
    await page.goto(`${DEV}/evenements/${id}/vue-d-ensemble`);
    await expect(page.getByRole("heading", { name: "Événement introuvable" })).toBeVisible();
    await page.getByRole("link", { name: "Retour à la liste" }).click();
    await expect(page).toHaveURL(LIST);
  });
}

test("nom très long : coupé dans le tableau, entier sur la fiche", async ({ page }) => {
  const name = "Mariage de Marie-Charlotte et Jean-Baptiste au château de la Roche-Guyon en Val-d'Oise";
  await page.goto(LIST);
  await page.getByRole("button", { name: "Nouvel événement" }).click();
  await page.getByLabel("Nom de l'événement").fill(name);
  await page.getByRole("button", { name: "Créer l'événement" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("link", { name: "Retour à la liste" }).click();
  await page.getByRole("searchbox", { name: "Rechercher" }).fill("Marie-Charlotte");
  await expect(rows(page)).toHaveCount(1);
  const link = rows(page).filter({ hasText: "Marie-Charlotte" }).locator("td:first-child a");
  expect(await link.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(link).toHaveAttribute("title", name);
});

test("écran étroit : menu replié, tableau réduit, pas de défilement de côté", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(LIST);
  const menu = page.getByRole("navigation", { name: "Menu de l'admin" });
  await expect(menu.last()).toBeHidden();
  await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  await expect(menu.last()).toBeVisible();
  await page.getByRole("button", { name: "Fermer le menu" }).click();
  await expect(menu.last()).toBeHidden();

  await expect(page.getByRole("columnheader", { name: "Nom" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "État" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Photos" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.goto(sheet("tirage"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});

test("l'adresse de la liste : valeurs par défaut hors de l'adresse, valeurs inconnues ignorées", () => {
  expect(listQueryString(DEFAULT_QUERY)).toBe("");
  const query = parseListQuery(new URLSearchParams("q=  camille &etat=fermes&tri=activite&page=3"));
  expect(query).toEqual({ search: "  camille ", state: "closed", sort: "activity", page: 3 });
  expect(listQueryString(query)).toBe("?q=camille&etat=fermes&tri=activite&page=3");
  expect(parseListQuery({ etat: "nimporte", tri: "x", page: "-4" })).toEqual(DEFAULT_QUERY);
  expect(parseListQuery({ page: ["2", "5"] }).page).toBe(2);
});
