/**
 * The admin list's view, kept in the address (SCRUM-74): the back button and
 * a reload find the same list. French words in the address, the database's
 * words inside. Pure: used by the server pages and the browser alike.
 */

export type EventState = "open" | "closed" | "purging" | "purged";
export type EventSort = "date" | "name" | "activity";

export interface ListQuery {
  search: string;
  state: EventState | null;
  sort: EventSort;
  page: number;
}

export const PAGE_SIZE = 25;

export const DEFAULT_QUERY: ListQuery = { search: "", state: null, sort: "date", page: 1 };

const STATE_SLUGS: Record<EventState, string> = {
  open: "ouverts",
  closed: "fermes",
  purging: "purge-inachevee",
  purged: "supprimes",
};

const SORT_SLUGS: Record<EventSort, string> = {
  date: "date",
  name: "nom",
  activity: "activite",
};

export const STATE_FILTERS: { state: EventState | null; label: string }[] = [
  { state: null, label: "Tous" },
  { state: "open", label: "Ouverts" },
  { state: "closed", label: "Fermés" },
  { state: "purging", label: "Purge inachevée" },
  { state: "purged", label: "Données supprimées" },
];

export const SORTS: { sort: EventSort; label: string }[] = [
  { sort: "date", label: "Date de l'événement" },
  { sort: "name", label: "Nom" },
  { sort: "activity", label: "Dernière activité" },
];

const fromSlug = <T extends string>(slugs: Record<T, string>, value: string | null) =>
  (Object.keys(slugs) as T[]).find((key) => slugs[key] === value) ?? null;

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function read(params: Params, key: string): string | null {
  if (params instanceof URLSearchParams) return params.get(key);
  const value = params[key];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

/** Anything unknown or malformed falls back to the default view. */
export function parseListQuery(params: Params): ListQuery {
  const page = Number.parseInt(read(params, "page") ?? "", 10);
  return {
    search: (read(params, "q") ?? "").slice(0, 100),
    state: fromSlug(STATE_SLUGS, read(params, "etat")),
    sort: fromSlug(SORT_SLUGS, read(params, "tri")) ?? "date",
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 10_000) : 1,
  };
}

/** The address of a view; the default values stay out of it. */
export function listQueryString(query: ListQuery): string {
  const params = new URLSearchParams();
  if (query.search.trim()) params.set("q", query.search.trim());
  if (query.state) params.set("etat", STATE_SLUGS[query.state]);
  if (query.sort !== "date") params.set("tri", SORT_SLUGS[query.sort]);
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const isFiltered = (query: ListQuery) => query.search.trim() !== "" || query.state !== null;
