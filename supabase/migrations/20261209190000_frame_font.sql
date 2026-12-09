-- SCRUM-72 — The admin chooses the font of the print's title (line 1 of the
-- band) among four. A print keeps the font it was requested with, as it keeps
-- its text (SCRUM-62): changing it later only affects the next prints.
-- Additive: one column on events and on print_jobs, a wider list of admin
-- actions, one new admin function; the snapshot trigger, join_event and
-- claim_print_job keep their signatures and grants. An agent that does not
-- know the font yet ignores it and prints in Inter.

-- The closed list, also in lib/print/layout.ts (FRAME_FONTS).
alter table public.events
  add column frame_font text not null default 'inter'
    constraint events_frame_font_check
    check (frame_font in ('inter', 'abril', 'dancing', 'courier'));

-- Null on the prints requested before this version: they were in Inter.
alter table public.print_jobs
  add column frame_font text
    constraint print_jobs_frame_font_check
    check (frame_font is null or frame_font in ('inter', 'abril', 'dancing', 'courier'));

alter table public.admin_actions
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos',
                      'purge_event', 'set_frame_font'));

-- A new print takes the event's frame text and font of the moment.
create or replace function public.print_jobs_snapshot_frame() returns trigger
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

-- Sets the title's font of an event. Traced.
-- Returns {"result": "applied", "frame_font": text}
--       | {"result": "invalid" | "not_found"}.
create function public.admin_set_frame_font(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_frame_font text
) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if p_frame_font is null or p_frame_font not in ('inter', 'abril', 'dancing', 'courier') then
    return jsonb_build_object('result', 'invalid');
  end if;

  -- A purged event, or one being purged, has no settings left to change.
  update public.events set frame_font = p_frame_font
  where id = p_event_id and purge_started_at is null;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  insert into public.admin_actions (event_id, action, admin_user_id)
  values (p_event_id, 'set_frame_font', p_admin_user_id);

  return jsonb_build_object('result', 'applied', 'frame_font', p_frame_font);
end;
$$;

revoke all on function public.admin_set_frame_font(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_frame_font(uuid, uuid, text)
  to service_role;

-- The guest's phone shows the title in the same font in the preview.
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
      'frame_font', v_event.frame_font
    )
  );
end;
$$;

-- The agent prints the title in the font the print was requested with;
-- prints requested before this version: Inter.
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
      'font', coalesce(v_job.frame_font, 'inter')
    )
  );
end;
$$;
