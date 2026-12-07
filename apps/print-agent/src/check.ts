import { createClient } from "@supabase/supabase-js";
import { existsSync } from "fs";
import { homedir, userInfo } from "os";
import { join } from "path";
import { loadConfig } from "./config";
import { CupsPrinter, runCommand } from "./cups-printer";
import { PrinterState } from "./printer";

/**
 * Pre-opening check of the salon computer (SCRUM-42): `npm run check`.
 * Reads facts, then turns them into lines a non-developer can act on.
 */

export const PM2_NAME = "the-spot-print-agent";

export type CheckStatus = "ok" | "fail" | "warn" | "manual";

export interface CheckLine {
  status: CheckStatus;
  label: string;
  /** What to do when it is not ok. */
  fix?: string;
}

export interface Facts {
  config: { ok: true; printerName: string | null } | { ok: false; problem: string };
  /** null: not tried (configuration missing). */
  network: boolean | null;
  event: { name: string; status: string } | "missing" | null;
  /** null: simulated printer, nothing to read. */
  printer: PrinterState | null;
  agentProcess: "online" | "stopped" | "absent" | "no-pm2";
  heartbeat: "online" | "offline" | null;
  bootStart: boolean;
  /** Minutes before sleep on mains power; 0 = never. null: unread. */
  sleep: { system: number; display: number; disk: number } | null;
  power: "ac" | "battery" | null;
  autoUpdates: boolean | null;
}

export function evaluate(f: Facts): CheckLine[] {
  const lines: CheckLine[] = [];
  const add = (status: CheckStatus, label: string, fix?: string) =>
    lines.push(fix ? { status, label, fix } : { status, label });

  if (f.config.ok) {
    add("ok", "Réglages de l'agent présents");
    if (f.config.printerName === null) {
      add("fail", "L'agent imprime en simulation", "Ajouter PRINTER_NAME dans apps/print-agent/.env");
    }
  } else {
    add("fail", `Réglages de l'agent incomplets : ${f.config.problem}`, "Copier .env.example vers .env et le remplir");
  }

  if (f.network === false) {
    add("fail", "Pas de connexion à The Spot", "Vérifier le Wi-Fi, ou activer le partage de connexion du téléphone");
  } else if (f.network) {
    add("ok", "Connexion à internet et à The Spot");
  }

  if (f.event === "missing") {
    add("fail", "Événement introuvable", "Vérifier EVENT_ID dans apps/print-agent/.env");
  } else if (f.event) {
    if (f.event.status === "open") add("ok", `Événement « ${f.event.name} » ouvert`);
    else add("fail", `Événement « ${f.event.name} » fermé`, "Le rouvrir depuis l'espace admin");
  }

  if (f.printer) {
    if (f.printer.state === "ready") add("ok", "Imprimante prête");
    else if (f.printer.state === "unknown") {
      add("warn", "État de l'imprimante inconnu", "Vérifier qu'elle est allumée, puis relancer la vérification");
    } else {
      add(
        "fail",
        f.printer.reason ?? (f.printer.state === "stopped" ? "Imprimante en pause sur l'ordinateur" : "Imprimante pas prête"),
        f.printer.state === "stopped"
          ? "Réglages Système → Imprimantes → DS620 → Reprendre"
          : "Vérifier le câble USB et l'interrupteur de l'imprimante"
      );
    }
  }

  switch (f.agentProcess) {
    case "online":
      add("ok", "Agent lancé, relancé seul s'il s'arrête");
      break;
    case "stopped":
      add("fail", "Agent arrêté", `pm2 restart ${PM2_NAME}`);
      break;
    case "absent":
      add("fail", "Agent pas lancé par PM2", "cd apps/print-agent && pm2 start ecosystem.config.cjs && pm2 save");
      break;
    case "no-pm2":
      add("fail", "PM2 n'est pas installé", "Lancer scripts/salon/install-mac.sh");
      break;
  }

  if (f.heartbeat === "online") add("ok", "L'agent donne signe de vie à The Spot");
  else if (f.heartbeat === "offline") {
    add("fail", "Aucun signe de vie de l'agent depuis une minute", `pm2 logs ${PM2_NAME} --lines 20`);
  }

  if (f.bootStart) add("ok", "Agent relancé au démarrage du Mac");
  else add("fail", "Agent pas relancé au démarrage du Mac", "Lancer pm2 startup et taper la commande qu'il affiche");

  if (f.sleep) {
    const asleep = [
      f.sleep.system > 0 && `le Mac après ${f.sleep.system} min`,
      f.sleep.display > 0 && `l'écran après ${f.sleep.display} min`,
      f.sleep.disk > 0 && `le disque après ${f.sleep.disk} min`,
    ].filter(Boolean);
    if (asleep.length === 0) add("ok", "Pas de mise en veille sur secteur");
    else add("fail", `Mise en veille : ${asleep.join(", ")}`, "sudo pmset -c sleep 0 displaysleep 0 disksleep 0");
  }

  if (f.power === "ac") add("ok", "Mac branché sur secteur");
  else if (f.power === "battery") add("fail", "Mac sur batterie", "Brancher le chargeur");

  if (f.autoUpdates === false) add("ok", "Mises à jour automatiques coupées");
  else if (f.autoUpdates) {
    add(
      "warn",
      "Mises à jour automatiques actives : le Mac peut redémarrer seul",
      "Réglages Système → Général → Mise à jour de logiciels → Mises à jour automatiques"
    );
  }

  add("manual", "Papier et ruban en place, une réserve à portée de main");
  add("manual", "Panneau opérateur ouvert à l'écran");
  add("manual", "Partage de connexion du téléphone prêt en secours");
  add("manual", "Écran du Mac laissé ouvert (refermé, il se met en veille)");
  return lines;
}

