import { test, expect } from "@playwright/test";
import {
  CommandRunner,
  CupsPrinter,
  jobIdFrom,
  parseOptions,
  reasonText,
  stateFrom,
} from "../../print-agent/src/cups-printer";
import { loadConfig } from "../../print-agent/src/config";
import { canPrint, PrinterState, SimulatedPrinter } from "../../print-agent/src/printer";
import {
  ClaimedJob,
  JobStore,
  processNextJob,
  readPrinterState,
  runHeartbeat,
  WorkerDeps,
} from "../../print-agent/src/worker";
import { operatorPrinterText } from "../lib/operator/panel";

/** SCRUM-26: the real printer through CUPS, and its state on the screens. */

const NAME = "Dai_Nippon_Printing_DP_DS620";
const URI = "usb://Dai%20Nippon%20Printing/DP-DS620?serial=DB6C68122024";

/** What `lpoptions -p` printed for the DS620 on 2026-12-07, idle and ready. */
const READY_OPTIONS = `copies=1 device-uri=${URI} finishings=3 marker-change-time=0 printer-info='Dai Nippon Printing DP-DS620' printer-is-accepting-jobs=true printer-is-shared=false printer-make-and-model='Dai Nippon Printing DP-DS620, 5.2.7 (build 669_EU) (CUPS)' printer-state=3 printer-state-change-time=1796671558 printer-state-reasons=none printer-type=36892 printer-uri-supported=ipp://localhost/printers/${NAME}`;
const USB_LIST = `direct ${URI}\n`;

const options = (changes: Record<string, string>) => {
  let text = READY_OPTIONS;
  for (const [key, value] of Object.entries(changes)) {
    text = text.replace(new RegExp(`${key}=\\S+`), `${key}=${value}`);
  }
  return text;
};

test.describe("lecture de l'état CUPS", () => {
  test("imprimante branchée, inactive, sans erreur : prête", () => {
    expect(stateFrom(parseOptions(READY_OPTIONS), USB_LIST)).toEqual({ state: "ready" });
  });

  test("les valeurs entre apostrophes sont lues entières", () => {
    expect(parseOptions(READY_OPTIONS).get("printer-info")).toBe("Dai Nippon Printing DP-DS620");
  });

  /**
   * Scenario: Imprimante débranchée, Mac allumé
   *   Given le câble USB de l'imprimante est débranché
   *   Then l'état remonté est « Imprimante débranchée »
   */
  test("absente du bus USB : débranchée", () => {
    expect(stateFrom(parseOptions(READY_OPTIONS), "")).toEqual({
      state: "unplugged",
      reason: "Imprimante débranchée ou éteinte",
    });
  });

  test("liste USB illisible : on ne conclut pas à une imprimante débranchée", () => {
    expect(stateFrom(parseOptions(READY_OPTIONS), null).state).toBe("ready");
  });

  /** Scenario: Papier épuisé. */
  test("les erreurs du pilote donnent une phrase pour l'équipe", () => {
    expect(stateFrom(parseOptions(options({ "printer-state-reasons": "media-empty-error" })), USB_LIST)).toEqual({
      state: "error",
      reason: "Plus de papier",
    });
    expect(reasonText("media-jam-error")).toBe("Papier coincé");
    expect(reasonText("marker-supply-empty-error")).toBe("Ruban épuisé");
    expect(reasonText("door-open-error")).toBe("Trappe ouverte");
    expect(reasonText("offline-report")).toBeNull();
    expect(reasonText("media-low-warning")).toBeNull();
    expect(reasonText("other-error")).toBe("Erreur signalée par l'imprimante");
  });

  test("une information sans erreur ne bloque pas", () => {
    expect(
      stateFrom(parseOptions(options({ "printer-state-reasons": "cups-waiting-for-job-completed" })), USB_LIST)
        .state
    ).toBe("ready");
  });

  test("en pause sur l'ordinateur, ou refusant les travaux : arrêtée", () => {
    expect(stateFrom(parseOptions(options({ "printer-state": "5" })), USB_LIST).state).toBe("stopped");
    expect(
      stateFrom(parseOptions(options({ "printer-is-accepting-jobs": "false" })), USB_LIST).state
    ).toBe("stopped");
  });

  test("l'identifiant du travail se lit en anglais comme en français", () => {
    expect(jobIdFrom(`request id is ${NAME}-12 (1 file(s))`, NAME)).toBe(`${NAME}-12`);
    expect(jobIdFrom(`l’identifiant de la requête est ${NAME}-1 (1 fichier(s))`, NAME)).toBe(`${NAME}-1`);
    expect(jobIdFrom("rien", NAME)).toBeNull();
  });

  test("un état sans aucune donnée est inconnu, et n'empêche pas d'imprimer", () => {
    const state = stateFrom(new Map(), USB_LIST);
    expect(state.state).toBe("unknown");
    expect(canPrint(state)).toBe(true);
    expect(canPrint({ state: "unplugged" })).toBe(false);
  });
});

