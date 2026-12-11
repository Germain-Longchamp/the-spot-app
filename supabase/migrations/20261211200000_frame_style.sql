-- SCRUM-85 — The admin chooses the paper of the prints (white, cream, or an
-- image of 1200 x 1800 px) and the colour of the band's texts, for the whole
-- event. A photo keeps the paper and colour of the moment it was sent, as it
-- keeps its texts (SCRUM-79): changing them later only affects the next ones.
-- Additive: columns on events and photos, a wider list of admin actions, one
-- admin function, one storage policy; the snapshot trigger, join_event and
-- claim_print_job keep their signatures and grants. An agent that does not
-- know these yet ignores them and prints on white, in raspberry and grey.

-- The closed lists, also in lib/print/layout.ts (FRAME_BACKGROUNDS, FRAME_TEXT_COLORS).
-- Raspberry is the look of the prints before: nothing changes for existing events.
alter table public.events
  add column frame_background text not null default 'white'
    constraint events_frame_background_check
    check (frame_background in ('white', 'cream', 'image')),
  -- The last image sent; kept when the admin goes back to a plain paper, so
  -- that choosing "Image" again needs no new upload.
  add column frame_background_path text,
  add column frame_text_color text not null default 'raspberry'
    constraint events_frame_text_color_check
    check (frame_text_color in ('raspberry', 'ink', 'navy', 'white')),
  add constraint events_frame_background_image_check
    check (frame_background <> 'image' or frame_background_path is not null);

-- Null on the photos sent before this version: white paper, raspberry and grey.
alter table public.photos
  add column frame_background text
    constraint photos_frame_background_check
    check (frame_background is null or frame_background in ('white', 'cream', 'image')),
  add column frame_background_path text,
  add column frame_text_color text
    constraint photos_frame_text_color_check
    check (frame_text_color is null or frame_text_color in ('raspberry', 'ink', 'navy', 'white'));

alter table public.admin_actions
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos',
                      'purge_event', 'set_frame_font', 'set_frame_style'));

-- A new photo takes the event's frame text and font of the moment, unless it
-- brings its own text; and always the event's paper and colour (a phone
-- never chooses them).
create or replace function public.photos_snapshot_frame() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events where id = new.event_id;
  if new.frame_line1 is null then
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

-- Sets the paper and the texts' colour of an event. Traced.
-- p_background_path: a new image (sent by the server under the event's
-- folder), or null to keep the last one.
-- Returns {"result": "applied", "frame_background": text,
--           "frame_background_path": text, "frame_text_color": text}
--       | {"result": "invalid" | "not_found"}.
create function public.admin_set_frame_style(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_background text,
  p_background_path text,
  p_text_color text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_path text;
begin
  if p_background is null or p_background not in ('white', 'cream', 'image')
     or p_text_color is null or p_text_color not in ('raspberry', 'ink', 'navy', 'white') then
    return jsonb_build_object('result', 'invalid');
  end if;
  -- Only a file of this event's own folder: never another event's image.
  if p_background_path is not null
     and p_background_path !~ ('^' || p_event_id::text || '/frame-background/[0-9a-f-]+\.jpg$') then
    return jsonb_build_object('result', 'invalid');
  end if;

  select coalesce(p_background_path, frame_background_path) into v_path
  from public.events
  where id = p_event_id and purge_started_at is null
  for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if p_background = 'image' and v_path is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  update public.events
  set frame_background = p_background,
      frame_background_path = v_path,
      frame_text_color = p_text_color
  where id = p_event_id;

  insert into public.admin_actions (event_id, action, admin_user_id)
  values (p_event_id, 'set_frame_style', p_admin_user_id);

  return jsonb_build_object(
    'result', 'applied',
    'frame_background', p_background,
    'frame_background_path', v_path,
    'frame_text_color', p_text_color
  );
end;
$$;

revoke all on function public.admin_set_frame_style(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_frame_style(uuid, uuid, text, text, text)
  to service_role;

-- The guest's phone shows the print on the event's paper, in its colour.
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
      'frame_text_color', v_event.frame_text_color
    )
  );
end;
$$;

-- The agent prints on the paper the photo was sent with; photos sent before
-- this version: white, raspberry and grey.
create or replace function public.claim_print_job(
  p_event_id uuid,
  p_agent_id text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_paused boolean;
  v_event_title text;
  v_job_id uuid;
  v_job public.print_jobs;
  v_photo public.photos;
begin
  select printing_paused, coalesce(frame_title, name) into v_paused, v_event_title
  from public.events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  if v_paused then
    return jsonb_build_object('result', 'paused');
  end if;

  if exists (
    select 1 from public.print_jobs
    where event_id = p_event_id and status = 'PRINTING'
  ) then
    return jsonb_build_object('result', 'busy');
  end if;

  select id into v_job_id
  from public.print_jobs
  where event_id = p_event_id
    and status = 'PENDING'
    and authorized_at is not null
  order by created_at, id
  limit 1;

  if v_job_id is null then
    return jsonb_build_object('result', 'empty');
  end if;

  perform public.transition_print_job(
    v_job_id, 'PRINTING', 'agent', null, p_agent_id
  );

  select * into v_job from public.print_jobs where id = v_job_id;
  select * into v_photo from public.photos where id = v_job.photo_id;

  return jsonb_build_object(
    'result', 'claimed',
    'job_id', v_job.id,
    'attempt', v_job.attempt,
    'photo_id', v_job.photo_id,
    'storage_path', v_photo.storage_path,
    'crop', case when v_photo.crop_w is not null then jsonb_build_object(
      'x', v_photo.crop_x, 'y', v_photo.crop_y,
      'w', v_photo.crop_w, 'h', v_photo.crop_h
    ) end,
    'frame', jsonb_build_object(
      'line1', coalesce(v_job.frame_line1, v_event_title),
      'line2', v_job.frame_line2,
      'font', coalesce(v_job.frame_font, 'inter'),
      'background', coalesce(v_photo.frame_background, 'white'),
      'background_path', case when v_photo.frame_background = 'image'
        then v_photo.frame_background_path end,
      'text_color', coalesce(v_photo.frame_text_color, 'raspberry')
    )
  );
end;
$$;

-- The guests of an event may read its background image, for the preview of
-- their print; nobody but the server writes it (no insert policy: the guests'
-- own folders are named after their guest id, never "frame-background").
create policy photos_read_frame_background on storage.objects
  for select to authenticated
  using (
    bucket_id = 'photos'
    and (storage.foldername(name))[2] = 'frame-background'
    and exists (
      select 1 from public.guests g
      where g.auth_user_id = (select auth.uid())
        and g.event_id::text = (storage.foldername(name))[1]
    )
  );
