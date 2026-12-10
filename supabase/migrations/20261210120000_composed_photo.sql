-- SCRUM-79 — Every photo keeps its print: the texts and font of its band are
-- stored on the photo when it is sent, printed or not, and the server makes
-- the whole page once (photo, Polaroid borders, band), with the agent's own
-- code. The gallery, the operator panel, downloads and the export use that
-- page; photos sent before this version keep their bare file.
-- Additive: new columns, a third register_photo, the trigger of print_jobs,
-- a wider gallery view, one storage policy; operator_delete_photo, the purge
-- and the export keep their signatures and grants.

alter table public.photos
  add column frame_line1 text,
  add column frame_line2 text,
  add column frame_font text
    constraint photos_frame_font_check
    check (frame_font is null or frame_font in ('inter', 'abril', 'dancing', 'courier')),
  -- The whole page and its thumbnail, beside the photo; null until made.
  add column print_path text,
  add column print_thumb_path text;

-- A new photo takes the event's frame text and font of the moment, unless it
-- brings its own text. Null on the photos sent before: they have no page.
create function public.photos_snapshot_frame() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.frame_line1 is null then
    select coalesce(frame_title, name) into new.frame_line1
    from public.events
    where id = new.event_id;
  end if;
  if new.frame_font is null then
    select frame_font into new.frame_font
    from public.events
    where id = new.event_id;
  end if;
  return new;
end;
$$;

create trigger photos_snapshot_frame
  before insert on public.photos
  for each row execute function public.photos_snapshot_frame();

revoke all on function public.photos_snapshot_frame() from public, anon, authenticated;

-- A print asked without texts (from the gallery, later) takes the photo's,
-- so the paper matches the page shown; then, as before, the event's.
create or replace function public.print_jobs_snapshot_frame() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_photo public.photos;
begin
  select * into v_photo from public.photos where id = new.photo_id;
  if new.frame_line1 is null and new.frame_line2 is null and v_photo.frame_line1 is not null then
    new.frame_line1 := v_photo.frame_line1;
    new.frame_line2 := v_photo.frame_line2;
  end if;
  if new.frame_line1 is null then
    select coalesce(frame_title, name) into new.frame_line1
    from public.events
    where id = new.event_id;
  end if;
  if new.frame_font is null then
    new.frame_font := v_photo.frame_font;
  end if;
  if new.frame_font is null then
    select frame_font into new.frame_font
    from public.events
    where id = new.event_id;
  end if;
  return new;
end;
$$;