/** A fake CUPS: answers each command from a script, and remembers the calls. */
function fakeCups(answers: {
  lpoptions?: () => string;
  lpinfo?: () => string;
  lp?: () => string;
  pending?: () => string;
}) {
  const calls: string[] = [];
  const run: CommandRunner = async (command, args) => {
    calls.push([command, ...args].join(" "));
    const answer =
      command === "lpoptions"
        ? answers.lpoptions ?? (() => READY_OPTIONS)
        : command === "lpinfo"
          ? answers.lpinfo ?? (() => USB_LIST)
          : command === "lp"
            ? answers.lp ?? (() => `request id is ${NAME}-7 (1 file(s))`)
            : command === "lpstat"
              ? answers.pending ?? (() => "")
              : () => "";
    return answer();
  };
  const printer = new CupsPrinter({
    name: NAME,
    pageSize: "dnp6x4",
    run,
    sleep: async () => {},
    pollMs: 0,
  });
  return { printer, calls };
}

test.describe("impression par CUPS", () => {
  /**
   * Scenario: Impression réelle
   *   When un job est traité
   *   Then la photo part au format 10 × 15, dans le bon sens
   *   And le job est terminé quand CUPS l'a fini
   */
  test("la page part au format du pilote, puis attend la fin du travail", async () => {
    let checks = 0;
    const { printer, calls } = fakeCups({
      pending: () => (++checks < 3 ? `${NAME}-7 unknown2 113664 Mon Dec 7 20:25:07 2026\n` : ""),
    });

    expect(await printer.print(Buffer.from("page"), { copies: 1 })).toEqual({ ok: true });

    const lp = calls.find((call) => call.startsWith("lp "))!;
    expect(lp).toContain(`-d ${NAME}`);
    expect(lp).toContain("-n 1");
    expect(lp).toContain("PageSize=dnp6x4");
    expect(lp).toContain("fit-to-page");
    // SCRUM-76: the driver never prints again on its own after an error.
    expect(lp).toContain("-o PrintRetry=False");
    expect(calls.filter((call) => call.startsWith("lpstat"))).toHaveLength(3);
    expect(calls.some((call) => call.startsWith("cancel"))).toBe(false);
  });

  test("un autre travail en file ne fait pas attendre le nôtre", async () => {
    const { printer } = fakeCups({ pending: () => `${NAME}-70 unknown2 1 Mon\n` });

    expect(await printer.print(Buffer.from("page"), { copies: 1 })).toEqual({ ok: true });
  });

  /**
   * Scenario: Papier épuisé
   *   Given l'imprimante n'a plus de papier
   *   When un job est traité
   *   Then le job passe en échec avec un motif lisible
   *   And le travail est annulé dans CUPS : il ne sortira pas tout seul plus tard
   */
  test("une erreur pendant le tirage : échec lisible et travail annulé", async () => {
    let reads = 0;
    const { printer, calls } = fakeCups({
      lpoptions: () => (++reads === 1 ? READY_OPTIONS : options({ "printer-state-reasons": "media-empty-error" })),
      pending: () => `${NAME}-7 unknown2 113664 Mon\n`,
    });

    expect(await printer.print(Buffer.from("page"), { copies: 1 })).toEqual({
      ok: false,
      reason: "Plus de papier",
    });
    expect(calls).toContain(`cancel ${NAME}-7`);
  });

  /** Scenario: Imprimante éteinte (ou débranchée) avant l'envoi. */
  test("imprimante absente : rien n'est envoyé, le motif est clair", async () => {
    const { printer, calls } = fakeCups({ lpinfo: () => "" });

    expect(await printer.print(Buffer.from("page"), { copies: 1 })).toEqual({
      ok: false,
      reason: "Imprimante débranchée ou éteinte",
    });
    expect(calls.some((call) => call.startsWith("lp "))).toBe(false);
  });

  test("débranchée pendant le tirage : échec et travail annulé", async () => {
    let listings = 0;
    const { printer, calls } = fakeCups({
      lpinfo: () => (++listings === 1 ? USB_LIST : ""),
      pending: () => `${NAME}-7 unknown2 113664 Mon\n`,
    });

    expect((await printer.print(Buffer.from("page"), { copies: 1 })).ok).toBe(false);
    expect(calls).toContain(`cancel ${NAME}-7`);
  });

  test("envoi refusé par l'ordinateur : échec lisible", async () => {
    const { printer } = fakeCups({
      lp: () => {
        throw new Error("lp: The printer or class does not exist.");
      },
    });

    expect(await printer.print(Buffer.from("page"), { copies: 1 })).toEqual({
      ok: false,
      reason: "L'ordinateur n'a pas pu envoyer la photo à l'imprimante",
    });
  });

  test("travail jamais terminé : annulé, et l'équipe le sait", async () => {
    const printer = new CupsPrinter({
      name: NAME,
      pageSize: "dnp6x4",
      run: fakeCups({ pending: () => `${NAME}-7 x\n` }).printer["run"],
      sleep: async () => {},
      pollMs: 0,
      printTimeoutMs: 5,
    });

    expect(await printer.print(Buffer.from("page"), { copies: 1 })).toEqual({
      ok: false,
      reason: "L'imprimante n'a pas répondu à temps",
    });
  });

  test("état illisible : inconnu, sans exception", async () => {
    const { printer } = fakeCups({
      lpoptions: () => {
        throw new Error("timeout");
      },
    });

    expect((await printer.status()).state).toBe("unknown");
  });

  test("PRINTER_NAME choisit la vraie imprimante, au format 10 × 15 par défaut", () => {
    const base = { SUPABASE_URL: "u", SUPABASE_SERVICE_ROLE_KEY: "k", EVENT_ID: "e" };
    expect(loadConfig(base)).toMatchObject({ printerName: null, pageSize: "dnp6x4", pageLandscape: false });
    expect(loadConfig({ ...base, PRINTER_NAME: ` ${NAME} ` }).printerName).toBe(NAME);
  });
});

