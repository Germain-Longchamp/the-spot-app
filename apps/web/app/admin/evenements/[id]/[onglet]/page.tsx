import { redirect } from "next/navigation";
import {
  exportPhotosAction,
  purgeEventAction,
  resetOperatorLinkAction,
  setAmbianceImageAction,
  setFrameAmbianceAction,
  setOfferedAmbiancesAction,
  setPhotoFiltersAction,
  setPhotoImportAction,
  setFrameTitleLockAction,
  setFrameTitleAction,
} from "@/app/admin/actions";
import { EventNotFound } from "@/components/admin/event-not-found";
import { EventSheet } from "@/components/admin/event-sheet";
import { DEFAULT_TAB, isEventTab } from "@/components/admin/nav";
import { adminSession } from "@/lib/admin/access";
import { AdminEvent, eventOverview, frameBackgroundUrl, getEvent } from "@/lib/admin/events";
import type { EventOverview } from "@/lib/admin/overview";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const actions = {
  onReset: resetOperatorLinkAction,
  onFrameTitle: setFrameTitleAction,
  onFrameAmbiance: setFrameAmbianceAction,
  onOfferedAmbiances: setOfferedAmbiancesAction,
  onAmbianceImage: setAmbianceImageAction,
  onPhotoFilters: setPhotoFiltersAction,
  onPhotoImport: setPhotoImportAction,
  onFrameTitleLock: setFrameTitleLockAction,
  onExport: exportPhotosAction,
  onPurge: purgeEventAction,
};

export default async function EventTabPage({ params }: { params: { id: string; onglet: string } }) {
  if ((await adminSession()).kind !== "admin") return null;
  if (!isEventTab(params.onglet)) redirect(`/admin/evenements/${encodeURIComponent(params.id)}/${DEFAULT_TAB}`);

  const client = createAdminClient();
  let event: AdminEvent | null;
  try {
    event = await getEvent(client, params.id);
  } catch {
    return <EventNotFound base="/admin" failed />;
  }
  if (!event) return <EventNotFound base="/admin" />;
  if (params.onglet === "tirage") {
    event = { ...event, frameBackgroundUrl: await frameBackgroundUrl(client, event.frameStyle.backgroundPath) };
  }

  let overview: EventOverview | "error" | null = null;
  if (params.onglet === "vue-d-ensemble") {
    try {
      overview = (await eventOverview(client, event.id)) ?? "error";
    } catch {
      overview = "error";
    }
  }

  return <EventSheet base="/admin" event={event} tab={params.onglet} overview={overview} actions={actions} />;
}
