export interface PrintOptions {
  copies: number;
}

export type PrintResult = { ok: true } | { ok: false; reason: string };

/**
 * The printer's own state (SCRUM-26), sent with each sign of life:
 * - ready: present, no error;
 * - unplugged: not seen by the computer;
 * - stopped: paused or refusing jobs in the computer's print system;
 * - error: an error reported by the driver, with a sentence for the team;
 * - unknown: could not be read. Printing is not blocked.
 */
export type PrinterStateCode = "ready" | "unplugged" | "stopped" | "error" | "unknown";

export interface PrinterState {
  state: PrinterStateCode;
  /** A short sentence for the team, in French ("Plus de papier"). */
  reason?: string;
}

/** Whether a job may be sent: an unknown state does not block printing. */
export function canPrint(state: PrinterState): boolean {
  return state.state === "ready" || state.state === "unknown";
}

/**
 * The only contact point with a printer: the simulator, or the real hardware
 * through the computer's print system (CupsPrinter, SCRUM-26).
 */
export interface Printer {
  print(image: Buffer, options: PrintOptions): Promise<PrintResult>;
  status(): Promise<PrinterState>;
}

export interface SimulatedPrinterOptions {
  delayMs: number;
  outcome: "success" | "failure";
  /** The state it reports (SCRUM-26): ready unless a test says otherwise. */
  state?: PrinterState;
}

export class SimulatedPrinter implements Printer {
  constructor(private readonly options: SimulatedPrinterOptions) {}

  async print(): Promise<PrintResult> {
    await new Promise((resolve) => setTimeout(resolve, this.options.delayMs));
    return this.options.outcome === "success"
      ? { ok: true }
      : { ok: false, reason: "Échec simulé de l'imprimante" };
  }

  async status(): Promise<PrinterState> {
    return this.options.state ?? { state: "ready" };
  }
}