/** Minutes before sleep on mains power, from `pmset -g custom`. */
export function parseSleep(output: string): Facts["sleep"] {
  const ac = output.split(/^AC Power:/m)[1];
  if (!ac) return null;
  const section = ac.split(/^\S.*:$/m)[0];
  const read = (key: string) => {
    const match = section.match(new RegExp(`^\\s*${key}\\s+(\\d+)`, "m"));
    return match ? Number(match[1]) : null;
  };
  const system = read("sleep");
  const display = read("displaysleep");
  const disk = read("disksleep");
  if (system === null || display === null || disk === null) return null;
  return { system, display, disk };
}

/** Mains or battery, from `pmset -g batt`. */
export function parsePower(output: string): Facts["power"] {
  if (/'AC Power'/.test(output)) return "ac";
  if (/'Battery Power'/.test(output)) return "battery";
  return null;
}

/** The agent's process, from `pm2 jlist`. */
export function parsePm2(output: string): "online" | "stopped" | "absent" {
  try {
    const apps = JSON.parse(output) as { name?: string; pm2_env?: { status?: string } }[];
    const agent = apps.find((app) => app.name === PM2_NAME);
    if (!agent) return "absent";
    return agent.pm2_env?.status === "online" ? "online" : "stopped";
  } catch {
    return "absent";
  }
}

const SYMBOL: Record<CheckStatus, string> = { ok: "✅", fail: "❌", warn: "⚠️ ", manual: "👀" };

export function render(lines: CheckLine[]): string {
  return lines
    .map((line) => `${SYMBOL[line.status]} ${line.label}${line.fix ? `\n     → ${line.fix}` : ""}`)
    .join("\n");
}

async function gather(): Promise<Facts> {
  const quiet = (command: string, args: string[]) => runCommand(command, args, 8000).catch(() => null);

  let config: ReturnType<typeof loadConfig> | null = null;
  let configFact: Facts["config"];
  try {
    config = loadConfig(process.env);
    configFact = { ok: true, printerName: config.printerName };
  } catch (error) {
    configFact = { ok: false, problem: error instanceof Error ? error.message : String(error) };
  }

  let network: boolean | null = null;
  let event: Facts["event"] = null;
  let heartbeat: Facts["heartbeat"] = null;
  if (config) {
    const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { persistSession: false },
    });
    const { data, error } = await client
      .from("events")
      .select("name, status")
      .eq("id", config.eventId)
      .maybeSingle();
    network = !error;
    if (!error) {
      event = data ? { name: data.name as string, status: data.status as string } : "missing";
      const detail = await client.rpc("get_printer_detail", { p_event_id: config.eventId });
      heartbeat = detail.error ? null : (detail.data as { agent: "online" | "offline" }).agent;
    }
  }

  const printer =
    config?.printerName ? await new CupsPrinter({ name: config.printerName, pageSize: config.pageSize }).status() : null;

  const jlist = await quiet("pm2", ["jlist"]);
  const agentProcess = jlist === null ? "no-pm2" : parsePm2(jlist);

  const sleepOutput = await quiet("pmset", ["-g", "custom"]);
  const powerOutput = await quiet("pmset", ["-g", "batt"]);
  const updates = await quiet("defaults", [
    "read",
    "/Library/Preferences/com.apple.SoftwareUpdate",
    "AutomaticallyInstallMacOSUpdates",
  ]);

  return {
    config: configFact,
    network,
    event,
    printer,
    agentProcess,
    heartbeat,
    bootStart: existsSync(join(homedir(), "Library", "LaunchAgents", `pm2.${userInfo().username}.plist`)),
    sleep: sleepOutput === null ? null : parseSleep(sleepOutput),
    power: powerOutput === null ? null : parsePower(powerOutput),
    // Unset means macOS's default: updates on.
    autoUpdates: updates === null ? true : updates.trim() !== "0",
  };
}

if (require.main === module) {
  gather().then((facts) => {
    const lines = evaluate(facts);
    console.log(`Vérification avant l'ouverture — ${new Date().toLocaleString("fr-FR")}\n`);
    console.log(render(lines));
    const failed = lines.filter((line) => line.status === "fail").length;
    console.log(failed === 0 ? "\nTout est prêt." : `\n${failed} point(s) à corriger avant l'ouverture.`);
    process.exitCode = failed === 0 ? 0 : 1;
  });
}
