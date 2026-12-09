"use client";

import { useEffect, useRef, useState } from "react";
import { PrinterIcon } from "@/components/ui/icons";
import { createClient } from "@/lib/supabase/client";

type State = "checking" | "online" | "offline" | "unknown";
export type GuestPrinterState = State | "paused";

const POLL_INTERVAL_MS = 10_000;

/** A failed check says something about the phone's network, not the printer. */
const FAILURES_BEFORE_UNKNOWN = 3;

/** Long enough to read one sentence. */
const DETAIL_MS = 4000;

const display: Record<State, { text: string; dot: string }> = {
  checking: { text: "Vérification de l'imprimante…", dot: "bg-muted" },
  online: { text: "L'imprimante est connectée", dot: "bg-success" },
  // The guest needs no cause (SCRUM-26): computer silent, printer unplugged,
  // out of paper... The team reads the cause on its panel.
  offline: {
    text: "L'impression est momentanément indisponible",
    dot: "bg-danger",
  },
  unknown: {
    text: "Impossible de vérifier l'imprimante pour le moment",
    dot: "bg-danger",
  },
};

/**
 * The guest's badge (SCRUM-75): one or two words on one line, whatever the
 * screen; the whole sentence a tap away. Never hidden (UX rule 1).
 */
export const GUEST_PRINTER_STATES: Record<
  GuestPrinterState,
  { word: string; sentence: string; dot: string }
> = {
  checking: { word: "Vérification…", sentence: "Vérification de l'imprimante…", dot: "bg-muted" },
  online: { word: "Prête", sentence: "L'imprimante est prête.", dot: "bg-success" },
  offline: {
    word: "Indisponible",
    sentence: "L'impression est momentanément indisponible.",
    dot: "bg-danger",
  },
  paused: { word: "En pause", sentence: "Les impressions reprennent bientôt.", dot: "bg-muted" },
  // The guest's network, not the printer: never "Indisponible" on a failed read.
  unknown: {
    word: "Non vérifiée",
    sentence: "Impossible de vérifier l'imprimante pour le moment.",
    dot: "bg-danger",
  },
};

/** The operator's line: the precise sentence, in full (SCRUM-26). */
export function PrinterStatusView({
  state,
  text: override,
}: {
  state: State;
  /** The operator's precise sentence, in place of the default one. */
  text?: string;
}) {
  const { text: defaultText, dot } = display[state];
  const text = override ?? defaultText;

  return (
    <p
      data-testid="printer-status"
      data-state={state}
      aria-live="polite"
      className="inline-flex items-center gap-2 self-start rounded-full bg-surface px-3 py-1.5 text-sm shadow-card"
    >
      <span
        aria-hidden="true"
        className={`size-2.5 shrink-0 rounded-full ${dot} ${state === "checking" ? "animate-soft-pulse" : ""}`}
      />
      {text}
    </p>
  );
}

/** The guest's badge: printer icon, coloured dot, a short word; tap for the sentence. */
export function PrinterBadge({
  state,
  inHeader = false,
}: {
  state: GuestPrinterState;
  /** On the right of a header: the sentence opens towards the left. */
  inHeader?: boolean;
}) {
  const { word, sentence, dot } = GUEST_PRINTER_STATES[state];
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(false), DETAIL_MS);
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  return (
    <div ref={root} className="relative w-fit shrink-0">
      <button
        type="button"
        data-testid="printer-status"
        data-state={state}
        aria-label={`Imprimante : ${sentence}`}
        aria-expanded={open}
        onClick={() => setOpen((shown) => !shown)}
        className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface px-3 text-xs font-semibold shadow-card transition-transform active:scale-95"
      >
        <PrinterIcon size={16} className="shrink-0 text-muted" />
        <span
          aria-hidden="true"
          data-testid="printer-dot"
          className={`size-2 shrink-0 rounded-full ${dot} ${state === "checking" ? "animate-soft-pulse" : ""}`}
        />
        {word}
      </button>
      {open && (
        <p
          data-testid="printer-status-detail"
          className={`absolute ${inHeader ? "right-0" : "left-0"} top-full z-20 mt-2 w-max max-w-[15rem] animate-pop-in rounded-xl bg-foreground px-3 py-2 text-sm text-surface shadow-lift`}
        >
          {sentence}
        </p>
      )}
      {/* Said aloud when it changes, as the old line was. */}
      <span className="sr-only" aria-live="polite">
        {state === "checking" ? "" : sentence}
      </span>
    </div>
  );
}

/**
 * The printer's state as the guest sees it: the print computer and the
 * printer (get_printer_status, SCRUM-26), and the team's pause
 * (get_print_availability). Down beats paused; a failed read of the pause
 * keeps the last known one.
 */
export function PrinterStatus({ eventId, inHeader = false }: { eventId: string; inHeader?: boolean }) {
  const [printer, setPrinter] = useState<State>("checking");
  const [paused, setPaused] = useState(false);
  const failures = useRef(0);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    async function check() {
      const [status, availability] = await Promise.all([
        supabase.rpc("get_printer_status", { p_event_id: eventId }),
        supabase.rpc("get_print_availability", { p_event_id: eventId }),
      ]);
      if (!active) return;

      if (!availability.error) setPaused(availability.data === "paused");
      if (status.error) {
        failures.current += 1;
        if (failures.current >= FAILURES_BEFORE_UNKNOWN) setPrinter("unknown");
        return;
      }
      failures.current = 0;
      setPrinter(status.data ? "online" : "offline");
    }

    check().catch(() => undefined);
    const timer = setInterval(() => check().catch(() => undefined), POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [eventId]);

  const state: GuestPrinterState = paused && printer !== "offline" ? "paused" : printer;
  return <PrinterBadge state={state} inHeader={inHeader} />;
}
