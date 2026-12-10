import { CheckIcon, PrinterIcon } from "@/components/ui/icons";
import type { AlbumPrint } from "@/lib/guest/album";

/**
 * Where a print is, at a glance (SCRUM-81): a round on the right of its card
 * (place in the queue, printing, ready, a problem) and a line of steps below
 * it. Built from what the album already reads; never a raw status (UX rule 2).
 */

type Print = Pick<AlbumPrint, "status" | "ahead" | "authorized">;

/** The steps of a print; no "Validée" when the event prints automatically. */
export function printSteps(autoPrint: boolean): string[] {
  return autoPrint
    ? ["Envoyée", "Impression", "Prête"]
    : ["Envoyée", "Validée", "Impression", "Prête"];
}

/** How many steps are reached; 0 for a problem (the round says it). */
export function stepsReached(print: Print, autoPrint: boolean): number {
  const steps = printSteps(autoPrint).length;
  switch (print.status) {
    case "DONE":
      return steps;
    case "PRINTING":
      return steps - 1;
    case "PENDING":
      return !autoPrint && print.authorized ? 2 : 1;
    default:
      return 0;
  }
}

const round =
  "flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full";

export function PrintRound({ print }: { print: Print }) {
  switch (print.status) {
    case "DONE":
      return (
        <span
          data-testid="print-round"
          role="img"
          aria-label="Prête"
          className={`${round} bg-success text-surface`}
        >
          <CheckIcon size={30} strokeWidth={3} />
        </span>
      );
    case "PRINTING":
      return (
        <span
          data-testid="print-round"
          role="img"
          aria-label="Impression en cours"
          className={`${round} animate-breathe bg-accent text-on-accent`}
        >
          <PrinterIcon size={28} />
        </span>
      );
    case "STUCK":
    case "FAILED":
      return (
        <span
          data-testid="print-round"
          role="img"
          aria-label="Un souci"
          className={`${round} bg-danger text-[28px] font-extrabold text-surface`}
        >
          !
        </span>
      );
    case "PENDING":
      // Unread place: no rank made up.
      if (print.ahead === null) return null;
      if (print.ahead <= 0) {
        return (
          <span
            data-testid="print-round"
            className={`${round} bg-accent px-1 text-center text-[11px] font-bold leading-tight text-on-accent`}
          >
            La suivante
          </span>
        );
      }
      return (
        <span
          data-testid="print-round"
          role="img"
          aria-label={`${print.ahead + 1}e dans la file`}
          className={`${round} flex-col bg-accent-soft leading-none text-accent`}
        >
          <span aria-hidden="true" className="text-2xl font-extrabold">
            {print.ahead + 1}
            <sup className="text-xs font-bold">e</sup>
          </span>
          <span aria-hidden="true" className="mt-1 text-[10px] font-semibold">
            dans la file
          </span>
        </span>
      );
    default:
      return null;
  }
}

export function PrintSteps({
  print,
  autoPrint,
}: {
  print: Print;
  autoPrint: boolean;
}) {
  const steps = printSteps(autoPrint);
  const reached = stepsReached(print, autoPrint);
  if (reached === 0) return null;
  const color =
    print.status === "DONE"
      ? "bg-success border-success"
      : "bg-accent border-accent";
  const line = print.status === "DONE" ? "bg-success" : "bg-accent";
  return (
    <ol
      data-testid="print-steps"
      aria-label={`Étape : ${steps[reached - 1].toLowerCase()}`}
      className="grid"
      style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
    >
      {steps.map((label, i) => {
        const done = i < reached;
        const current = i === reached - 1;
        return (
          <li
            key={label}
            aria-hidden="true"
            className="relative flex flex-col items-center gap-1.5"
          >
            {i > 0 && (
              <span
                className={`absolute right-1/2 top-[6px] h-[3px] w-full ${done ? line : "bg-divider"}`}
              />
            )}
            <span
              data-reached={done}
              className={`relative h-[15px] w-[15px] rounded-full border-2 ${
                done ? color : "border-divider bg-surface"
              }`}
            />
            <span
              className={`text-[11px] ${current ? "font-bold text-foreground" : done ? "font-medium text-foreground" : "font-medium text-muted"}`}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
