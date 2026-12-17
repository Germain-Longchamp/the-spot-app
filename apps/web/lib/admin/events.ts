import { randomBytes, randomInt } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CreateEventInput,
  MAX_FRAME_TITLE_LENGTH,
  UUID,
  validateEventInput,
} from "@/lib/admin/events-input";
import {
  BAND,
  cleanLine,
  FRAME_FONTS,
  frameBackgroundOf,
  frameFontOf,
  frameTextColorOf,
  type FrameBackground,
  type FrameFont,
  type FrameTextColor,
} from "@/lib/print/layout";
import { hashOperatorToken } from "@/lib/operator/access";
import { ambianceList, ambianceOf, type AmbianceId } from "@/lib/print/ambiances";
import { PAGE_SIZE, type EventState, type ListQuery } from "@/lib/admin/list-query";
import type { EventOverview } from "@/lib/admin/overview";

export type { CreateEventInput };

// Same rules as scripts/event-lib.mjs. No 0/O or 1/I/L: the code is read on a
// poster and typed on a phone.
const SHORT_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const SHORT_CODE_LENGTH = 6;
const MAX_ATTEMPTS = 5;

export const generateAccessToken = () => randomBytes(32).toString("base64url");
export const generateOperatorToken = () => randomBytes(32).toString("base64url");

export function generateShortCode(): string {
  return Array.from(
    { length: SHORT_CODE_LENGTH },
    () => SHORT_CODE_ALPHABET[randomInt(SHORT_CODE_ALPHABET.length)],
  ).join("");
}

export interface AdminEvent {
  id: string;
  name: string;
  eventDate: string | null;
  open: boolean;
  accessPath: string;
  shortCode: string;
  createdAt: string;
  /** Line 1 of the print's band; null: the event's name (SCRUM-62). */
  frameTitle: string | null;
  /** The title's font on the print (SCRUM-72). */
  frameFont: FrameFont;
  /** The paper and the texts' colour of the prints (SCRUM-85). */
  frameStyle: FrameStyle;
  /** The guests may choose a filter for their photo (SCRUM-86). */
  photoFilters: boolean;
  /** SCRUM-92: the guests may import a photo (off by default). */
  photoImport: boolean;
  /** The guests may not change the title, only the second line (SCRUM-87). */
  frameTitleLocked: boolean;
  /** The default ambiance of the prints; null: the event's own style (SCRUM-88, 90). */
  frameAmbiance: AmbianceId | null;
  /** The ambiances the guests may choose besides the default one (SCRUM-90). */
  offeredAmbiances: AmbianceId[];
  /** A short-lived link to the background image, for the preview; set by the page. */
  frameBackgroundUrl?: string | null;
  /** A purge was started but did not finish: it must be started again (SCRUM-35). */
  purging: boolean;
  /** When its data was deleted; only a bare row is left (SCRUM-35). */
  purgedAt: string | null;
}

export type CreateEventResult =
  | { kind: "created" | "existing"; event: AdminEvent; operatorPath: string }
  | { kind: "invalid"; message: string }
  | { kind: "error" };

interface EventRow {
  id: string;
  name: string;
  event_date: string | null;
  status: string;
  access_token: string;
  short_code: string;
  created_at: string;
  frame_title: string | null;
  frame_font: string | null;
  frame_background: string | null;
  frame_background_path: string | null;
  frame_text_color: string | null;
  photo_filters: boolean | null;
  photo_import: boolean | null;
  frame_title_locked: boolean | null;
  frame_ambiance: string | null;
  offered_ambiances: string[] | null;
  purge_started_at: string | null;
  purged_at: string | null;
}

const COLUMNS =
  "id, name, event_date, status, access_token, short_code, created_at, frame_title, frame_font, frame_background, frame_background_path, frame_text_color, photo_filters, photo_import, frame_title_locked, frame_ambiance, offered_ambiances, purge_started_at, purged_at";