test.describe("agent", () => {
  const job: ClaimedJob = { jobId: "j1", attempt: 1, storagePath: "e/p.jpg" };

  function deps(state: PrinterState | (() => Promise<PrinterState>)) {
    const claims: string[] = [];
    const beats: PrinterState[] = [];
    const store: JobStore = {
      claim: async () => (claims.push("claim"), job),
      isCurrent: async () => true,
      downloadImage: async () => Buffer.from("x"),
      report: async () => "applied",
      heartbeat: async (_job, printer) => {
        beats.push(printer);
      },
    };
    const printer = new SimulatedPrinter({ delayMs: 0, outcome: "success" });
    let stops = 0;
    const d: WorkerDeps = {
      store,
      printer: {
        print: () => printer.print(),
        status: typeof state === "function" ? state : async () => state,
      },
      log: { info: () => {}, error: () => {} },
      sleep: async () => {},
      printOptions: { copies: 1 },
      compose: async (image) => image,
      activeJob: { current: null },
      shouldStop: () => ++stops > 1,
      downloadAttempts: 1,
      retryDelayMs: 0,
      maxRetryDelayMs: 0,
      statusTimeoutMs: 20,
    };
    return { d, claims, beats };
  }

  test("imprimante hors service : l'agent ne prend aucun job", async () => {
    const { d, claims } = deps({ state: "unplugged", reason: "Imprimante débranchée ou éteinte" });

    expect(await processNextJob(d)).toBe("idle");
    expect(claims).toEqual([]);
  });

  test("imprimante prête ou état inconnu : l'agent prend le job", async () => {
    for (const state of [{ state: "ready" }, { state: "unknown" }] as PrinterState[]) {
      const { d, claims } = deps(state);
      expect(await processNextJob(d)).toBe("done");
      expect(claims).toEqual(["claim"]);
    }
  });

  test("le signal de vie emporte l'état de l'imprimante", async () => {
    const { d, beats } = deps({ state: "error", reason: "Plus de papier" });

    await runHeartbeat(d, 0);

    expect(beats).toEqual([{ state: "error", reason: "Plus de papier" }]);
  });

  /** Cas limite : lpstat bloqué, le signal de vie n'attend pas. */
  test("une lecture d'état trop longue donne « inconnu » sans retenir le signal", async () => {
    const { d } = deps(() => new Promise<PrinterState>(() => {}));

    expect((await readPrinterState(d)).state).toBe("unknown");
  });

  test("une lecture d'état en erreur donne « inconnu »", async () => {
    const { d } = deps(async () => {
      throw new Error("boom");
    });

    expect((await readPrinterState(d)).state).toBe("unknown");
  });
});

