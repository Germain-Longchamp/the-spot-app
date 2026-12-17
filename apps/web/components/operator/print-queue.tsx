"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { OperatorAction } from "@/lib/operator/actions";
import { operatorStatusLabel, PanelJob, PanelSnapshot } from "@/lib/operator/panel";

const time = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
});

interface Props {
  snapshot: PanelSnapshot;
  disabled: boolean;
  onAction: (action: OperatorAction) => void;
}

/**
 * The print queue, grouped by what the team has to do (SCRUM-93): problems
 * first, framed in red, then the print under way, the prints to make in order
 * of arrival with one « Imprimer » each, and the history folded. The jobs come
 * already sorted (sortJobs): grouping keeps that order.
 */
export function PrintQueue({ snapshot, disabled, onAction }: Props) {
  const of = (...statuses: PanelJob["status"][]) =>
    snapshot.jobs.filter((job) => statuses.includes(job.status));
  const problems = of("STUCK", "FAILED");
  const printing = of("PRINTING");
  const queue = of("PENDING");
  const history = of("DONE", "CANCELLED");
  const active = problems.length + printing.length + queue.length;
  const row = (job: PanelJob, position?: number) => (
    <JobRow
      key={job.id}
      job={job}
      position={position}
      disabled={disabled}
      onAction={onAction}
    />
  );

  return (
    <>
      {active === 0 && (
        <div className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface px-4 py-10 text-center">
          <p className="font-semibold">Aucune demande d&apos;impression pour le moment.</p>
          <p className="text-sm text-muted">Les nouvelles demandes apparaissent ici toutes seules.</p>
        </div>
      )}

      {problems.length > 0 && (
        <Section title="À vérifier" count={problems.length} hint="Ces tirages ne sont pas sortis." alert>
          {problems.map((job) => row(job))}
        </Section>
      )}

      {printing.length > 0 && (
        <Section title="En impression" count={printing.length}>
          {printing.map((job) => row(job))}
        </Section>
      )}

      {queue.length > 0 && (
        <Section
          title="À imprimer"
          count={queue.length}
          hint={
            snapshot.autoPrint
              ? "Impression automatique : les tirages partent seuls, dans l'ordre d'arrivée."
              : "Dans l'ordre d'arrivée. Regardez la photo et le texte, puis imprimez."
          }
        >
          {queue.map((job, index) => row(job, index + 1))}
        </Section>
      )}

      {history.length > 0 && (
        <details className="group rounded-xl border border-border bg-surface p-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-bold">
            <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">
              ›
            </span>
            Historique · {history.length} {history.length > 1 ? "tirages" : "tirage"}
          </summary>
          <ul className="mt-3 flex flex-col divide-y divide-divider">
            {history.map((job) => row(job))}
          </ul>
        </details>
      )}
    </>
  );
}

function Section({
  title,
  count,
  hint,
  alert = false,
  children,
}: {
  title: string;
  count: number;
  hint?: string;
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-3 rounded-xl bg-surface p-4 ${
        alert ? "border-2 border-danger" : "border border-border"
      }`}
    >
      <div className="flex flex-col gap-0.5">
        <h2 className={`text-lg font-bold ${alert ? "text-danger" : ""}`}>
          {title} · {count}
        </h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      <ul className="flex flex-col divide-y divide-divider">{children}</ul>
    </section>
  );
}

function JobRow({
  job,
  position,
  disabled,
  onAction,
}: {
  job: PanelJob;
  /** Place in the queue, 1 for the next one to print. */
  position?: number;
  disabled: boolean;
  onAction: (action: OperatorAction) => void;
}) {
  const canStart = job.status === "PENDING" && !job.authorized;
  const canRetry = job.status === "STUCK" || job.status === "FAILED";
  // A request with its green light can still be cancelled until it starts.
  const canCancel = job.status === "PENDING" || canRetry;
  const past = job.status === "DONE" || job.status === "CANCELLED";

  return (
    <li
      data-testid="job"
      className={`flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0 ${past ? "opacity-80" : ""}`}
    >
      {position !== undefined && (
        <span
          aria-label={`Position ${position}`}
          className={`w-7 shrink-0 text-center text-2xl font-bold ${
            position === 1 ? "text-accent" : "text-muted"
          }`}
        >
          {position}
        </span>
      )}

      {job.photoUrl ? (
        // Signed URLs expire within minutes: there is nothing to optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={job.photoUrl}
          alt="Photo à imprimer"
          className={`${past ? "size-12" : "size-20"} shrink-0 rounded-lg border border-divider object-cover`}
        />
      ) : (
        <div
          className={`${past ? "size-12" : "size-20"} flex shrink-0 items-center justify-center rounded-lg bg-background text-center text-xs text-muted`}
        >
          Photo indisponible
        </div>
      )}

      <div className="min-w-32 flex-1">
        {job.frameText && (
          <p data-testid="job-frame-text" className="break-words font-bold">
            « {job.frameText} »
          </p>
        )}
        <p className={`text-sm font-semibold ${canRetry ? "text-danger" : ""}`}>
          {position === 1 && canStart ? "Prochaine à imprimer" : operatorStatusLabel(job, position)}
        </p>
        {job.lastError && <p className="text-sm text-danger">{job.lastError}</p>}
        <p className="text-sm text-muted">Demandée à {time.format(new Date(job.createdAt))}</p>
      </div>

      {(canStart || canRetry || canCancel) && (
        <div className="flex flex-wrap items-center gap-2">
          {canStart && (
            <Button disabled={disabled} onClick={() => onAction({ type: "start", jobId: job.id })}>
              Imprimer
            </Button>
          )}
          {canRetry && (
            <Button disabled={disabled} onClick={() => onAction({ type: "retry", jobId: job.id })}>
              Réessayer
            </Button>
          )}
          {canCancel && (
            <Button
              variant="ghost"
              disabled={disabled}
              onClick={() => onAction({ type: "cancel", jobId: job.id })}
            >
              Annuler
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
