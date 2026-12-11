"use server";

import { makePhotoPage, type PageStore, type PhotoPageRow } from "@/lib/print/photo-page";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Makes the whole page of a guest's photo (SCRUM-79), once it is sent. Only
 * its author may ask: the guest's session proves it. Answers nothing useful
 * to anyone else, and never fails the guest's flow: the bare photo shows
 * until the page exists.
 */
export async function makeMyPhotoPage(photoId: string, accessToken: string): Promise<boolean> {
  if (!UUID.test(photoId) || !accessToken) return false;
  // No server key (tests, a local copy without it): the bare photo shows.
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const client = createAdminClient();

  const { data: user, error } = await client.auth.getUser(accessToken);
  if (error || !user.user) return false;
  const { data: owner } = await client
    .from("photos")
    .select("id, guests!inner(auth_user_id)")
    .eq("id", photoId)
    .eq("guests.auth_user_id", user.user.id)
    .maybeSingle();
  if (!owner) return false;

  const store: PageStore = {
    async load(id) {
      const { data } = await client
        .from("photos")
        .select(
          "id, storage_path, frame_line1, frame_line2, frame_font, frame_background, frame_background_path, frame_text_color, crop_x, crop_y, crop_w, crop_h, print_path, deleted_at"
        )
        .eq("id", id)
        .maybeSingle();
      return (data as PhotoPageRow | null) ?? null;
    },
    async download(path) {
      const { data } = await client.storage.from("photos").download(path);
      return data ? Buffer.from(await data.arrayBuffer()) : null;
    },
    async upload(path, file) {
      const { error: failed } = await client.storage
        .from("photos")
        .upload(path, file, { contentType: "image/jpeg", upsert: true });
      return !failed;
    },
    async record(id, page, thumb) {
      const { data } = await client
        .from("photos")
        .update({ print_path: page, print_thumb_path: thumb })
        .eq("id", id)
        .is("print_path", null)
        .is("deleted_at", null)
        .select("id");
      return Boolean(data?.length);
    },
  };

  const result = await makePhotoPage(store, photoId);
  return result === "made" || result === "already";
}
