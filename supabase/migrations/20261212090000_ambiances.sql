-- SCRUM-88 — Ambiances: ready-made styles of the print (a paper, a colour
-- for the texts, a font), from a small library. The event may have a default
-- one and offer others to its guests (set by the admin in SCRUM-90); a photo
-- keeps the ambiance it was sent with.
--
-- An ambiance only fills the style columns the photo already has (SCRUM-72,
-- 85): the agent and the server's page read them as before, and the images
-- of the library lie in Storage under ambiances/, read and cached by the
-- agent as an event's image. No change to the agent on the salon's Mac.
--
-- Nothing changes until the admin chooses an ambiance: without one, a photo
-- takes the event's own style, as before.
-- Additive: one table, three columns, a fourth register_photo, the photos'
-- snapshot trigger; join_event and register_photo (12 arguments) keep their
-- signatures and grants.

create table public.ambiances (
  id text primary key,
  label text not null,
  position integer not null unique,
  background text not null
    constraint ambiances_background_check check (background in ('white', 'cream', 'image')),
  -- In the photos bucket; null for a plain paper and for « Personnalisée »,
  -- which takes the event's own image.
  background_path text,
  -- Null for « Personnalisée »: the colour chosen for the event's image.
  text_color text
    constraint ambiances_text_color_check
    check (text_color is null or text_color in ('raspberry', 'ink', 'navy', 'white')),
  font text not null
    constraint ambiances_font_check check (font in ('inter', 'abril', 'dancing', 'courier'))
);

-- The library, as apps/web/lib/print/ambiances.ts (a test checks they match).
-- Colours from the trials of 2026-12-11; fonts as proposed in the story.
insert into public.ambiances (id, label, position, background, background_path, text_color, font) values
  ('classique', 'Classique', 1, 'white', null, 'raspberry', 'inter'),
  ('creme', 'Crème', 2, 'cream', null, 'raspberry', 'inter'),
  ('solaire', 'Solaire', 3, 'image', 'ambiances/solaire.jpg', 'white', 'dancing'),
  ('aube', 'Aube', 4, 'image', 'ambiances/aube.jpg', 'white', 'abril'),
  ('crepuscule', 'Crépuscule', 5, 'image', 'ambiances/crepuscule.jpg', 'white', 'dancing'),
  ('riviera', 'Riviera', 6, 'image', 'ambiances/riviera.jpg', 'white', 'inter'),
  ('sauge', 'Sauge', 7, 'image', 'ambiances/sauge.jpg', 'ink', 'courier'),
  ('nuit_ete', 'Nuit d''été', 8, 'image', 'ambiances/nuit_ete.jpg', 'white', 'abril'),
  ('cerise', 'Cerise', 9, 'image', 'ambiances/cerise.jpg', 'white', 'dancing'),
  ('personnalisee', 'Personnalisée', 10, 'image', null, null, 'inter');

-- A public catalogue: anybody may read it, nobody but a migration writes it.
alter table public.ambiances enable row level security;
create policy ambiances_read on public.ambiances for select to anon, authenticated using (true);
revoke all on public.ambiances from anon, authenticated;
grant select on public.ambiances to anon, authenticated;

alter table public.events
  -- Null: the event's own style (fond, couleur, police), as before.
  add column frame_ambiance text references public.ambiances (id),
  add column offered_ambiances text[] not null default '{}';

alter table public.photos
  add column frame_ambiance text references public.ambiances (id);

-- A new photo: the ambiance asked, if the event offers it (or it is its
-- default), else the event's default; « Personnalisée » only with an image.
-- Without ambiance, the event's style, as before. The title rule of SCRUM-87
-- is kept.
create or replace function public.photos_snapshot_frame() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
  v_ambiance public.ambiances;
  v_choice text := new.frame_ambiance;
