import type { EventState } from "@/lib/admin/list-query";

export const STATE_LABEL: Record<EventState, string> = {
  open: "Ouvert",
  closed: "Fermé",
  purging: "Purge inachevée",
  purged: "Données supprimées",
};

const tone: Record<EventState, { badge: string; dot: string }> = {
  open: { badge: "bg-accent-soft text-foreground", dot: "bg-success" },
  closed: { badge: "bg-background text-foreground", dot: "bg-muted" },
  purging: { badge: "bg-brand-soft text-on-brand", dot: "bg-danger" },
  purged: { badge: "bg-background text-muted", dot: "bg-border" },
};

/** Where an event stands, in words and a dot: never by colour alone. */
export function StateBadge({ state }: { state: EventState }) {
  return (
    <span
      data-testid="event-state"
      data-state={state}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[state].badge}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${tone[state].dot}`} />
      {STATE_LABEL[state]}
    </span>
  );
}
