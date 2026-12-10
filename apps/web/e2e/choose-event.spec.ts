import { test, expect } from "@playwright/test";
import { readFileSync } from "fs";
import { join } from "path";
import {
  ChooserDeps,
  chooseEvent,
  CodeMatch,
  dateText,
  EventChoice,
  offeredIndex,
  readAnswer,
} from "../../print-agent/src/choose-event";

/** SCRUM-76: which event this computer prints, chosen when start.sh launches. */

const SALON: EventChoice = { id: "id-salon", name: "Salon démo", eventDate: "2027-01-15", shortCode: "BQYJ8M" };
const MARIAGE: EventChoice = { id: "id-jm", name: "Jean et Michelle", eventDate: "2027-06-12", shortCode: "MARI23" };
const OPEN = [MARIAGE, SALON];

function deps(options: {
  open?: EventChoice[] | "offline";
  byCode?: CodeMatch[] | "offline";
  answers?: string[] | null;
}) {
  const said: string[] = [];
  const asked: string[] = [];
  const answers = options.answers === undefined ? [] : options.answers;
  const d: ChooserDeps = {
    async listOpen() {
      if (options.open === "offline") throw new Error("fetch failed");
      return options.open ?? OPEN;
    },
    async findByCode() {
      if (options.byCode === "offline") throw new Error("fetch failed");
      return options.byCode ?? [];
    },
    ask:
      answers === null
        ? null
        : async (question) => {
            asked.push(question);
            const next = answers.shift();
            if (next === undefined) throw new Error("no more answers");
            return next;
          },
    say: (line) => said.push(line),
  };
  return { d, said, asked };
}

const none = { code: null, last: null, fromEnv: null };

/**
 * Scenario: Choisir l'événement au lancement
 *   Given deux événements ouverts « Salon démo » et « Jean et Michelle »
 *   When je lance start.sh et je choisis « Jean et Michelle »
 *   Then l'agent imprime les tirages de « Jean et Michelle »
 */
test("liste numérotée des événements ouverts, choix par numéro", async () => {
  const { d, said } = deps({ answers: ["1"] });
  const outcome = await chooseEvent(d, none);
  expect(outcome).toEqual({ kind: "chosen", event: MARIAGE });
  const list = said.join("\n");
  expect(list).toContain("Quel événement imprimer sur cet ordinateur ?");
  expect(list).toContain(" 1. Jean et Michelle · 12 juin 2027 · MARI23");
  expect(list).toContain(" 2. Salon démo · 15 janv. 2027 · BQYJ8M");
});

/**
 * Scenario: Entrée garde le choix proposé
 *   Given « Jean et Michelle » a été imprimé lors du dernier lancement
 *   When j'appuie sur Entrée
 *   Then « Jean et Michelle » est choisi
 */
test("Entrée garde le dernier événement imprimé ici, sinon celui du .env", async () => {
  const last = { id: MARIAGE.id, name: MARIAGE.name };
  const a = deps({ answers: [""] });
  expect(await chooseEvent(a.d, { code: null, last, fromEnv: SALON.id })).toEqual({ kind: "chosen", event: MARIAGE });
  expect(a.said.join("\n")).toContain("Jean et Michelle · 12 juin 2027 · MARI23  ← proposé");
  expect(a.asked[0]).toContain("Entrée : celui proposé");

  const b = deps({ answers: [""] });
  expect(await chooseEvent(b.d, { code: null, last: null, fromEnv: SALON.id })).toEqual({ kind: "chosen", event: SALON });

  // The last one has been closed since: .env's is offered.
  expect(offeredIndex(OPEN, "ferme-depuis", SALON.id)).toBe(1);
  expect(offeredIndex(OPEN, null, null)).toBeNull();
  expect(offeredIndex([SALON], null, null)).toBe(0);
});

test("saisie invalide : la question est reposée", async () => {
  const { d, said } = deps({ answers: ["", "abc", "9", "2"] });
  expect(await chooseEvent(d, none)).toEqual({ kind: "chosen", event: SALON });
  expect(said.filter((line) => line === "Tapez un numéro entre 1 et 2.")).toHaveLength(3);
  expect(readAnswer(" 1 ", OPEN, null)).toEqual(MARIAGE);
  expect(readAnswer("0", OPEN, 1)).toBeNull();
});