function toAdminEvent(row: EventRow): AdminEvent {
  return {
    id: row.id,
    name: row.name,
    eventDate: row.event_date,
    open: row.status === "open",
    accessPath: `/e/${row.access_token}`,
    shortCode: row.short_code,
    createdAt: row.created_at,
    frameTitle: row.frame_title,
    frameFont: frameFontOf(row.frame_font),
    frameStyle: {
      background: frameBackgroundOf(row.frame_background),
      backgroundPath: row.frame_background_path,
      textColor: frameTextColorOf(row.frame_text_color),
    },
    photoFilters: row.photo_filters !== false,
    photoImport: row.photo_import === true,
    frameTitleLocked: row.frame_title_locked === true,
    frameAmbiance: ambianceOf(row.frame_ambiance),
    offeredAmbiances: ambianceList(row.offered_ambiances),
    purging: row.purge_started_at !== null && row.purged_at === null,
    purgedAt: row.purged_at,
  };
}

/** Upcoming and recent first: by date, then by creation, newest first. */
export async function listEvents(client: SupabaseClient): Promise<AdminEvent[]> {
  const { data, error } = await client
    .from("events")
    .select(COLUMNS)
    .order("event_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data as EventRow[]).map(toAdminEvent);
}

/**
 * Creates the event and its operator link. The operator link is returned once,
 * here: only its hash is stored. Retried with new codes on a collision.
 */
export async function createEvent(
  client: SupabaseClient,
  adminUserId: string,
  input: CreateEventInput,
): Promise<CreateEventResult> {
  const message = validateEventInput(input);
  if (message) return { kind: "invalid", message };

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const operatorToken = generateOperatorToken();
    const { data, error } = await client.rpc("admin_create_event", {
      p_admin_user_id: adminUserId,
      p_creation_key: input.creationKey,
      p_name: input.name.trim(),
      p_event_date: input.date || null,
      p_access_token: generateAccessToken(),
      p_short_code: generateShortCode(),
      p_operator_token_hash: hashOperatorToken(operatorToken),
    });
    if (error) return { kind: "error" };
    if (data?.result === "collision") continue;
    if (data?.result === "invalid") {
      return { kind: "invalid", message: "Donnez un nom à l'événement." };
    }
    if (data?.result !== "created" && data?.result !== "existing") return { kind: "error" };

    const row = await client.from("events").select(COLUMNS).eq("id", data.event_id).single();
    if (row.error) return { kind: "error" };
    return {
      kind: data.result,
      event: toAdminEvent(row.data as EventRow),
      operatorPath: `/operateur/${operatorToken}`,
    };
  }
  return { kind: "error" };
}

/** A new operator link: the old one stops working at once. */
export async function resetOperatorLink(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
): Promise<{ operatorPath: string } | null> {
  if (!UUID.test(eventId)) return null;
  const operatorToken = generateOperatorToken();
  const { data, error } = await client.rpc("admin_reset_operator_link", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_operator_token_hash: hashOperatorToken(operatorToken),
  });
  if (error || data?.result !== "applied") return null;
  return { operatorPath: `/operateur/${operatorToken}` };
}

export type FrameTitleResult =
  | { kind: "applied"; frameTitle: string | null }
  | { kind: "invalid"; message: string }
  | { kind: "error" };

/**
 * The text printed on line 1 of the band (SCRUM-62). Cleaned as the print
 * cleans it (no emojis); empty: back to the event's name. Traced.
 */
export async function setFrameTitle(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  title: string,
): Promise<FrameTitleResult> {
  if (!UUID.test(eventId)) return { kind: "error" };
  const clean = cleanLine(title, BAND.line1);
  if (Array.from(clean).length > MAX_FRAME_TITLE_LENGTH) {
    return {
      kind: "invalid",
      message: `Le texte est trop long (${MAX_FRAME_TITLE_LENGTH} caractères au plus).`,
    };
  }
  const { data, error } = await client.rpc("admin_set_frame_title", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_frame_title: clean,
  });
  if (error || data?.result !== "applied") return { kind: "error" };
  return { kind: "applied", frameTitle: data.frame_title ?? null };
}

