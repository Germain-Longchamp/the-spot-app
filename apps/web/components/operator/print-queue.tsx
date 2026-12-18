"use client";

import type { ReactNode } from "react";
import { AlertIcon, PrinterIcon } from "@/components/ui/icons";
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
 * The print queue, grouped by what the team has to do (SCRUM-93 mockup):
 * problems first, framed in red, then the print under way, the prints to make
 * in order of arrival with one « Imprimer » each, and the history folded. The
 * jobs come already sorted (sortJobs): grouping keeps that order.
 */
export function PrintQueue({ snapshot, disabled, onAction }: Props) {
  const of = (...statuses: PanelJob["status"][]) =>
    snapshot.jobs.filter((job) => statuses.includes(job.status));
  const problems = of("STUCK", "FAILED");
  const printing = of("PRINTING");
  const queue = of("PENDING");
  const history = of("DONE", "CANCELLED");

  return (
    <>
      {problems.length > 0 && (
        <section
          aria-label="À vérifier"
          className="overflow-hidden rounded-[14px] border-2 border-danger bg-surface"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-danger/10 px-5 py-3.5">
            <AlertIcon size={20} className="text-danger" />
            <h2 className="text-[17px] font-bold text-danger">À vérifier · {problems.length}</h2>
            <span className="text-sm text-danger">Ces tirages ne sont pas sortis.</span>
          </div>
          <ul>
            {problems.map((job) => (
              <JobRow key={job.id} job={job} disabled={disabled} onAction={onAction} />
            ))}
          </ul>
        </section>
      )}

      {printing.length > 0 && (
        <section aria-label="En impression" className="rounded-[14px] border border-divider bg-surface">
          <h2 className="flex items-center gap-2 px-5 pt-4 text-[13px] font-semibold uppercase tracking-wide text-success">
            <span aria-hidden className="size-[9px] animate-soft-pulse rounded-full bg-success" />
            En impression
          </h2>
          <ul>
            {printing.map((job) => (
              <JobRow key={job.id} job={job} disabled={disabled} onAction={onAction} bare />
            ))}
          </ul>
        </section>
      )}

      <section aria-label="À imprimer" className="overflow-hidden rounded-[14px] border border-divider bg-surface">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pb-3 pt-4">
          <h2 className="text-[19px] font-bold">À imprimer · {queue.length}</h2>
          <span className="text-sm text-muted">
            {snapshot.autoPrint
              ? "Impression automatique : les tirages partent seuls, dans l'ordre d'arrivée."
              : "Dans l'ordre d'arrivée. Regardez la photo et le texte, puis imprimez."}
          </span>
        </div>
        {queue.length === 0 ? (
          <div className="border-t border-divider/70 px-5 pb-10 pt-9 text-center text-muted">
            <p className="text-base font-semibold text-foreground">
              Aucune demande d&apos;impression pour le moment.
            </p>
            <p className="text-sm">Les nouvelles demandes apparaissent ici toutes seules.</p>
          </div>
        ) : (
          <ul>
            {queue.map((job, index) => (
              <JobRow
                key={job.id}
                job={job}
                position={index + 1}
                highlight={index === 0 && !snapshot.autoPrint}
                disabled={disabled}
                onAction={onAction}
              />
            ))}
          </ul>
        )}
      </section>

      {history.length > 0 && (
        <details className="rounded-[14px] border border-divider bg-surface px-5 py-1">
          <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
            Historique · {history.length} {history.length > 1 ? "tirages" : "tirage"}
          </summary>
          <ul>
            {history.map((job) => (
              <li
                key={job.id}
                data-testid="job"
                className="flex justify-between gap-3 border-t border-divider/70 py-2.5 text-sm"
              >
                <span className="min-w-0 break-words">
                  {job.frameText ? `« ${job.frameText} »` : "Sans texte"} · demandée à{" "}
                  {time.format(new Date(job.createdAt))}
                </span>
                <span className={`shrink-0 font-semibold ${job.status === "DONE" ? "text-success" : "text-muted"}`}>
                  {operatorStatusLabel(job)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Thumb({ job }: { job: PanelJob }) {
  return (
    <div className="flex h-[110px] w-20 shrink-0 rounded-md border border-divider bg-surface p-[5px] shadow-card">
      {job.photoUrl ? (
        // Signed URLs expire within minutes: there is nothing to optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={job.photoUrl} alt="Photo à imprimer" className="size-full rounded-[3px] object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center rounded-[3px] bg-background text-center text-[11px] text-muted">
          Photo indisponible
        </div>
      )}
    </div>
  );
}

function JobRow({
  job,
  position,
  highlight = false,
  bare = false,
  disabled,
  onAction,
}: {
  job: PanelJob;
  /** Place in the queue, 1 for the next one to print. */
  position?: number;
  /** The next one to print, on a light tint. */
  highlight?: boolean;
  /** No separator above (the only row of its card). */
  bare?: boolean;
  disabled: boolean;
  onAction: (action: OperatorAction) => void;
}) {
  const canStart = job.status === "PENDING" && !job.authorized;
  const canRetry = job.status === "STUCK" || job.status === "FAILED";
  // A request with its green light can still be cancelled until it starts.
  const canCancel = job.status === "PENDING" || canRetry;

  return (
    <li
      data-testid="job"
      className={`flex flex-wrap items-center gap-4 px-5 py-3.5 ${bare ? "" : "border-t border-divider/70"} ${
        highlight ? "bg-[#FFFBF7]" : ""
      }`}
    >
      {position !== undefined && (
        <span
          aria-label={`Position ${position}`}
          className={`w-8 shrink-0 text-center text-[22px] font-bold ${position === 1 ? "text-accent" : "text-muted"}`}
        >
          {position}
        </span>
      )}

      <Thumb job={job} />

      <div className="min-w-0 flex-[1_1_200px]">
        {job.frameText && (
          <p data-testid="job-frame-text" className="break-words text-base font-bold">
            « {job.frameText} »
          </p>
        )}
        <p className={`text-sm font-semibold ${canRetry ? "text-danger" : ""}`}>
          {position === 1 && canStart ? "Prochaine à imprimer" : operatorStatusLabel(job, position)}
        </p>
        {job.lastError && <p className="text-sm font-semibold text-danger">{job.lastError}</p>}
        <p className="text-sm text-muted">Demandée à {time.format(new Date(job.createdAt))}</p>
      </div>

      {(canStart || canRetry || canCancel) && (
        <div className="flex items-center gap-2">
          {canStart && (
            <ActionButton disabled={disabled} onClick={() => onAction({ type: "start", jobId: job.id })}>
              <PrinterIcon size={18} />
              Imprimer
            </ActionButton>
          )}
          {canRetry && (
            <ActionButton disabled={disabled} onClick={() => onAction({ type: "retry", jobId: job.id })}>
              Réessayer
            </ActionButton>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAction({ type: "cancel", jobId: job.id })}
              className="min-h-11 rounded-[10px] px-3 text-sm font-semibold text-muted underline disabled:opacity-60"
            >
              Annuler
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function ActionButton({
  disabled,
  onClick,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex min-h-12 min-w-[132px] items-center justify-center gap-2 rounded-[10px] bg-accent px-5 text-base font-semibold text-on-accent transition-transform hover:bg-accent-pressed active:scale-[0.97] disabled:opacity-60"
    >
      {children}
    </button>
  );
}
