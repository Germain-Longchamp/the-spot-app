import { createEventAction } from "@/app/admin/actions";
import { EventsList } from "@/components/admin/events-list";
import { adminSession } from "@/lib/admin/access";
import { EventPage, listEventsPage } from "@/lib/admin/events";
import { parseListQuery } from "@/lib/admin/list-query";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  // Nothing is read without an admin session (the layout shows the login).
  if ((await adminSession()).kind !== "admin") return null;

  const query = parseListQuery(searchParams);
  let page: EventPage | null = null;
  try {
    page = await listEventsPage(createAdminClient(), query);
  } catch {
    page = null;
  }
  return <EventsList base="/admin" query={query} page={page} onCreate={createEventAction} />;
}
