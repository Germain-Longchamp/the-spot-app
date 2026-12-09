/** An event's figures for the admin (SCRUM-74): numbers and dates only. */
export interface EventOverview {
  photos: number;
  /** Shared in the gallery. */
  published: number;
  guests: number;
  prints: {
    done: number;
    /** Waiting for the team, or printing. */
    waiting: number;
    /** Failed, or stuck without a sign of the print computer. */
    failed: number;
    cancelled: number;
  };
  printLimit: number | null;
  /** Prints left under the limit; null without one. */
  remaining: number | null;
  lastActivity: string | null;
  /** The print computer's last sign of life. */
  agentLastSeen: string | null;
  /** The printer's state the print computer sent (SCRUM-26). */
  printerState: string | null;
  /** As the guests see it: computer alive and printer usable. */
  printerOnline: boolean;
}

/** The printer's state in the team's words. */
export const PRINTER_STATE_TEXT: Record<string, string> = {
  ready: "Prête",
  unplugged: "Débranchée",
  stopped: "Arrêtée",
  error: "En erreur",
  unknown: "État inconnu",
};