begin
  select * into v_event from public.events where id = new.event_id;
  if new.frame_line1 is null or v_event.frame_title_locked then
    new.frame_line1 := coalesce(v_event.frame_title, v_event.name);
  end if;

  if v_choice is not null
    and v_choice is distinct from v_event.frame_ambiance
    and not (v_choice = any (v_event.offered_ambiances))
  then
    v_choice := null;
  end if;
  v_choice := coalesce(v_choice, v_event.frame_ambiance);
  if v_choice = 'personnalisee' and v_event.frame_background_path is null then
    v_choice := null;
  end if;
  if v_choice is not null then
    select * into v_ambiance from public.ambiances where id = v_choice;
    if not found then
      v_choice := null;
    end if;
  end if;
  new.frame_ambiance := v_choice;

  if v_choice is null then
    if new.frame_font is null then
      new.frame_font := v_event.frame_font;
    end if;
    new.frame_background := v_event.frame_background;
    new.frame_background_path := case when v_event.frame_background = 'image'
      then v_event.frame_background_path end;
    new.frame_text_color := v_event.frame_text_color;
  elsif v_choice = 'personnalisee' then
    new.frame_font := v_ambiance.font;
    new.frame_background := 'image';
    new.frame_background_path := v_event.frame_background_path;
    new.frame_text_color := v_event.frame_text_color;
  else
    new.frame_font := v_ambiance.font;
    new.frame_background := v_ambiance.background;
    new.frame_background_path := v_ambiance.background_path;
    new.frame_text_color := v_ambiance.text_color;
  end if;
  return new;
end;
$$;

-- register_photo with the ambiance chosen by the guest (SCRUM-89). No default
-- value on the new argument, so PostgREST never finds two candidates.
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
  p_frame_line2 text,
  p_frame_ambiance text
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

  -- Line 1 left empty: the trigger puts the event's frame text (SCRUM-62);
  -- the ambiance is checked by the trigger (SCRUM-88).
  insert into public.photos
    (id, event_id, guest_id, storage_path, thumb_path, is_published,
     width, height, crop_x, crop_y, crop_w, crop_h, frame_line1, frame_line2, frame_ambiance)
  values (
    p_photo_id,
    p_event_id,
    v_guest_id,
    v_folder || p_photo_id || '.jpg',
    case when p_with_thumb then v_folder || p_photo_id || '-thumb.jpg' end,
    coalesce(p_published, false) and v_gallery,
    p_width, p_height, p_crop_x, p_crop_y, p_crop_w, p_crop_h,
    v_line1, v_line2, nullif(btrim(coalesce(p_frame_ambiance, '')), '')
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
  double precision, double precision, double precision, double precision, text, text, text
) from public, anon, authenticated;
grant execute on function public.register_photo(
  uuid, uuid, boolean, boolean, integer, integer,
  double precision, double precision, double precision, double precision, text, text, text
) to authenticated;

-- The guest's phone learns the event's ambiances.
create or replace function public.join_event(p_token text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_guest_id uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  select * into v_event
  from public.events
  where access_token = p_token;

  if not found then
    return jsonb_build_object('result', 'invalid');
  end if;

  if v_event.status <> 'open' then
    return jsonb_build_object('result', 'closed');
  end if;

  insert into public.guests (event_id, auth_user_id)
  values (v_event.id, auth.uid())
  on conflict (event_id, auth_user_id) do nothing;

  select id into v_guest_id
  from public.guests
  where event_id = v_event.id and auth_user_id = auth.uid();

  return jsonb_build_object(
    'result', 'joined',
    'guest_id', v_guest_id,
    'event', jsonb_build_object(
      'id', v_event.id,
      'name', v_event.name,
      'event_date', v_event.event_date,
      'gallery_enabled', v_event.gallery_enabled,
      'gallery_visible', v_event.gallery_visible,
      'frame_title', coalesce(v_event.frame_title, v_event.name),
      'frame_font', v_event.frame_font,
      'frame_background', v_event.frame_background,
      'frame_background_path', case when v_event.frame_background = 'image'
        then v_event.frame_background_path end,
      'frame_text_color', v_event.frame_text_color,
      'photo_filters', v_event.photo_filters,
      'frame_title_locked', v_event.frame_title_locked,
      'frame_ambiance', v_event.frame_ambiance,
      'offered_ambiances', to_jsonb(v_event.offered_ambiances)
    )
  );
end;
$$;
