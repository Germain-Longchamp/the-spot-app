"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { OperatorAction } from "@/lib/operator/actions";
import { panelCounts, PanelSnapshot, PrinterDetail } from "@/lib/operator/panel";

interface Props {
  snapshot: PanelSnapshot;
  /** The printer's line: here on the computer, in the top bar on a phone. */
  printer: ReactNode | null;
  disabled: boolean;
  onAction: (action: OperatorAction) => void;
}

/**
 * The state block (SCRUM-93): what changes how printing behaves, in one place
 * that never moves (printer, counters, mode, pause), instead of banners that
 * push the queue down.
 */
export function PrintState({ snapshot, printer, disabled, onAction }: Props) {
  const counts = panelCounts(snapshot.jobs);
  const cancelled = snapshot.jobs.filter((job) => job.status === "CANCELLED").length;
  const help = printerHelp(snapshot.printerOnline, snapshot.printer);

  return (
    <>
      {printer && (
        <Block title="Imprimante" alert={!snapshot.printerOnline}>
          {printer}
          {help && (
            <p data-testid="printer-help" className="text-sm text-muted">
              {help}
            </p>
          )}
        </Block>
      )}

      {!snapshot.eventOpen && (
        <p className="rounded-xl border border-danger bg-danger/10 px-4 py-3 text-sm font-semibold text-danger">
          Événement fermé : les invités ne peuvent plus entrer, envoyer de photo ni imprimer.
        </p>
      )}

      <Block title="Tirages">
        <dl className="grid grid-cols-2 gap-2">
          <Counter label="À imprimer" value={counts.waiting} />
          <Counter label="À vérifier" value={counts.problems} alert={counts.problems > 0} />
          <Counter label="Imprimées" value={counts.done} />
          <Counter label="Annulées" value={cancelled} />
        </dl>
        <Gauge used={counts.used} limit={snapshot.printLimit} />
      </Block>

      <ModeSwitch enabled={snapshot.autoPrint} disabled={disabled} onAction={onAction} />

      <Block title={snapshot.paused ? "Impressions en pause" : "Impressions ouvertes"} alert={snapshot.paused}>
        <p className="text-sm">
          {snapshot.paused
            ? "Impressions en pause : les invités ne peuvent plus en demander."
            : "Les invités peuvent demander des impressions."}
        </p>
        <Button
          variant={snapshot.paused ? "primary" : "secondary"}
          disabled={disabled}
          onClick={() => onAction({ type: snapshot.paused ? "resume" : "pause" })}
        >
          {snapshot.paused ? "Reprendre les impressions" : "Mettre en pause"}
        </Button>
      </Block>
    </>
  );
}

/** What to do about the printer, in a few words (SCRUM-93). */
export function printerHelp(online: boolean, detail?: PrinterDetail): string | null {
  if (!detail || detail.agent === "offline") {
    return online
      ? null
      : "Vérifiez que l'ordinateur d'impression est allumé, connecté à Internet, et que le programme d'impression est lancé.";
  }
  switch (detail.printer) {
    case "unplugged":
      return "Vérifiez le câble USB et que l'imprimante est allumée.";
    case "stopped":
      return "Relancez l'imprimante dans les réglages d'impression de l'ordinateur.";
    case "error":
      return "Regardez l'écran de l'imprimante : papier, ruban ou capot.";
    case "unknown":
      return "Vérifiez que l'imprimante est allumée et branchée.";
    default:
      return null;
  }
}

function Block({
  title,
  alert = false,
  children,
}: {
  title: string;
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-3 rounded-xl border bg-surface p-4 ${
        alert ? "border-danger" : "border-border"
      }`}
    >
      <h2 className={`text-sm font-bold uppercase tracking-wide ${alert ? "text-danger" : "text-muted"}`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Counter({ label, value, alert = false }: { label: string; value: number; alert?: boolean }) {
  return (
    <div data-testid={`counter-${label}`} data-alert={alert} className={`rounded-lg px-3 py-2 ${alert ? "bg-danger/10" : "bg-background"}`}>
      <dt className={`text-sm ${alert ? "font-semibold text-danger" : "text-muted"}`}>{label}</dt>
      <dd className={`text-2xl font-bold ${alert ? "text-danger" : ""}`}>{value}</dd>
    </div>
  );
}

/** Requests of the event, against its limit when there is one. */
function Gauge({ used, limit }: { used: number; limit: number | null }) {
  const ratio = limit ? Math.min(1, used / limit) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted">Demandes de l&apos;événement</span>
        <span data-testid="requests-used" className="font-semibold">
          {limit === null ? String(used) : `${used} / ${limit}`}
        </span>
      </div>
      {limit !== null && (
        <div
          role="progressbar"
          aria-label="Demandes par rapport à la limite"
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          className="h-2 overflow-hidden rounded-full bg-background"
        >
          <div
            className={`h-full rounded-full ${ratio >= 1 ? "bg-danger" : "bg-accent"}`}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * SCRUM-71: validation of each print, or automatic printing. Two plain
 * choices rather than a bare switch: the team reads what happens either way.
 */
function ModeSwitch({
  enabled,
  disabled,
  onAction,
}: {
  enabled: boolean;
  disabled: boolean;
  onAction: (action: OperatorAction) => void;
}) {
  const choices = [
    { auto: false, label: "Je valide chaque tirage" },
    { auto: true, label: "Automatique" },
  ];
  return (
    <Block title="Mode d'impression">
      <div
        role="radiogroup"
        aria-label="Mode d'impression"
        className="grid grid-cols-2 gap-1 rounded-xl bg-background p-1"
      >
        {choices.map(({ auto, label }) => {
          const selected = auto === enabled;
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => {
                if (!selected) onAction({ type: "auto_print", enabled: auto });
              }}
              className={`min-h-11 rounded-lg px-2 text-sm font-semibold disabled:opacity-60 ${
                selected ? "bg-accent text-on-accent" : "text-foreground hover:bg-accent-soft"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p data-testid="auto-print-help" className="text-sm">
        {enabled
          ? "Les photos partent à l'impression dès la demande, sans être vues par l'équipe. Vous pouvez encore annuler une demande tant qu'elle n'a pas commencé."
          : "Chaque demande attend que vous l'imprimiez."}
      </p>
    </Block>
  );
}