export type FrameFontResult = { kind: "applied"; frameFont: FrameFont } | { kind: "error" };

/** The title's font on the next prints (SCRUM-72), among the closed list. Traced. */
export async function setFrameFont(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  font: string,
): Promise<FrameFontResult> {
  if (!UUID.test(eventId) || !Object.prototype.hasOwnProperty.call(FRAME_FONTS, font)) {
    return { kind: "error" };
  }
  const { data, error } = await client.rpc("admin_set_frame_font", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_frame_font: font,
  });
  if (error || data?.result !== "applied") return { kind: "error" };
  return { kind: "applied", frameFont: frameFontOf(data.frame_font) };
}

export type PhotoFiltersResult = { kind: "applied"; photoFilters: boolean } | { kind: "error" };

/** Offers the photo filters to the event's guests, or not (SCRUM-86). Traced. */
export async function setPhotoFilters(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  enabled: boolean,
): Promise<PhotoFiltersResult> {
  if (!UUID.test(eventId) || typeof enabled !== "boolean") return { kind: "error" };
  const { data, error } = await client.rpc("admin_set_photo_filters", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_enabled: enabled,
  });
  if (error || data?.result !== "applied") return { kind: "error" };
  return { kind: "applied", photoFilters: data.photo_filters === true };
}

export type PhotoImportResult = { kind: "applied"; photoImport: boolean } | { kind: "error" };

/** Lets the event's guests import a photo, or not (SCRUM-92). Traced. */
export async function setPhotoImport(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  enabled: boolean,
): Promise<PhotoImportResult> {
  if (!UUID.test(eventId) || typeof enabled !== "boolean") return { kind: "error" };
  const { data, error } = await client.rpc("admin_set_photo_import", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_enabled: enabled,
  });
  if (error || data?.result !== "applied") return { kind: "error" };
  return { kind: "applied", photoImport: data.photo_import === true };
}

export type FrameAmbianceResult = { kind: "applied"; frameAmbiance: AmbianceId } | { kind: "error" };

/** The default ambiance of the event's prints (SCRUM-90). Traced. */
export async function setFrameAmbiance(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  ambiance: string,
): Promise<FrameAmbianceResult> {
  const id = ambianceOf(ambiance);
  if (!UUID.test(eventId) || !id) return { kind: "error" };
  const { data, error } = await client.rpc("admin_set_frame_ambiance", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_ambiance: id,
  });
  const applied = ambianceOf(data?.frame_ambiance);
  if (error || data?.result !== "applied" || !applied) return { kind: "error" };
  return { kind: "applied", frameAmbiance: applied };
}

export type OfferedAmbiancesResult = { kind: "applied"; offeredAmbiances: AmbianceId[] } | { kind: "error" };

/** The ambiances offered to the event's guests (SCRUM-90). Traced. */
export async function setOfferedAmbiances(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  ambiances: string[],
): Promise<OfferedAmbiancesResult> {
  if (!UUID.test(eventId) || !Array.isArray(ambiances) || ambiances.some((a) => !ambianceOf(a))) {
    return { kind: "error" };
  }
  const { data, error } = await client.rpc("admin_set_offered_ambiances", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_ambiances: ambiances,
  });
  if (error || data?.result !== "applied") return { kind: "error" };
  return { kind: "applied", offeredAmbiances: ambianceList(data.offered_ambiances) };
}

export type FrameTitleLockResult = { kind: "applied"; frameTitleLocked: boolean } | { kind: "error" };

/** Locks the title for the event's guests, or not (SCRUM-87). Traced. */
export async function setFrameTitleLock(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  locked: boolean,
): Promise<FrameTitleLockResult> {
  if (!UUID.test(eventId) || typeof locked !== "boolean") return { kind: "error" };
  const { data, error } = await client.rpc("admin_set_frame_title_lock", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_locked: locked,
  });
  if (error || data?.result !== "applied") return { kind: "error" };
  return { kind: "applied", frameTitleLocked: data.frame_title_locked === true };
}

