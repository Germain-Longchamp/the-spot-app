export type PrintJobStatus =
  | "PENDING"
  | "PRINTING"
  | "DONE"
  | "STUCK"
  | "FAILED"
  | "CANCELLED";

const guestLabels: Record<PrintJobStatus, string> = {
  PENDING: "En attente de validation par l'équipe",
  PRINTING: "Impression en cours",
  DONE: "Votre photo est prête, à récupérer près de l'imprimante",
  STUCK: "Un souci est survenu, rendez-vous auprès de l'équipe",
  FAILED: "Un souci est survenu, rendez-vous auprès de l'équipe",
  CANCELLED: "Votre demande a été annulée par l'équipe",
};

/**
 * A waiting request that already has its green light: given by the team, or
 * at once with automatic printing (SCRUM-71). No mention of a validation.
 */
export const QUEUED_LABEL = "Dans la file d'impression";

/** The only text a guest may see about a job: never the raw status. */
export function guestStatusLabel(status: PrintJobStatus, authorized = false): string {
  if (status === "PENDING" && authorized) return QUEUED_LABEL;
  return guestLabels[status];
}
