import type { SupabaseClient } from "@supabase/supabase-js";
import { makeMyPhotoPage } from "@/app/e/[token]/actions";
import type { AlbumItem } from "@/lib/guest/album";

/** Asked once per photo and per visit: the album refreshes every few seconds. */
const asked = new Set<string>();

/**
 * A photo whose whole page was not made when it was sent (lost connection,
 * server busy) gets it now (SCRUM-79). Never waited for, never shown.
 */
export function askMissingPages(supabase: SupabaseClient, items: AlbumItem[]): void {
  const missing = items.filter((item) => item.needsPage && !asked.has(item.photoId));
  if (!missing.length) return;
  missing.forEach((item) => asked.add(item.photoId));
  supabase.auth
    .getSession()
    .then(({ data }) => {
      const token = data.session?.access_token;
      if (!token) return;
      for (const item of missing) makeMyPhotoPage(item.photoId, token).catch(() => {});
    })
    .catch(() => {});
}
