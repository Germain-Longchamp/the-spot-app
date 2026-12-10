import { execFile } from "child_process";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import type { PrinterState, Printer, PrintOptions, PrintResult } from "./printer";

/**
 * The real printer, through the computer's print system (CUPS), as decided by
 * Germain on 2026-11-12: lp to send, lpstat / lpoptions / lpinfo to follow.
 * The same commands exist on a Raspberry Pi, so nothing here is Mac-only.
 *
 * Tested on the DNP DS620 with the DNP driver 5.2.7 on 2026-12-07: page size
 * "dnp6x4" with fit-to-page prints the portrait page the right way up.
 */

/** Runs a command and returns its output. Rejects on failure or timeout. */
export type CommandRunner = (command: string, args: string[], timeoutMs: number) => Promise<string>;

/** English and stable output, whatever the computer's language. */
export const runCommand: CommandRunner = (command, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: timeoutMs, env: { ...process.env, LANG: "C", LC_ALL: "C" } },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    );
  });

export interface CupsPrinterOptions {
  /** The printer's name in CUPS, as `lpstat -p` shows it. */
  name: string;
  /** The driver's paper size for a 10 × 15 print. */
  pageSize: string;
  run?: CommandRunner;
  /** Each command; a stuck lpstat must never hold the sign of life. */
  commandTimeoutMs?: number;
  /** How often a sent job is checked. */
  pollMs?: number;
  /** Longest wait for one print (about 11 seconds on the DS620). */
  printTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Where the page is written before lp reads it. */
  tempDir?: () => Promise<string>;
}

/**
 * IPP printer-state-reasons that stop the printer, with what the team reads.
 * Reasons ending in -report or -warning are information only.
 */
const REASONS: [RegExp, string][] = [
  [/^media-(empty|needed)/, "Plus de papier"],
  [/^media-jam/, "Papier coincé"],
  [/^(marker-supply|toner|ink)-(empty|low)/, "Ruban épuisé"],
  [/^(cover|door|interlock|input-tray)-open/, "Trappe ouverte"],
  [/^(input-tray|media)-missing/, "Bac à papier absent"],
  [/^(offline|shutdown|stopped)/, "Imprimante éteinte ou hors ligne"],
];

/** The team's sentence for one reason, or null when it is not an error. */
export function reasonText(reason: string): string | null {
  if (reason === "none" || /-(report|warning)$/.test(reason)) return null;
  for (const [pattern, text] of REASONS) {
    if (pattern.test(reason)) return text;
  }
  return reason.endsWith("-error") || reason === "paused" ? "Erreur signalée par l'imprimante" : null;
}

/** "key=value key2=value2" from `lpoptions -p`, values may be quoted. */
export function parseOptions(output: string): Map<string, string> {
  const options = new Map<string, string>();
  const pattern = /([\w-]+)=('([^']*)'|"([^"]*)"|(\S*))/g;
  for (const match of Array.from(output.matchAll(pattern))) {
    options.set(match[1], match[3] ?? match[4] ?? match[5] ?? "");
  }
  return options;
}

/**
 * The state from the printer's CUPS attributes, and whether its USB device is
 * seen. printer-state: 3 idle, 4 processing, 5 stopped.
 */
export function stateFrom(options: Map<string, string>, usbDevices: string | null): PrinterState {
  const uri = options.get("device-uri") ?? "";
  if (usbDevices !== null && uri.startsWith("usb://") && !usbDevices.includes(uri)) {
    return { state: "unplugged", reason: "Imprimante débranchée ou éteinte" };
  }

  const reasons = (options.get("printer-state-reasons") ?? "none").split(",");
  const errors = reasons.map(reasonText).filter((text): text is string => text !== null);
  if (errors.length) return { state: "error", reason: errors[0] };

  if (options.get("printer-state") === "5" || options.get("printer-is-accepting-jobs") === "false") {
    return { state: "stopped", reason: "Imprimante en pause sur l'ordinateur" };
  }
  if (!options.has("printer-state")) return { state: "unknown" };
  return { state: "ready" };
}

