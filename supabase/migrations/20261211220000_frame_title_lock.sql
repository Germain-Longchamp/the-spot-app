-- SCRUM-87 — The admin may lock the title of the prints: the guests then
-- write only the second line. The lock is kept by the server: a new photo, or
-- a print asked with its own texts, takes the event's title whatever the
-- phone sends. Photos and prints made before keep their texts.
-- Additive: one column, a wider list of admin actions, one admin function,
-- the two snapshot triggers; join_event keeps its signature and grants.

alter table public.events
  add column frame_title_locked boolean not null default false;

alter table public.admin_actions
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos',
                      'purge_event', 'set_frame_font', 'set_frame_style', 'set_photo_filters',
                      'set_frame_title_lock'));

-- Locks or unlocks the title for an event's guests. Traced.
-- Returns {"result": "applied", "frame_title_locked": boolean}
--       | {"result": "invalid" | "not_found"}.
create function public.admin_set_frame_title_lock(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_locked boolean
) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if p_locked is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  update public.events
  set frame_title_locked = p_locked
  where id = p_event_id and purge_started_at is null;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  insert into public.admin_actions (event_id, action, admin_user_id)
  values (p_event_id, 'set_frame_title_lock', p_admin_user_id);

  return jsonb_build_object('result', 'applied', 'frame_title_locked', p_locked);
end;
$$;

revoke all on function public.admin_set_frame_title_lock(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_set_frame_title_lock(uuid, uuid, boolean)
  to service_role;

-- A new photo: the event's title when it is locked, whatever the phone sent.
create or replace function public.photos_snapshot_frame() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events where id = new.event_id;
  if new.frame_line1 is null or v_event.frame_title_locked then
    new.frame_line1 := coalesce(v_event.frame_title, v_event.name);
  end if;
  if new.frame_font is null then
    new.frame_font := v_event.frame_font;
  end if;
  new.frame_background := v_event.frame_background;
  new.frame_background_path := case when v_event.frame_background = 'image'
    then v_event.frame_background_path end;
  new.frame_text_color := v_event.frame_text_color;
  return new;
end;
$$;

-- A print asked with its own texts while the title is locked keeps the
-- guest's second line, under the photo's title (already the event's for a
-- photo sent under the lock), or the event's.
create or replace function public.print_jobs_snapshot_frame() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_photo public.photos;
  v_event public.events;
begin
  select * into v_photo from public.photos where id = new.photo_id;
  select * into v_event from public.events where id = new.event_id;
  if new.frame_line1 is null and new.frame_line2 is null and v_photo.frame_line1 is not null then
    new.frame_line1 := v_photo.frame_line1;
    new.frame_line2 := v_photo.frame_line2;
  elsif v_event.frame_title_locked then
    new.frame_line1 := coalesce(v_photo.frame_line1, v_event.frame_title, v_event.name);
  end if;
  if new.frame_line1 is null then
    new.frame_line1 := coalesce(v_event.frame_title, v_event.name);
  end if;
  if new.frame_font is null then
    new.frame_font := v_photo.frame_font;
  end if;
  if new.frame_font is null then
    new.frame_font := v_event.frame_font;
  end if;
  return new;
end;
$$;

-- The guest's phone learns whether the title may be changed.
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
      'frame_title_locked', v_event.frame_title_locked
    )
  );
end;
$$;
