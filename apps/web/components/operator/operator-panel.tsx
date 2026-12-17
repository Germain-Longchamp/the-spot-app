"use client";

import { KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
import { EventSettings } from "@/components/operator/event-settings";
import { GalleryModeration } from "@/components/operator/gallery-moderation";
import { PrintQueue } from "@/components/operator/print-queue";
import { PrintState } from "@/components/operator/print-state";
import { PrinterStatusView } from "@/components/printer-status";
import { GalleryIcon, PrinterIcon, SlidersIcon } from "@/components/ui/icons";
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
  const wide = useWide();
  const counts = panelCounts(snapshot.jobs);

  async function act(action: OperatorAction): Promise<string> {
    setBusy(true);
    const text = await onAction(action);
    setMessage(text);
    setBusy(false);
    return text;
  }

  const printer = (
    <PrinterStatusView
      state={snapshot.printerOnline ? "online" : "offline"}
      text={operatorPrinterText(snapshot.printerOnline, snapshot.printer)}
    />
  );

  return (
    <div className="flex min-h-[100dvh] w-full flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-7xl min-w-0 items-center gap-3 px-4 py-3">
          <Logo variant="icon" width={40} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              Poste d&apos;impression
            </p>
            <h1 className="truncate text-lg font-bold" title={snapshot.eventName}>
              {snapshot.eventName}
            </h1>
          </div>
          <span
            data-testid="event-pill"
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${
              snapshot.eventOpen ? "bg-success/10 text-success" : "bg-danger text-on-accent"
            }`}
          >
            <span aria-hidden className="size-2 rounded-full bg-current" />
            {snapshot.eventOpen ? "Ouvert" : "Fermé"}
          </span>
        </div>
      </header>

      {/* Stays on screen while scrolling: the way to another view and, on a
          phone, the printer state (UX rule 1). */}
      <div className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-2">
          {!wide && printer}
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
      </div>

      <div className="mx-auto grid w-full max-w-7xl flex-1 items-start gap-6 px-4 pb-10 pt-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* SCRUM-93: the state and the commands, always in sight on the
            computer; at the top on a phone. */}
        <aside
          aria-label="État de l'impression"
          className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[76px] lg:order-2 lg:max-h-[calc(100dvh-92px)] lg:overflow-y-auto"
        >
          <PrintState
            snapshot={snapshot}
            printer={wide ? printer : null}
            disabled={busy}
            onAction={act}
          />
        </aside>

        <main
          id={`panel-${view}`}
          role="tabpanel"
          aria-labelledby={`tab-${view}`}
          className="flex min-w-0 flex-col gap-4 lg:order-1"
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
      </div>
    </div>
  );
}

/** The computer's layout (two columns) from 1024 px, as Tailwind's `lg`. */
function useWide(): boolean {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

const icons: Record<View, ReactNode> = {
  prints: <PrinterIcon size={20} />,
  gallery: <GalleryIcon size={20} />,
  settings: <SlidersIcon size={20} />,
};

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
      className="grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1 shadow-card"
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
            className={`relative flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold sm:text-base ${
              selected ? "bg-accent text-on-accent" : "text-foreground hover:bg-accent-soft"
            }`}
          >
            <span className="hidden sm:inline">{icons[id]}</span>
            <span className="truncate">{label}</span>
            {badge && badge.value > 0 && (
              <span
                data-testid={`badge-${id}`}
                className={`absolute -right-0.5 -top-1.5 min-w-5 rounded-full px-1 text-[11px] leading-5 sm:static sm:min-w-6 sm:px-1.5 sm:text-xs sm:leading-6 ${
                  badge.alert
                    ? "bg-danger text-on-accent"
                    : selected
                      ? "bg-surface text-foreground"
                      : "bg-accent-soft text-foreground"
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