-- register_photo with the band's texts (SCRUM-79). The ten-argument one stays
-- for phones still on the previous version; no default values on the new
-- arguments, so PostgREST never finds two candidates.
create function public.register_photo(
  p_photo_id uuid,
  p_event_id uuid,
  p_published boolean,
  p_with_thumb boolean,
  p_width integer,
  p_height integer,
  p_crop_x double precision,
  p_crop_y double precision,
  p_crop_w double precision,
  p_crop_h double precision,
  p_frame_line1 text,
  p_frame_line2 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest_id uuid;
  v_status public.event_status;
  v_gallery boolean;
  v_owner uuid;
  v_folder text;
  v_given integer;
  v_line1 text := nullif(btrim(coalesce(p_frame_line1, '')), '');
  v_line2 text := nullif(btrim(coalesce(p_frame_line2, '')), '');
begin
  -- 30 characters a line (SCRUM-61), checked here whatever the phone sent.
  if char_length(coalesce(v_line1, '')) > 30 or char_length(coalesce(v_line2, '')) > 30 then
    return jsonb_build_object('result', 'invalid_frame_text');
  end if;

  select id into v_guest_id
  from public.guests
  where event_id = p_event_id and auth_user_id = auth.uid();

  if v_guest_id is null then
    return jsonb_build_object('result', 'refused');
  end if;

  -- The zone: all of it or none, inside the photo, 4:5 give or take 1 %.
  v_given := num_nonnulls(p_width, p_height, p_crop_x, p_crop_y, p_crop_w, p_crop_h);
  if v_given not in (0, 6)
    or (v_given = 6 and not (
      p_width > 0 and p_height > 0
      and p_crop_x >= 0 and p_crop_y >= 0 and p_crop_w > 0 and p_crop_h > 0
      and p_crop_x + p_crop_w <= 1.000001 and p_crop_y + p_crop_h <= 1.000001
      and abs((p_crop_w * p_width) / (p_crop_h * p_height) / 0.8 - 1) <= 0.01
    ))
  then
    return jsonb_build_object('result', 'invalid_crop');
  end if;

  select status, gallery_enabled into v_status, v_gallery
  from public.events
  where id = p_event_id;

  if v_status <> 'open' then
    return jsonb_build_object('result', 'event_closed');
  end if;

  v_folder := p_event_id || '/' || v_guest_id || '/';

  -- Line 1 left empty: the trigger puts the event's frame text (SCRUM-62).
  insert into public.photos
    (id, event_id, guest_id, storage_path, thumb_path, is_published,
     width, height, crop_x, crop_y, crop_w, crop_h, frame_line1, frame_line2)
  values (
    p_photo_id,
    p_event_id,
    v_guest_id,
    v_folder || p_photo_id || '.jpg',
    case when p_with_thumb then v_folder || p_photo_id || '-thumb.jpg' end,
    coalesce(p_published, false) and v_gallery,
    p_width, p_height, p_crop_x, p_crop_y, p_crop_w, p_crop_h,
    v_line1, v_line2
  )
  on conflict do nothing;

  select guest_id into v_owner from public.photos where id = p_photo_id;

  if v_owner <> v_guest_id then
    return jsonb_build_object('result', 'refused');
  end if;

  return jsonb_build_object('result', 'created');
end;
$$;

revoke all on function public.register_photo(
  uuid, uuid, boolean, boolean, integer, integer,
  double precision, double precision, double precision, double precision, text, text
) from public, anon, authenticated;
grant execute on function public.register_photo(
  uuid, uuid, boolean, boolean, integer, integer,
  double precision, double precision, double precision, double precision, text, text
) to authenticated;

-- The gallery view gains the page's paths, at the end (a view only grows).
create or replace view public.gallery_photos
with (security_invoker = true)
as
select
  p.id,
  p.event_id,
  p.storage_path,
  p.thumb_path,
  p.is_published,
  p.created_at,
  exists (
    select 1
    from public.guests g
    where g.id = p.guest_id
      and g.auth_user_id = (select auth.uid())
  ) as is_mine,
  p.print_path,
  p.print_thumb_path
from public.photos p
where p.deleted_at is null;

-- The page of a shared photo, for the other guests, as its photo
-- (photos_read_gallery). The author reads it through their own folder.
create policy photos_read_gallery_print on storage.objects
  for select to authenticated
  using (
    bucket_id = 'photos'
    and exists (
      select 1 from public.photos p
      where (p.print_path = name or p.print_thumb_path = name)
        and p.is_published
        and public.gallery_open_to_me(p.event_id)
    )
  );

-- Removing a photo removes its page too, and the texts it carried.
create or replace function public.operator_delete_photo(
  p_event_id uuid,
  p_photo_id uuid
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_photo public.photos;
  v_paths jsonb;
begin
  select * into v_photo
  from public.photos
  where id = p_photo_id and event_id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  v_paths := to_jsonb(array_remove(array[
    v_photo.storage_path, v_photo.thumb_path, v_photo.print_path, v_photo.print_thumb_path
  ], null));

  if v_photo.deleted_at is not null then
    return jsonb_build_object('result', 'already_deleted', 'paths', v_paths);
  end if;

  if exists (
    select 1 from public.print_jobs
    where photo_id = p_photo_id
      and status in ('PENDING', 'PRINTING', 'STUCK', 'FAILED')
  ) then
    return jsonb_build_object('result', 'print_in_progress');
  end if;

  update public.photos
  set deleted_at = now(), is_published = false, frame_line1 = null, frame_line2 = null
  where id = p_photo_id;

  -- The guest's texts go with the photo (SCRUM-61): possibly personal.
  update public.print_jobs
  set frame_line1 = null, frame_line2 = null
  where photo_id = p_photo_id;

  insert into public.operator_actions (event_id, action, target_id)
  values (p_event_id, 'delete_photo', p_photo_id);

  return jsonb_build_object('result', 'applied', 'paths', v_paths);
end;
$$;

-- The purge deletes the pages with the photos.
create or replace function public.admin_purge_event_start(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_confirm_name text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
  v_paths jsonb;
begin
  select * into v_event from public.events where id = p_event_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_event.purged_at is not null then
    return jsonb_build_object('result', 'already_purged');
  end if;
  if v_event.status = 'open' then
    return jsonb_build_object('result', 'open');
  end if;
  if btrim(coalesce(p_confirm_name, '')) <> btrim(v_event.name) then
    return jsonb_build_object('result', 'wrong_name');
  end if;

  update public.events
  set purge_started_at = coalesce(purge_started_at, now())
  where id = p_event_id;

  select coalesce(jsonb_agg(path order by path), '[]'::jsonb)
    into v_paths
  from (
    select storage_path as path from public.photos where event_id = p_event_id
    union
    select thumb_path from public.photos where event_id = p_event_id and thumb_path is not null
    union
    select print_path from public.photos where event_id = p_event_id and print_path is not null
    union
    select print_thumb_path from public.photos where event_id = p_event_id and print_thumb_path is not null
  ) files;

  return jsonb_build_object('result', 'started', 'paths', v_paths);
end;
$$;

-- The export takes each photo's page; its bare file only when it has none
-- (sent before this version, or the page could not be made).
create or replace function public.admin_export_photos(
  p_admin_user_id uuid,
  p_event_id uuid
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
  v_photos jsonb;
begin
  select * into v_event from public.events where id = p_event_id;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('path', coalesce(p.print_path, p.storage_path), 'created_at', p.created_at)
             order by p.created_at, p.id
           ),
           '[]'::jsonb
         )
    into v_photos
  from public.photos p
  where p.event_id = p_event_id
    and p.deleted_at is null;

  if jsonb_array_length(v_photos) > 0 then
    insert into public.admin_actions (event_id, action, admin_user_id)
    values (p_event_id, 'export_photos', p_admin_user_id);
  end if;

  return jsonb_build_object(
    'result', 'applied',
    'event_name', v_event.name,
    'event_date', v_event.event_date,
    'photos', v_photos
  );
end;
$$;
