-- SCRUM-35 — An admin purges a closed event: its photos, prints, guests and
-- settings are deleted for good. Decisions of Germain (2026-12-06): a button
-- in /admin, confirmed by typing the event's name, closed events only, and a
-- bare "purged" row kept so that the old QR code shows a neutral message and
-- the trace (who purged, when, what) survives.
--
-- Two steps, because files are deleted through the Storage API, not in SQL:
--   1. admin_purge_event_start checks and marks the event, and returns its
--      files; the server deletes them (and any file left in its folder);
--   2. admin_purge_event_finish deletes the rows and empties the event row.
-- Interrupted between the two, the purge simply starts again: step 1 accepts
-- an event already being purged, deleting files twice is harmless.

alter table public.events
  -- Set at step 1: no way back from there.
  add column purge_started_at timestamptz,
  -- Set at step 2: only this bare row is left.
  add column purged_at timestamptz;

-- The purge's report is kept with its trace.
alter table public.admin_actions
  add column details jsonb,
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos',
                      'purge_event'));

-- A purged event, or one being purged, cannot be reopened, nor changed by
-- its operator: set_event_open and the other settings find no event.
create or replace function public.set_event_open(
  p_event_id uuid,
  p_open boolean
) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  update public.events
  set status = case when p_open then 'open' else 'closed' end::public.event_status
  where id = p_event_id
    and purge_started_at is null;

  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  insert into public.operator_actions (event_id, action)
  values (p_event_id, case when p_open then 'reopen' else 'close' end);

  return jsonb_build_object('result', 'applied');
end;
$$;

-- Step 1. Returns {"result": "started", "paths": [text, ...]}
--   | {"result": "not_found" | "already_purged" | "open" | "wrong_name"}.
-- wrong_name: the typed name is not the event's name; nothing changes.
create function public.admin_purge_event_start(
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
  -- Locked: two admins purging at once wait for each other.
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
  ) files;

  return jsonb_build_object('result', 'started', 'paths', v_paths);
end;
$$;

-- Step 2, once the files are deleted. Returns
-- {"result": "purged", "report": {"photos", "prints", "guests", "files"}}
--   | {"result": "not_found" | "already_purged" | "not_started"}.
-- p_files: how many files the server deleted, for the report.
create function public.admin_purge_event_finish(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_files integer
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
  v_photos integer;
  v_prints integer;
  v_guests integer;
  v_report jsonb;
begin
  select * into v_event from public.events where id = p_event_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_event.purged_at is not null then
    return jsonb_build_object('result', 'already_purged');
  end if;
  if v_event.purge_started_at is null then
    return jsonb_build_object('result', 'not_started');
  end if;

  delete from public.print_job_events e
  using public.print_jobs j
  where e.job_id = j.id and j.event_id = p_event_id;

  delete from public.print_jobs where event_id = p_event_id;
  get diagnostics v_prints = row_count;

  delete from public.photos where event_id = p_event_id;
  get diagnostics v_photos = row_count;

  delete from public.guests where event_id = p_event_id;
  get diagnostics v_guests = row_count;

  delete from public.agent_heartbeats where event_id = p_event_id;
  delete from public.event_operator_tokens where event_id = p_event_id;
  delete from public.operator_actions where event_id = p_event_id;
  delete from public.app_errors where event_id = p_event_id;

  -- What is left: a bare row, unreachable from the old QR code or short code
  -- (new random values), without the name, which may name people.
  update public.events
  set name = 'Événement purgé',
      access_token = 'purged-' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      short_code = 'P-' || replace(gen_random_uuid()::text, '-', ''),
      frame_title = null,
      creation_key = null,
      status = 'closed',
      gallery_visible = false,
      gallery_enabled = false,
      printing_paused = true,
      print_limit = null,
      purged_at = now()
  where id = p_event_id;

  v_report := jsonb_build_object(
    'photos', v_photos,
    'prints', v_prints,
    'guests', v_guests,
    'files', greatest(coalesce(p_files, 0), 0)
  );

  insert into public.admin_actions (event_id, action, admin_user_id, details)
  values (p_event_id, 'purge_event', p_admin_user_id, v_report);

  return jsonb_build_object('result', 'purged', 'report', v_report);
end;
$$;

revoke all on function
  public.admin_purge_event_start(uuid, uuid, text),
  public.admin_purge_event_finish(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function
  public.admin_purge_event_start(uuid, uuid, text),
  public.admin_purge_event_finish(uuid, uuid, integer)
  to service_role;
