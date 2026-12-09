"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CreateEventForm, type CreateOutcome } from "@/components/admin/create-event-form";
import { eventHref, freshLinkKey, LIST_VIEW_KEY } from "@/components/admin/nav";
import { AdminButton, adminButtonClass } from "@/components/admin/ui/button";
import { SidePanel } from "@/components/admin/ui/side-panel";
import { StateBadge } from "@/components/admin/ui/state-badge";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, SearchIcon } from "@/components/ui/icons";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import type { AdminEventRow, CreateEventInput, EventPage } from "@/lib/admin/events";
import {
  isFiltered,
  ListQuery,
  listQueryString,
  PAGE_SIZE,
  SORTS,
  STATE_FILTERS,
  type EventSort,
  type EventState,
} from "@/lib/admin/list-query";

/** How long typing pauses before the list is searched again. */
const SEARCH_DELAY_MS = 300;

const control =
  "min-h-10 rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-accent";

/**
 * Every event (SCRUM-74): searched, filtered, sorted and cut in pages in the
 * database; the view lives in the address. A line opens the event's sheet.
 */
export function EventsList({
  base,
  query,
  page,
  onCreate,
}: {
  base: string;
  query: ListQuery;
  /** null: the list could not be read. */
  page: EventPage | null;
  onCreate: (input: CreateEventInput) => Promise<CreateOutcome>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(query.search);
  const [creating, setCreating] = useState(false);
  const typed = useRef(query.search);

  const go = (next: ListQuery, replace = false) => {
    const href = `${pathname}${listQueryString(next)}`;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  };

  // The view a sheet's "Événements" link comes back to.
  useEffect(() => {
    sessionStorage.setItem(LIST_VIEW_KEY, listQueryString(query));
  }, [query]);

  // Back, forward or a link: the box shows the address's search.
  useEffect(() => {
    if (query.search !== typed.current) {
      typed.current = query.search;
      setSearch(query.search);
    }
  }, [query.search]);

  useEffect(() => {
    if (search === typed.current) return;
    const timer = setTimeout(() => {
      typed.current = search;
      go({ ...query, search, page: 1 }, true);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const pages = page ? Math.max(1, Math.ceil(page.total / PAGE_SIZE)) : 1;
  const from = page && page.total > 0 ? (query.page - 1) * PAGE_SIZE + 1 : 0;
  const to = page ? Math.min(query.page * PAGE_SIZE, page.total) : 0;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <h1 className="text-2xl font-semibold">Événements</h1>
          {page && (
            <p data-testid="events-total" className="text-sm text-muted">
              {page.total === 0 ? "Aucun événement" : `${page.total} événement${page.total > 1 ? "s" : ""}`}
              {isFiltered(query) ? " correspondant" + (page.total > 1 ? "s" : "") : ""}
            </p>
          )}
        </div>
        <AdminButton variant="primary" icon={<PlusIcon size={18} />} onClick={() => setCreating(true)}>
          Nouvel événement
        </AdminButton>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="relative flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-semibold text-muted">
          Rechercher
          <span className="relative">
            <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nom ou code court"
              maxLength={100}
              className={`${control} w-full pl-9 text-foreground`}
            />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          État
          <select
            value={query.state ?? ""}
            onChange={(e) => go({ ...query, state: (e.target.value || null) as EventState | null, page: 1 })}
            className={`${control} text-foreground`}
          >
            {STATE_FILTERS.map((filter) => (
              <option key={filter.label} value={filter.state ?? ""}>
                {filter.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Trier par
          <select
            value={query.sort}
            onChange={(e) => go({ ...query, sort: e.target.value as EventSort, page: 1 })}
            className={`${control} text-foreground`}
          >
            {SORTS.map((sort) => (
              <option key={sort.sort} value={sort.sort}>
                {sort.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!page ? (
        <p role="alert" className="rounded-xl border border-border bg-surface p-4 text-danger">
          Impossible de lire les événements pour le moment. Rechargez la page dans un instant.
        </p>
      ) : page.events.length === 0 ? (
        <EmptyList
          filtered={isFiltered(query)}
          onClear={() => {
            typed.current = "";
            setSearch("");
            go({ ...query, search: "", state: null, page: 1 });
          }}
          onCreate={() => setCreating(true)}
        />
      ) : (
        <>
          <EventTable base={base} events={page.events} />
          {page.total > PAGE_SIZE && (
            <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p data-testid="page-range" className="text-muted">
                {from}–{to} sur {page.total}
              </p>
              <div className="flex items-center gap-2">
                <PageLink href={query.page > 1 ? `${pathname}${listQueryString({ ...query, page: query.page - 1 })}` : null} label="Page précédente">
                  <ChevronLeftIcon size={18} />
                </PageLink>
                <span aria-current="page" className="px-2 font-semibold">
                  Page {query.page} sur {pages}
                </span>
                <PageLink href={query.page < pages ? `${pathname}${listQueryString({ ...query, page: query.page + 1 })}` : null} label="Page suivante">
                  <ChevronRightIcon size={18} />
                </PageLink>
              </div>
            </nav>
          )}
        </>
      )}

      <SidePanel open={creating} title="Nouvel événement" onClose={() => setCreating(false)}>
        <CreateEventForm
          onCreate={onCreate}
          onCreated={(eventId, operatorPath) => {
            sessionStorage.setItem(freshLinkKey(eventId), operatorPath);
            router.push(eventHref(base, eventId, "acces"));
          }}
        />
      </SidePanel>
    </>
  );
}

function PageLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  if (!href) {
    return (
      <span aria-disabled="true" aria-label={label} className={`${adminButtonClass("secondary")} opacity-40`}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} aria-label={label} scroll={false} className={adminButtonClass("secondary")}>
      {children}
    </Link>
  );
}

function EmptyList({ filtered, onClear, onCreate }: { filtered: boolean; onClear: () => void; onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface p-10 text-center">
      {filtered ? (
        <>
          <p className="font-semibold">Aucun événement ne correspond</p>
          <AdminButton onClick={onClear}>Effacer les filtres</AdminButton>
        </>
      ) : (
        <>
          <p className="font-semibold">Bienvenue ! Aucun événement pour le moment.</p>
          <p className="text-sm text-muted">Créez le premier : il aura son QR code et son panneau opérateur.</p>
          <AdminButton variant="primary" icon={<PlusIcon size={18} />} onClick={onCreate}>
            Nouvel événement
          </AdminButton>
        </>
      )}
    </div>
  );
}

/** On a narrow screen, only the name and the state (the rest is on the sheet). */
function EventTable({ base, events }: { base: string; events: AdminEventRow[] }) {
  const router = useRouter();
  const cell = "px-3 py-2.5";
  const wide = "hidden md:table-cell";
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-border bg-background text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className={`${cell} w-auto`}>Nom</th>
            <th scope="col" className={`${cell} ${wide} w-36`}>Date</th>
            <th scope="col" className={`${cell} w-40`}>État</th>
            <th scope="col" className={`${cell} ${wide} w-20 text-right`}>Photos</th>
            <th scope="col" className={`${cell} ${wide} w-20 text-right`}>Tirages</th>
            <th scope="col" className={`${cell} hidden w-44 lg:table-cell`}>Dernière activité</th>
          </tr>
        </thead>
        <tbody>
          {events.map((event) => {
            const href = eventHref(base, event.id);
            return (
              <tr
                key={event.id}
                data-testid="event-row"
                onClick={() => router.push(href)}
                className="cursor-pointer border-b border-border last:border-0 hover:bg-background"
              >
                <td className={cell}>
                  <Link href={href} title={event.name} className="block truncate font-semibold hover:underline" onClick={(e) => e.stopPropagation()}>
                    {event.name}
                  </Link>
                  <span className="text-xs text-muted">{event.shortCode}</span>
                </td>
                <td className={`${cell} ${wide} text-muted`}>{event.eventDate ? formatDate(event.eventDate) : "Sans date"}</td>
                <td className={cell}>
                  <StateBadge state={event.state} />
                </td>
                <td className={`${cell} ${wide} text-right tabular-nums`} data-testid="row-photos">
                  {event.photos}
                </td>
                <td className={`${cell} ${wide} text-right tabular-nums`} data-testid="row-prints">
                  {event.prints}
                </td>
                <td className={`${cell} hidden text-muted lg:table-cell`} data-testid="row-activity">
                  {event.lastActivity ? formatDateTime(event.lastActivity) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
