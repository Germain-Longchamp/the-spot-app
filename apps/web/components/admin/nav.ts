/**
 * The admin space's structure (SCRUM-74), in one place: a new page or a new
 * tab of an event is one more line here (Statistiques, Réglages…).
 */

/** The side menu. `path` is under the admin's base (/admin, or /dev/admin). */
export const ADMIN_NAV = [{ path: "/evenements", label: "Événements" }] as const;

/** The tabs of an event's sheet, by their address. */
export const EVENT_TABS = [
  { slug: "vue-d-ensemble", label: "Vue d'ensemble" },
  { slug: "acces", label: "Accès" },
  { slug: "tirage", label: "Tirage" },
  { slug: "donnees", label: "Données" },
] as const;

export type EventTab = (typeof EVENT_TABS)[number]["slug"];

export const DEFAULT_TAB: EventTab = "vue-d-ensemble";

export const isEventTab = (value: string): value is EventTab =>
  EVENT_TABS.some((tab) => tab.slug === value);

export const eventHref = (base: string, eventId: string, tab: EventTab = DEFAULT_TAB) =>
  `${base}/evenements/${eventId}/${tab}`;

/** The list's last view, so "Événements" from a sheet finds it again. */
export const LIST_VIEW_KEY = "admin-list-view";

/** The operator link of a just-created event: shown once, on its sheet. */
export const freshLinkKey = (eventId: string) => `admin-operator-link:${eventId}`;
