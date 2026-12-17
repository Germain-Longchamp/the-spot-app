"use server";

import { adminSession } from "@/lib/admin/access";
import {
  createEvent,
  CreateEventInput,
  CreateEventResult,
  FrameTitleResult,
  resetOperatorLink,
  setFrameAmbiance,
  setFrameTitle,
  setOfferedAmbiances,
  type FrameAmbianceResult,
  type OfferedAmbiancesResult,
} from "@/lib/admin/events";
import { ExportResult, prepareExport } from "@/lib/admin/export";
import {
  setFrameTitleLock,
  setPhotoFilters,
  setPhotoImport,
  type FrameTitleLockResult,
  type PhotoFiltersResult,
  type PhotoImportResult,
} from "@/lib/admin/events";
import { setAmbianceImage, type AmbianceImageResult } from "@/lib/admin/frame-style";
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

/** Photo import offered to the guests, or not (SCRUM-92). */
export async function setPhotoImportAction(
  eventId: string,
  enabled: boolean,
): Promise<PhotoImportResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setPhotoImport(createAdminClient(), session.user.id, eventId, enabled);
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

/** The default ambiance of the prints (SCRUM-90). */
export async function setFrameAmbianceAction(
  eventId: string,
  ambiance: string,
): Promise<FrameAmbianceResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setFrameAmbiance(createAdminClient(), session.user.id, eventId, ambiance);
}

/** The ambiances offered to the guests (SCRUM-90). */
export async function setOfferedAmbiancesAction(
  eventId: string,
  ambiances: string[],
): Promise<OfferedAmbiancesResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  return setOfferedAmbiances(createAdminClient(), session.user.id, eventId, ambiances);
}

/**
 * The admin's own image, « Personnalisée » (SCRUM-90). A form, so that the
 * image travels as a file: "image" and, optionally, "makeDefault".
 */
export async function setAmbianceImageAction(
  eventId: string,
  form: FormData,
): Promise<AmbianceImageResult | { kind: "denied" }> {
  const session = await adminSession();
  if (session.kind !== "admin") return { kind: "denied" };
  const image = form.get("image");
  return setAmbianceImage(createAdminClient(), session.user.id, eventId, {
    image: image instanceof Blob && image.size > 0 ? image : null,
    makeDefault: form.get("makeDefault") === "true",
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