/** "request id is DS620-12 (1 file(s))" → "DS620-12". */
export function jobIdFrom(output: string, printer: string): string | null {
  const escaped = printer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return output.match(new RegExp(`(${escaped}-\\d+)`))?.[1] ?? null;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class CupsPrinter implements Printer {
  private readonly run: CommandRunner;
  private readonly timeout: number;

  constructor(private readonly options: CupsPrinterOptions) {
    this.run = options.run ?? runCommand;
    this.timeout = options.commandTimeoutMs ?? 5000;
  }

  async status(): Promise<PrinterState> {
    let attributes: Map<string, string>;
    try {
      attributes = parseOptions(await this.run("lpoptions", ["-p", this.options.name], this.timeout));
    } catch {
      return { state: "unknown", reason: "État de l'imprimante illisible" };
    }
    // Not seen on the bus: unplugged or switched off, the computer cannot tell
    // them apart (tested on the DS620, 2026-12-07). A failed listing says
    // nothing, so it is ignored. Door, paper and ribbon errors only show while
    // printing: follow() reads them then.
    let usb: string | null;
    try {
      usb = await this.run("lpinfo", ["--include-schemes", "usb", "-v"], this.timeout);
    } catch {
      usb = null;
    }
    return stateFrom(attributes, usb);
  }

  /**
   * Sends one page and waits until the print system has finished with it.
   * When the printer stops on an error, the job is cancelled in CUPS: it must
   * not come out later on its own, after the team has asked for it again.
   */
  async print(image: Buffer, _options: PrintOptions): Promise<PrintResult> {
    const before = await this.status();
    if (before.state !== "ready" && before.state !== "unknown") {
      return { ok: false, reason: before.reason ?? "Imprimante indisponible" };
    }

    const dir = await (this.options.tempDir ?? (() => mkdtemp(join(tmpdir(), "the-spot-"))))();
    const file = join(dir, "page.jpg");
    try {
      await writeFile(file, image);
      let jobId: string | null;
      try {
        const sent = await this.run(
          "lp",
          [
            "-d", this.options.name,
            "-n", "1",
            "-o", `PageSize=${this.options.pageSize}`,
            "-o", "fit-to-page",
            // Never let the driver print again on its own after an error:
            // only the team's « Réessayer » starts a print again (SCRUM-76).
            "-o", "PrintRetry=False",
            file,
          ],
          this.timeout * 2
        );
        jobId = jobIdFrom(sent, this.options.name);
      } catch {
        return { ok: false, reason: "L'ordinateur n'a pas pu envoyer la photo à l'imprimante" };
      }
      if (!jobId) {
        return { ok: false, reason: "L'ordinateur n'a pas pu envoyer la photo à l'imprimante" };
      }
      return await this.follow(jobId);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async follow(jobId: string): Promise<PrintResult> {
    const sleep = this.options.sleep ?? wait;
    const pollMs = this.options.pollMs ?? 1000;
    const deadline = Date.now() + (this.options.printTimeoutMs ?? 120_000);

    while (Date.now() < deadline) {
      await sleep(pollMs);
      let pending: string;
      try {
        pending = await this.run("lpstat", ["-W", "not-completed", "-o", this.options.name], this.timeout);
      } catch {
        continue;
      }
      if (!pending.split("\n").some((line) => line.startsWith(`${jobId} `))) {
        return { ok: true };
      }
      const now = await this.status();
      if (now.state === "error" || now.state === "unplugged" || now.state === "stopped") {
        await this.cancel(jobId);
        return { ok: false, reason: now.reason ?? "Imprimante indisponible" };
      }
    }
    await this.cancel(jobId);
    return { ok: false, reason: "L'imprimante n'a pas répondu à temps" };
  }

  private async cancel(jobId: string): Promise<void> {
    await this.run("cancel", [jobId], this.timeout).catch(() => undefined);
  }
}
