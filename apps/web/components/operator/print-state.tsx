"use client";

import type { OperatorAction } from "@/lib/operator/actions";
import { operatorPrinterText, panelCounts, PanelSnapshot, PrinterDetail } from "@/lib/operator/panel";

interface Props {
  snapshot: PanelSnapshot;
  disabled: boolean;
  onAction: (action: OperatorAction) => void;
}

/**
 * The state block (SCRUM-93): what changes how printing behaves, in one place
 * that never moves (printer, counters, mode, pause), instead of banners that
 * push the queue down.
 */
export function PrintState({ snapshot, disabled, onAction }: Props) {
  const counts = panelCounts(snapshot.jobs);
  const cancelled = snapshot.jobs.filter((job) => job.status === "CANCELLED").length;
  const help = printerHelp(snapshot.printerOnline, snapshot.printer);
  const online = snapshot.printerOnline;

  return (
    <>
      {/* The printer first, in colour: green when ready, red otherwise (UX rule 1). */}
      <div
        role="region"
        aria-label="Imprimante"
        data-testid="printer-status"
        data-state={online ? "online" : "offline"}
        aria-live="polite"
        className={`flex items-start gap-3.5 rounded-[14px] border-2 p-[18px] ${
          online ? "border-success/40 bg-success/5" : "border-danger bg-danger/5"
        }`}
      >
        <span
          aria-hidden
          className={`mt-[5px] size-3.5 shrink-0 rounded-full ${online ? "bg-success" : "bg-danger"}`}
        />
        <div className="min-w-0">
          <p className={`text-[13px] font-semibold uppercase tracking-wide ${online ? "text-success" : "text-danger"}`}>
            Imprimante
          </p>
          <p className={`text-lg font-bold ${online ? "text-success" : "text-danger"}`}>
            {operatorPrinterText(online, snapshot.printer)}
          </p>
          {help && (
            <p data-testid="printer-help" className="text-sm">
              {help}
            </p>
          )}
        </div>
      </div>

      {!snapshot.eventOpen && (
        <p className="rounded-[14px] border-2 border-danger bg-danger/5 p-4 text-sm font-semibold text-danger">
          Événement fermé : les invités ne peuvent plus entrer, envoyer de photo ni imprimer.
        </p>
      )}

      <section aria-label="Tirages" className="flex flex-col gap-4 rounded-[14px] border border-divider bg-surface p-[18px]">
        <dl className="grid grid-cols-2 gap-2.5">
          <Counter label="À imprimer" value={counts.waiting} />
          <Counter label="À vérifier" value={counts.problems} alert={counts.problems > 0} />
          <Counter label="Imprimées" value={counts.done} />
          <Counter label="Annulées" value={cancelled} />
        </dl>
        <Gauge used={counts.used} limit={snapshot.printLimit} />
      </section>

      <ModeSwitch enabled={snapshot.autoPrint} disabled={disabled} onAction={onAction} />

      <section
        aria-label="Pause"
        className={`flex flex-col gap-3 rounded-[14px] border p-[18px] ${
          snapshot.paused ? "border-danger bg-danger/5" : "border-divider bg-surface"
        }`}
      >
        <div>
          <h2 className="text-[15px] font-bold">
            {snapshot.paused ? "Impressions en pause" : "Impressions ouvertes"}
          </h2>
          <p className="mt-0.5 text-sm">
            {snapshot.paused
              ? "Impressions en pause : les invités ne peuvent plus en demander."
              : "Les invités peuvent demander des impressions."}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onAction({ type: snapshot.paused ? "resume" : "pause" })}
          className={`min-h-12 rounded-[10px] border text-[15px] font-semibold transition-transform active:scale-[0.98] disabled:opacity-60 ${
            snapshot.paused
              ? "border-accent bg-accent text-on-accent"
              : "border-divider bg-surface text-foreground hover:bg-accent-soft"
          }`}
        >
          {snapshot.paused ? "Reprendre les impressions" : "Mettre en pause"}
        </button>
      </section>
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

function Counter({ label, value, alert = false }: { label: string; value: number; alert?: boolean }) {
  return (
    <div data-testid={`counter-${label}`} data-alert={alert} className={`rounded-[10px] px-3 py-2.5 ${alert ? "bg-danger/10" : "bg-background"}`}>
      <dt className={`text-[13px] font-medium ${alert ? "text-danger" : "text-muted"}`}>{label}</dt>
      <dd className={`text-[26px] font-bold leading-tight ${alert ? "text-danger" : ""}`}>{value}</dd>
    </div>
  );
}

/** Requests of the event, against its limit when there is one. */
function Gauge({ used, limit }: { used: number; limit: number | null }) {
  const ratio = limit ? Math.min(1, used / limit) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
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
          className="h-2 overflow-hidden rounded-full bg-divider/60"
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
    <section aria-label="Mode d'impression" className="flex flex-col gap-3 rounded-[14px] border border-divider bg-surface p-[18px]">
      <h2 className="text-[15px] font-bold">Mode d&apos;impression</h2>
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
              className={`min-h-11 rounded-[9px] px-2 text-sm font-semibold disabled:opacity-60 ${
                selected ? "bg-surface text-foreground shadow-card" : "text-muted hover:text-foreground"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p data-testid="auto-print-help" className="text-sm text-muted">
        {enabled
          ? "Les photos partent à l'impression dès la demande, sans être vues par l'équipe. Vous pouvez encore annuler une demande tant qu'elle n'a pas commencé."
          : "Chaque demande attend que vous l'imprimiez."}
      </p>
    </section>
  );
}
