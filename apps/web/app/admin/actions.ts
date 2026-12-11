"use server";

import { adminSession } from "@/lib/admin/access";
import {
  createEvent,
  CreateEventInput,
  CreateEventResult,
  FrameFontResult,
  FrameTitleResult,
  resetOperatorLink,
  setFrameFont,
  setFrameTitle,
} from "@/lib/admin/events";
import { ExportResult, prepareExport } from "@/lib/admin/export";
import {
  setFrameTitleLock,
  setPhotoFilters,
  type FrameStyleResult,
  type FrameTitleLockResult,
  type PhotoFiltersResult,
} from "@/lib/admin/events";
import { setFrameStyle } from "@/lib/admin/frame-style";
import { PurgeResult, purgeEvent } from "@/lib/admin/purge";
import { createAdminClient } from "@/lib/supabase/admin";

/** The session is checked on every action, not only when the page opens. */
export async function createEventAction(
  input: CreateEventInput,
): Promise<CreateEventResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return createEvent(createAdminClient(), session.user.id, input);
}

export async function resetOperatorLinkAction(
  eventId: string,
): Promise<{ operatorPath: string } | { kind: "denied" } | null> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return resetOperatorLink(createAdminClient(), session.user.id, eventId);
}

export async function setFrameTitleAction(
  eventId: string,
  title: string,
): Promise<FrameTitleResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setFrameTitle(createAdminClient(), session.user.id, eventId, title);
}

export async function setFrameFontAction(
  eventId: string,
  font: string,
): Promise<FrameFontResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setFrameFont(createAdminClient(), session.user.id, eventId, font);
}

/** The photo filters offered to the guests, or not (SCRUM-86). */
export async function setPhotoFiltersAction(
  eventId: string,
  enabled: boolean,
): Promise<PhotoFiltersResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setPhotoFilters(createAdminClient(), session.user.id, eventId, enabled);
}

/** The title locked for the guests, or not (SCRUM-87). */
export async function setFrameTitleLockAction(
  eventId: string,
  locked: boolean,
): Promise<FrameTitleLockResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setFrameTitleLock(createAdminClient(), session.user.id, eventId, locked);
}

/**
 * The paper and the texts' colour (SCRUM-85). A form, so that the image
 * travels as a file: "background", "textColor" and, optionally, "image".
 */
export async function setFrameStyleAction(
  eventId: string,
  form: FormData,
): Promise<FrameStyleResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  const image = form.get("image");
  return setFrameStyle(createAdminClient(), session.user.id, eventId, {
    background: String(form.get("background") ?? ""),
    textColor: String(form.get("textColor") ?? ""),
    image: image instanceof Blob && image.size > 0 ? image : null,
  });
}

/** The photo list and its short-lived links; the browser builds the zip. */
export async function exportPhotosAction(
  eventId: string,
): Promise<ExportResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return prepareExport(createAdminClient(), session.user.id, eventId);
}

/** Irreversible: deletes the photos, prints, guests and settings of a closed event. */
export async function purgeEventAction(
  eventId: string,
  confirmName: string,
): Promise<PurgeResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return purgeEvent(createAdminClient(), session.user.id, eventId, confirmName);
}
