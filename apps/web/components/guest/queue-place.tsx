import type { ReactNode } from "react";
import { CheckIcon } from "@/components/ui/icons";
import { queueText } from "@/lib/guest/album";
import type { PrintJobStatus } from "@/lib/print/job-status";

/**
 * Where the guest's print stands, in big (SCRUM-95), right after "Imprimer":
 * "Votre photo est la 3e dans la file d'attente", then "C'est la prochaine !",
 * "En cours d'impression…" and "Prête !". The place is the count of waiting
 * requests before it, plus one: the print under way is not counted. No place
 * read, or a problem: nothing here, the steps below say it (no number made up).
 */
export function QueuePlace({
  status,
  ahead,
  paused = false,
}: {
  status: PrintJobStatus;
  /** Waiting requests before this one; null when it could not be read. */
  ahead: number | null;
  /** The team paused printing: the place stays, with a word. */
  paused?: boolean;
}) {
  const pausedLine = paused && status === "PENDING" && (
    <p className="text-sm font-semibold text-muted">Les impressions reprennent bientôt.</p>
  );

  if (status === "PENDING" && ahead !== null && ahead > 0) {
    const place = ahead + 1;
    return (
      <div
        data-testid="queue-place"
        role="status"
        aria-live="polite"
        aria-label={`Votre photo est la ${place}e dans la file d'attente. ${queueText(ahead)}.`}
        className="flex flex-col items-center gap-1 rounded-2xl bg-accent-soft px-4 py-4 text-center"
      >
        <p aria-hidden="true" className="font-semibold">Votre photo est la</p>
        <p aria-hidden="true" data-testid="queue-place-number" className="text-6xl font-extrabold leading-none text-accent">
          {place}
          <sup className="text-2xl font-bold">e</sup>
        </p>
        <p aria-hidden="true" className="font-semibold">dans la file d&apos;attente</p>
        <p aria-hidden="true" className="text-sm text-muted">{queueText(ahead)}</p>
        {pausedLine}
      </div>
    );
  }

  const big = (text: string, tone: string, icon?: ReactNode, detail?: string) => (
    <div
      data-testid="queue-place"
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center gap-1 rounded-2xl px-4 py-4 text-center ${tone}`}
    >
      <p className="inline-flex items-center gap-2 text-2xl font-extrabold">
        {icon}
        {text}
      </p>
      {detail && <p className="text-sm">{detail}</p>}
      {pausedLine}
    </div>
  );

  switch (status) {
    case "PENDING":
      return ahead === 0 ? big("C'est la prochaine !", "bg-accent-soft text-accent") : null;
    case "PRINTING":
      return big("En cours d'impression…", "bg-accent-soft text-accent");
    case "DONE":
      return big(
        "Prête !",
        "bg-success text-surface",
        <CheckIcon size={26} strokeWidth={3} />,
        "Venez la récupérer près de l'imprimante."
      );
    default:
      return null;
  }
}
