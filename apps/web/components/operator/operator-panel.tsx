"use client";

import { KeyboardEvent, useRef, useState } from "react";
import { EventSettings } from "@/components/operator/event-settings";
import { GalleryModeration } from "@/components/operator/gallery-moderation";
import { PrintQueue } from "@/components/operator/print-queue";
import { PrintState } from "@/components/operator/print-state";
import { Logo } from "@/components/ui/logo";
import type { OperatorAction } from "@/lib/operator/actions";
import { operatorPrinterText, panelCounts, PanelSnapshot } from "@/lib/operator/panel";

interface Props {
  snapshot: PanelSnapshot;
  onAction: (action: OperatorAction) => Promise<string>;
}

export type View = "prints" | "gallery" | "settings";

const VIEWS: { id: View; label: string }[] = [
  { id: "prints", label: "Impressions" },
  { id: "gallery", label: "Galerie" },
  { id: "settings", label: "Paramètres" },
];

/**
 * The salon team's screen, a « poste de pilotage » (SCRUM-93): the event and
 * three views at the top, the state block (printer, counters, mode, pause)
 * fixed on the right on the computer, and the view on the left. The print
 * queue opens first: it is what the team watches all day.
 */
export function OperatorPanel({ snapshot, onAction }: Props) {
  const [view, setView] = useState<View>("prints");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const counts = panelCounts(snapshot.jobs);

  async function act(action: OperatorAction): Promise<string> {
    setBusy(true);
    const text = await onAction(action);
    setMessage(text);
    setBusy(false);
    return text;
  }

  return (
    <div className="min-h-[100dvh] w-full">
      {/* Like the admin's bar (SCRUM-93 mockup): the event on the left, the
          three views as discreet tabs on the right. */}
      <header className="border-b border-divider bg-surface">
        <div className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center gap-x-7 gap-y-3 px-4 py-3.5 sm:px-8">
          <div className="flex min-w-0 flex-[1_1_360px] items-center gap-3.5">
            <Logo variant="icon" width={32} />
            <span aria-hidden className="h-6 w-px bg-divider" />
            <div className="flex min-w-0 flex-col">
              <span className="text-xs font-medium text-muted">Poste d&apos;impression</span>
              <h1 className="truncate text-lg font-bold" title={snapshot.eventName}>
                {snapshot.eventName}
              </h1>
            </div>
            <span
              data-testid="event-pill"
              className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${
                snapshot.eventOpen ? "bg-success/10 text-success" : "bg-danger/10 text-danger"
              }`}
            >
              {snapshot.eventOpen ? "Ouvert" : "Fermé"}
            </span>
          </div>
          <Tabs
            view={view}
            onChange={(next) => {
              setView(next);
              setMessage("");
            }}
            badges={{
              prints: {
                value: counts.waiting + counts.problems,
                alert: counts.problems > 0,
              },
              gallery: { value: snapshot.gallery.length, alert: false },
            }}
          />
        </div>
      </header>

      {/* Phone and tablet: the printer's line stays pinned at the top (UX
          rule 1); the full state block sits above the queue. */}
      <div className="sticky top-0 z-20 border-b border-divider bg-background/95 px-4 py-2 backdrop-blur lg:hidden">
        <p
          data-testid="printer-status-bar"
          aria-live="polite"
          className={`flex items-center gap-2 text-sm font-semibold ${
            snapshot.printerOnline ? "text-success" : "text-danger"
          }`}
        >
          <span
            aria-hidden
            className={`size-2.5 shrink-0 rounded-full ${snapshot.printerOnline ? "bg-success" : "bg-danger"}`}
          />
          {operatorPrinterText(snapshot.printerOnline, snapshot.printer)}
        </p>
      </div>

      {/* Computer: the queue on the left, the state on the right, sticky
          inside the page's own scroll (no scroll of its own). */}
      <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-7 px-4 pb-12 pt-7 sm:px-8 lg:flex-row lg:items-start">
        <main
          id={`panel-${view}`}
          role="tabpanel"
          aria-labelledby={`tab-${view}`}
          className="flex min-w-0 flex-col gap-5 lg:flex-1"
        >
          <p role="status" aria-live="polite" className="empty:hidden font-semibold">
            {message}
          </p>

          {view === "prints" && (
            <PrintQueue snapshot={snapshot} disabled={busy} onAction={act} />
          )}
          {view === "gallery" && (
            <GalleryModeration
              photos={snapshot.gallery}
              galleryEnabled={snapshot.galleryEnabled}
              galleryVisible={snapshot.galleryVisible}
              disabled={busy}
              onAction={act}
            />
          )}
          {view === "settings" && (
            <EventSettings snapshot={snapshot} disabled={busy} onAction={act} />
          )}
        </main>

        <aside
          aria-label="État de l'impression"
          className="order-first flex min-w-0 flex-col gap-3.5 lg:sticky lg:top-5 lg:order-none lg:w-[380px] lg:shrink-0 xl:w-[400px]"
        >
          <PrintState snapshot={snapshot} disabled={busy} onAction={act} />
        </aside>
      </div>
    </div>
  );
}

function Tabs({
  view,
  onChange,
  badges,
}: {
  view: View;
  onChange: (view: View) => void;
  badges: Partial<Record<View, { value: number; alert: boolean }>>;
}) {
  const refs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});

  // Arrow keys move between tabs, as screen reader users expect.
  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const index = VIEWS.findIndex((v) => v.id === view);
    const next = VIEWS[(index + step + VIEWS.length) % VIEWS.length].id;
    onChange(next);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label="Vues du panneau"
      onKeyDown={onKeyDown}
      className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-background p-1"
    >
      {VIEWS.map(({ id, label }) => {
        const selected = id === view;
        const badge = badges[id];
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el;
            }}
            id={`tab-${id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`panel-${id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(id)}
            className={`flex min-h-10 shrink-0 items-center gap-2 rounded-[9px] px-3 text-sm font-semibold sm:px-4 ${
              selected ? "bg-surface text-foreground shadow-card" : "text-muted hover:text-foreground"
            }`}
          >
            {label}
            {badge && badge.value > 0 && (
              <span
                data-testid={`badge-${id}`}
                className={`h-[22px] min-w-[22px] rounded-full px-1.5 text-center text-xs leading-[22px] ${
                  badge.alert
                    ? "bg-danger text-on-accent"
                    : selected
                      ? "bg-accent-soft text-foreground"
                      : "bg-divider text-foreground"
                }`}
              >
                {badge.value}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