/**
 * Scenario: Événement passé en argument
 *   When je lance start.sh MARI23
 *   Then l'événement de code court MARI23 est choisi sans question
 */
test("code court passé en argument : choisi sans question", async () => {
  const { d, asked } = deps({ byCode: [{ ...MARIAGE, open: true }] });
  expect(await chooseEvent(d, { ...none, code: "mari23" })).toEqual({ kind: "chosen", event: MARIAGE });
  expect(asked).toEqual([]);
});

/**
 * Scenario: Événement fermé ou inconnu
 *   Then un message clair l'explique et l'impression ne démarre pas
 */
test("code fermé ou inconnu : message clair, arrêt", async () => {
  const closed = await chooseEvent(deps({ byCode: [{ ...MARIAGE, open: false }] }).d, { ...none, code: "MARI23" });
  expect(closed).toEqual({ kind: "stop", message: expect.stringContaining("« Jean et Michelle » (MARI23) est fermé") });
  const unknown = await chooseEvent(deps({ byCode: [] }).d, { ...none, code: "ZZZZZZ" });
  expect(unknown).toEqual({ kind: "stop", message: "Aucun événement n'a le code ZZZZZZ. Vérifiez le code court dans l'admin." });
});

test("aucun événement ouvert : on le dit, arrêt", async () => {
  expect(await chooseEvent(deps({ open: [] }).d, none)).toEqual({
    kind: "stop",
    message: "Aucun événement ouvert : ouvrez-en un dans l'admin, puis relancez.",
  });
});

test("pas de réseau : on propose de garder le dernier événement", async () => {
  const last = { id: MARIAGE.id, name: MARIAGE.name };
  const kept = deps({ open: "offline", answers: [""] });
  const outcome = await chooseEvent(kept.d, { code: null, last, fromEnv: null });
  expect(outcome).toMatchObject({ kind: "chosen", event: { id: MARIAGE.id, name: "Jean et Michelle" } });
  expect(kept.asked[0]).toBe("Garder le dernier événement, « Jean et Michelle » ? (O/n) ");

  const refused = await chooseEvent(deps({ open: "offline", answers: ["n"] }).d, { code: null, last, fromEnv: null });
  expect(refused).toMatchObject({ kind: "stop", message: expect.stringContaining("Pas de connexion") });
  const never = await chooseEvent(deps({ open: "offline" }).d, none);
  expect(never).toMatchObject({ kind: "stop", message: expect.stringContaining("Pas de connexion") });
});

test("sans terminal pour répondre : le choix proposé, sinon arrêt", async () => {
  const last = { id: SALON.id, name: SALON.name };
  expect(await chooseEvent(deps({ answers: null }).d, { code: null, last, fromEnv: null })).toEqual({ kind: "chosen", event: SALON });
  expect(await chooseEvent(deps({ answers: null }).d, none)).toMatchObject({ kind: "stop", message: expect.stringContaining("start.sh CODE") });
});

test("dates en clair", () => {
  expect(dateText("2027-01-05")).toBe("5 janv. 2027");
  expect(dateText(null)).toBe("sans date");
});

test("start.sh passe l'événement choisi à la fiche de contrôle et à PM2, sans réécrire .env", () => {
  const script = readFileSync(join(__dirname, "../../../scripts/salon/start.sh"), "utf8");
  expect(script).toContain('dist/choose-event.js "$@" --out "$CHOICE"');
  expect(script).toContain("export EVENT_ID");
  expect(script).toContain("pm2 start ecosystem.config.cjs --update-env");
  expect(script.indexOf("export EVENT_ID")).toBeLessThan(script.indexOf("dist/check.js"));
  expect(script).not.toMatch(/>\s*\.env/);

  const path = require.resolve("../../print-agent/ecosystem.config.cjs");
  const saved = process.env.EVENT_ID;
  try {
    process.env.EVENT_ID = MARIAGE.id;
    delete require.cache[path];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ecosystem = require(path) as { apps: { env?: Record<string, string> }[] };
    expect(ecosystem.apps[0].env).toEqual({ EVENT_ID: MARIAGE.id });
  } finally {
    if (saved === undefined) delete process.env.EVENT_ID;
    else process.env.EVENT_ID = saved;
    delete require.cache[path];
  }
});
