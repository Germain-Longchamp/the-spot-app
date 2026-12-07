-- SCRUM-26: the printer's own state travels with the agent's sign of life.
-- Until now the status only said "the agent is alive": an unplugged printer
-- next to a running computer still showed "ready".
--
-- States, read by the agent from CUPS every 15 seconds:
--   ready      present, idle or printing, no error
--   unplugged  not seen on the USB bus
--   stopped    paused or refusing jobs in the computer's print system
--   error      an error reported by the driver (paper, ribbon, door...)
--   unknown    the agent could not tell: printing is not blocked
-- An agent from before SCRUM-26 sends no state (null): treated as before.

alter table public.agent_heartbeats
  add column printer_state text
    check (printer_state in ('ready', 'unplugged', 'stopped', 'error', 'unknown')),
  -- A short human sentence for the team ("Plus de papier"), never a photo or
  -- a guest's data.
  add column printer_reason text check (char_length(printer_reason) <= 200);

-- The new agent passes the printer's state. The four-argument version stays
-- for an agent not yet updated. No default values here: PostgREST must never
-- find two candidates for the same call.
create function public.record_agent_heartbeat(
  p_event_id uuid,
  p_agent_id text,
  p_job_id uuid,
  p_attempt integer,
  p_printer_state text,
  p_printer_reason text
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_state text := case
    when p_printer_state in ('ready', 'unplugged', 'stopped', 'error', 'unknown')
      then p_printer_state
    else 'unknown'
  end;
  v_reason text := left(nullif(btrim(coalesce(p_printer_reason, '')), ''), 200);
begin
  insert into public.agent_heartbeats
    (event_id, agent_id, last_seen_at, printer_state, printer_reason)
  values (p_event_id, p_agent_id, now(), v_state, v_reason)
  on conflict (event_id, agent_id)
  do update set
    last_seen_at = excluded.last_seen_at,
    printer_state = excluded.printer_state,
    printer_reason = excluded.printer_reason;

  update public.print_jobs
  set last_activity_at = now()
  where id = p_job_id
    and attempt = p_attempt
    and status = 'PRINTING';
end;
$$;

-- What the screens show. Same rule for guests, the team and the "Lancer"
-- button: an agent heard from in the last 60 seconds, whose printer is not
-- known to be out of order. An unknown state does not block printing.
create or replace function public.get_printer_status(p_event_id uuid) returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.agent_heartbeats
    where event_id = p_event_id
      and last_seen_at > now() - interval '60 seconds'
      and coalesce(printer_state, 'ready') in ('ready', 'unknown')
  );
$$;

-- The detail for the operator panel only: why printing is unavailable.
-- Returns {"agent": "online"|"offline", "printer": <state or null>,
-- "reason": <text or null>}, from the most recent live agent.
create function public.get_printer_detail(p_event_id uuid) returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'agent', 'online',
        'printer', printer_state,
        'reason', printer_reason
      )
      from public.agent_heartbeats
      where event_id = p_event_id
        and last_seen_at > now() - interval '60 seconds'
      -- A working printer first, when two agents serve the same event.
      order by coalesce(printer_state, 'ready') in ('ready', 'unknown') desc,
        last_seen_at desc
      limit 1
    ),
    jsonb_build_object('agent', 'offline', 'printer', null, 'reason', null)
  );
$$;

revoke all on function
  public.record_agent_heartbeat(uuid, text, uuid, integer, text, text),
  public.get_printer_detail(uuid)
  from public, anon, authenticated;

grant execute on function
  public.record_agent_heartbeat(uuid, text, uuid, integer, text, text),
  public.get_printer_detail(uuid)
  to service_role;