test.describe("phrases pour l'équipe", () => {
  /** Scenario: Agent arrêté. */
  test("chaque cause a sa phrase, jamais d'état brut", () => {
    expect(operatorPrinterText(false, { agent: "offline", printer: null, reason: null })).toBe(
      "L'ordinateur d'impression ne répond plus"
    );
    expect(operatorPrinterText(false, { agent: "online", printer: "unplugged", reason: "Imprimante débranchée ou éteinte" })).toBe(
      "Imprimante débranchée ou éteinte"
    );
    expect(operatorPrinterText(false, { agent: "online", printer: "error", reason: "Plus de papier" })).toBe(
      "Plus de papier"
    );
    expect(operatorPrinterText(false, { agent: "online", printer: "stopped", reason: null })).toBe(
      "Imprimante en pause sur l'ordinateur"
    );
    expect(operatorPrinterText(true, { agent: "online", printer: "unknown", reason: null })).toBe(
      "Ordinateur connecté, état de l'imprimante inconnu"
    );
    expect(operatorPrinterText(true, { agent: "online", printer: "ready", reason: null })).toBe(
      "L'imprimante est prête"
    );
    // Detail unread: the panel still says something true.
    expect(operatorPrinterText(true)).toBe("L'imprimante est prête");
    expect(operatorPrinterText(false)).toBe("L'ordinateur d'impression ne répond plus");
  });
});

test.describe("panneau opérateur", () => {
  for (const [query, text] of [
    ["printer=unplugged", "Imprimante débranchée ou éteinte"],
    ["printer=error", "Plus de papier"],
    ["offline", "L'ordinateur d'impression ne répond plus"],
    ["", "L'imprimante est prête"],
  ]) {
    test(`la pastille de l'équipe donne la cause : ${text}`, async ({ page }) => {
      await page.goto(`/dev/operator-panel?${query}`);
      // The « Imprimante » block: its label, the cause, then what to do.
      await expect(page.getByTestId("printer-status")).toContainText(text);
      await expect(page.getByTestId("printer-status-bar")).toHaveText(text);
    });
  }
});