/** The paper and the texts' colour of an event's prints (SCRUM-85). */
export interface FrameStyle {
  background: FrameBackground;
  /** The last image sent, kept when a plain paper is chosen; null: none yet. */
  backgroundPath: string | null;
  textColor: FrameTextColor;
}

export type FrameStyleResult =
  | { kind: "applied"; style: FrameStyle; backgroundUrl: string | null }
  | { kind: "invalid"; message: string }
  | { kind: "error" };

/** A link to the background image, for the admin's preview (one hour). */
export async function frameBackgroundUrl(client: SupabaseClient, path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await client.storage.from("photos").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

// ── SCRUM-74: the list, one event, its figures ─────────────────────────────

export type { EventState, ListQuery } from "@/lib/admin/list-query";

/** Where an event stands, as the list and the sheet say it. */
export function stateOf(event: Pick<AdminEvent, "open" | "purging" | "purgedAt">): EventState {
  if (event.purgedAt) return "purged";
  if (event.purging) return "purging";
  return event.open ? "open" : "closed";
}

/** A line of the list: numbers and dates only. */
export interface AdminEventRow {
  id: string;
  name: string;
  eventDate: string | null;
  state: EventState;
  shortCode: string;
  photos: number;
  /** Prints that came out. */
  prints: number;
  /** The last photo sent or print requested. */
  lastActivity: string | null;
}

export interface EventPage {
  total: number;
  events: AdminEventRow[];
}

interface ListRow {
  id: string;
  name: string;
  event_date: string | null;
  status: string;
  short_code: string;
  purge_started_at: string | null;
  purged_at: string | null;
  photos: number;
  prints: number;
  last_activity: string | null;
}

/** One page of the list, searched, filtered and sorted in the database. */
export async function listEventsPage(client: SupabaseClient, query: ListQuery): Promise<EventPage> {
  const { data, error } = await client.rpc("admin_list_events", {
    p_search: query.search.trim() || null,
    p_state: query.state,
    p_sort: query.sort,
    p_page: query.page,
    p_page_size: PAGE_SIZE,
  });
  if (error || !data) throw new Error(error?.message ?? "no answer");
  return {
    total: Number(data.total),
    events: (data.events as ListRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      eventDate: row.event_date,
      state: stateOf({
        open: row.status === "open",
        purging: row.purge_started_at !== null && row.purged_at === null,
        purgedAt: row.purged_at,
      }),
      shortCode: row.short_code,
      photos: Number(row.photos),
      prints: Number(row.prints),
      lastActivity: row.last_activity,
    })),
  };
}

/** One event; null when the id is malformed or unknown. */
export async function getEvent(client: SupabaseClient, eventId: string): Promise<AdminEvent | null> {
  if (!UUID.test(eventId)) return null;
  const { data, error } = await client.from("events").select(COLUMNS).eq("id", eventId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toAdminEvent(data as EventRow) : null;
}

/** An event's figures (SCRUM-74); null when the event is unknown. */
export async function eventOverview(client: SupabaseClient, eventId: string): Promise<EventOverview | null> {
  if (!UUID.test(eventId)) return null;
  const { data, error } = await client.rpc("admin_event_overview", { p_event_id: eventId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const prints = data.prints ?? {};
  const n = (key: string) => Number(prints[key] ?? 0);
  return {
    photos: Number(data.photos),
    published: Number(data.published),
    guests: Number(data.guests),
    prints: {
      done: n("DONE"),
      waiting: n("PENDING") + n("PRINTING"),
      failed: n("FAILED") + n("STUCK"),
      cancelled: n("CANCELLED"),
    },
    printLimit: data.print_limit ?? null,
    remaining: data.remaining ?? null,
    lastActivity: data.last_activity ?? null,
    agentLastSeen: data.agent_last_seen ?? null,
    printerState: data.printer_state ?? null,
    printerOnline: data.printer_online === true,
  };
}
