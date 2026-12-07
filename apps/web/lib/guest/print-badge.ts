import type { AlbumPrint } from "@/lib/guest/album";
import type { PrintJobStatus } from "@/lib/print/job-status";

/** Short labels for the badges; the detail shows the full sentence. */
export const printBadge: Record<PrintJobStatus | "NONE", { text: string; tone: string }> = {
  DONE: { text: "Prête à récupérer", tone: "bg-success text-surface" },
  STUCK: { text: "Un souci : voyez l'équipe", tone: "bg-danger text-surface" },
  FAILED: { text: "Un souci : voyez l'équipe", tone: "bg-danger text-surface" },
  PRINTING: { text: "Impression en cours", tone: "bg-accent text-on-accent" },
  PENDING: { text: "En attente de validation", tone: "bg-brand-soft text-on-brand" },
  CANCELLED: { text: "Annulée", tone: "bg-divider text-foreground" },
  NONE: { text: "Non imprimée", tone: "bg-surface text-foreground border border-border" },
};

/** The badge of a print: a request with its green light is only "in the queue". */
export function badgeOf(print: Pick<AlbumPrint, "status" | "authorized">) {
  if (print.status === "PENDING" && print.authorized) {
    return { text: "Dans la file", tone: printBadge.PENDING.tone };
  }
  return printBadge[print.status];
}

