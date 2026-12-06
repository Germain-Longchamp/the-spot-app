import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID } from "@/lib/admin/events-input";

/**
 * Purging a closed event (SCRUM-35): files first, then rows. Irreversible.
 * The database marks the event and hands over its files; every file left in
 * the event's folder goes too, even without a row (a photo sent halfway).
 * Stopped halfway, the purge is simply started again.
 */

export interface PurgeReport {
  photos: number;
  prints: number;
  guests: number;
  files: number;
}

export type PurgeResult =
  | { kind: "purged"; report: PurgeReport }
  /** The event is still open: it must be closed first. */
  | { kind: "open" }
  /** The typed name is not the event's: nothing was deleted. */
  | { kind: "wrong_name" }
  | { kind: "already_purged" }
  /** Some files could not be deleted: nothing else was; start again. */
  | { kind: "interrupted" }
  | { kind: "error" };

/** Storage lists at most this many entries per call. */
const LIST_PAGE = 1000;
/** Files deleted per call. */
const REMOVE_BATCH = 500;

type Bucket = ReturnType<SupabaseClient["storage"]["from"]>;

async function listAll(bucket: Bucket, prefix: string) {
  const entries: { name: string; id: string | null }[] = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await bucket.list(prefix, { limit: LIST_PAGE, offset });
    if (error || !data) throw new Error("list");
    entries.push(...data);
    if (data.length < LIST_PAGE) return entries;
  }
}

/** Every file under "<event id>/": photos sit in one folder per guest. */
async function filesInFolder(bucket: Bucket, eventId: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await listAll(bucket, eventId)) {
    // A folder has no id; a file does.
    if (entry.id) {
      files.push(`${eventId}/${entry.name}`);
      continue;
    }
    for (const file of await listAll(bucket, `${eventId}/${entry.name}`)) {
      if (file.id) files.push(`${eventId}/${entry.name}/${file.name}`);
    }
  }
  return files;
}

export async function purgeEvent(
  client: SupabaseClient,
  adminUserId: string,
  eventId: string,
  confirmName: string,
): Promise<PurgeResult> {
  if (!UUID.test(eventId)) return { kind: "error" };

  const start = await client.rpc("admin_purge_event_start", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_confirm_name: confirmName,
  });
  const result = start.data?.result as string | undefined;
  if (start.error || !result) return { kind: "error" };
  if (result === "open" || result === "wrong_name" || result === "already_purged") {
    return { kind: result };
  }
  if (result !== "started") return { kind: "error" };

  // From here the event is marked: any failure is "interrupted", to resume.
  let files = 0;
  try {
    const bucket = client.storage.from("photos");
    const paths = new Set<string>((start.data.paths ?? []) as string[]);
    for (const path of await filesInFolder(bucket, eventId)) paths.add(path);

    const all = Array.from(paths);
    for (let i = 0; i < all.length; i += REMOVE_BATCH) {
      const removed = await bucket.remove(all.slice(i, i + REMOVE_BATCH));
      if (removed.error) return { kind: "interrupted" };
      // Storage lists the files it found; a file already gone is not counted.
      files += removed.data?.length ?? 0;
    }
  } catch {
    return { kind: "interrupted" };
  }

  const finish = await client.rpc("admin_purge_event_finish", {
    p_admin_user_id: adminUserId,
    p_event_id: eventId,
    p_files: files,
  });
  if (finish.error) return { kind: "interrupted" };
  if (finish.data?.result === "already_purged") return { kind: "already_purged" };
  if (finish.data?.result !== "purged") return { kind: "interrupted" };
  return { kind: "purged", report: finish.data.report as PurgeReport };
}
