import { test, expect } from "@playwright/test";
import { evaluate, Facts, parsePm2, parsePower, parseSleep, PM2_NAME, render } from "../../print-agent/src/check";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ecosystem = require("../../print-agent/ecosystem.config.cjs") as {
  apps: { name: string; script: string; node_args: string; autorestart: boolean; restart_delay: number; kill_timeout: number }[];
};

/** SCRUM-42: the salon computer keeps the agent running, and says what is wrong. */

const READY: Facts = {
  config: { ok: true, printerName: "Dai_Nippon_Printing_DP_DS620" },
  network: true,
  event: { name: "Salon démo", status: "open" },
  printer: { state: "ready" },
  agentProcess: "online",
  heartbeat: "online",
  sleep: { system: 1, display: 10, disk: 10 },
  keptAwake: true,
  power: "ac",
  autoUpdates: false,
};

const failures = (facts: Partial<Facts>) =>
  evaluate({ ...READY, ...facts }).filter((line) => line.status === "fail");

test.describe("PM2", () => {
  /**
   * Scenario: Plantage de l'agent
   *   Given l'agent s'arrête de façon inattendue
   *   When quelques secondes passent
   *   Then il est relancé automatiquement
   */
  test("l'agent est relancé seul, 2 s après un arrêt, et finit son tirage avant d'être coupé", () => {
    const agent = ecosystem.apps.find((app) => app.name === PM2_NAME)!;
    expect(agent.autorestart).toBe(true);
    expect(agent.restart_delay).toBe(2000);
    expect(agent.kill_timeout).toBeGreaterThanOrEqual(30000);
    expect(agent.script).toBe("dist/index.js");
    expect(agent.node_args).toBe("--env-file=.env");
  });

  test("l'état de l'agent se lit dans la liste de PM2", () => {
    const list = (status: string) => JSON.stringify([{ name: "autre" }, { name: PM2_NAME, pm2_env: { status } }]);
    expect(parsePm2(list("online"))).toBe("online");
    expect(parsePm2(list("errored"))).toBe("stopped");
    expect(parsePm2("[]")).toBe("absent");
    expect(parsePm2("pas du json")).toBe("absent");
  });
});

test.describe("fiche de contrôle", () => {
  /**
   * Scenario: Fiche de contrôle
   *   When l'équipe suit la fiche avant l'ouverture
   *   Then chaque point (réseau, agent, imprimante, papier) est vérifié
   */
  test("tout est prêt : aucun point à corriger, et les points à l'œil sont rappelés", () => {
    const lines = evaluate(READY);
    expect(lines.filter((line) => line.status === "fail" || line.status === "warn")).toEqual([]);
    const text = render(lines);
    for (const point of ["Connexion", "Agent lancé", "Imprimante prête", "Papier et ruban", "signe de vie", "éveillé", "Fenêtre de l'agent"]) {
      expect(text).toContain(point);
    }
  });

  test("chaque problème a sa phrase et ce qu'il faut faire", () => {
    const cases: [Partial<Facts>, string, string][] = [
      [{ network: false }, "Pas de connexion à The Spot", "partage de connexion"],
      [{ printer: { state: "unplugged", reason: "Imprimante débranchée ou éteinte" } }, "Imprimante débranchée ou éteinte", "câble USB"],
      [{ printer: { state: "stopped" } }, "Imprimante en pause sur l'ordinateur", "Reprendre"],
      [{ agentProcess: "absent" }, "Agent pas lancé", "start.sh"],
      [{ agentProcess: "stopped" }, "Agent arrêté", "start.sh"],
      [{ agentProcess: "no-pm2" }, "PM2 n'est pas installé", "install-mac.sh"],
      [{ heartbeat: "offline" }, "Aucun signe de vie", "pm2 logs"],
      [{ keptAwake: false, sleep: { system: 1, display: 10, disk: 0 } }, "le Mac après 1 min, l'écran après 10 min", "start.sh"],
      [{ power: "battery" }, "Mac sur batterie", "chargeur"],
      [{ event: { name: "Salon démo", status: "closed" } }, "fermé", "rouvrir"],
      [{ event: "missing" }, "Événement introuvable", "choisir l'événement"],
      [{ config: { ok: true, printerName: null } }, "simulation", "PRINTER_NAME"],
    ];
    for (const [facts, label, fix] of cases) {
      const [line, ...rest] = failures(facts);
      expect(rest, label).toEqual([]);
      expect(line.label).toContain(label);
      expect(line.fix).toContain(fix);
    }
  });

  test("réglages absents : on le dit, sans tester le reste en aveugle", () => {
    const lines = evaluate({
      ...READY,
      config: { ok: false, problem: "SUPABASE_URL manquante" },
      network: null,
      event: null,
      printer: null,
      heartbeat: null,
    });
    expect(lines[0]).toMatchObject({ status: "fail", label: expect.stringContaining("SUPABASE_URL") });
    expect(render(lines)).not.toContain("Connexion");
  });

  /** Cas limite : mise à jour système en plein salon. */
  test("mises à jour automatiques : signalées, sans bloquer", () => {
    const [line] = evaluate({ ...READY, autoUpdates: true }).filter((l) => l.status === "warn");
    expect(line.label).toContain("redémarrer seul");
    expect(failures({ autoUpdates: true })).toEqual([]);
  });

  test("état de l'imprimante inconnu : signalé, sans bloquer", () => {
    expect(failures({ printer: { state: "unknown" } })).toEqual([]);
  });
});

test.describe("lecture des réglages du Mac", () => {
  // What `pmset -g custom` printed on Germain's Mac, 2026-12-07.
  const PMSET = `Battery Power:
 displaysleep         10
 sleep                1
 disksleep            10
AC Power:
 lidwake              1
 displaysleep         10
 womp                 1
 sleep                1 (sleep prevented by caffeinate)
 disksleep            10
`;

  test("veille réglée à jamais sur le Mac : correct même sans la commande", () => {
    expect(failures({ keptAwake: false, sleep: { system: 0, display: 0, disk: 0 } })).toEqual([]);
  });

  test("la veille sur secteur est lue dans la bonne section", () => {
    expect(parseSleep(PMSET)).toEqual({ system: 1, display: 10, disk: 10 });
    expect(parseSleep(PMSET.replace(/AC Power:[\s\S]*/, "AC Power:\n sleep 0\n displaysleep 0\n disksleep 0\n"))).toEqual({
      system: 0,
      display: 0,
      disk: 0,
    });
    expect(parseSleep("rien")).toBeNull();
  });

  test("secteur ou batterie", () => {
    expect(parsePower("Now drawing from 'AC Power'\n -InternalBattery-0 99%")).toBe("ac");
    expect(parsePower("Now drawing from 'Battery Power'")).toBe("battery");
    expect(parsePower("")).toBeNull();
  });
});
