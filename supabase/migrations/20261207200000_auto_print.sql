-- SCRUM-71: the operator chooses between validating each print and automatic
-- printing (decision by Germain, 2026-12-07). A new event starts with
-- validation, as before.
--
-- Automatic printing only gives the green light (authorized_at) that the
-- operator's "Lancer" gives today. Nothing else changes: the agent still
-- takes one print at a time, in order of arrival, under the same lock; the
-- pause, the print limit, idempotency and STUCK work as before.

alter table public.events
  add column auto_print boolean not null default false;

-- Every new request of an event in automatic mode gets its green light on
-- insert, whichever create_print_job made it. create_print_job locks the
-- event row first, so a request never misses a switch made at the same time.
create function public.authorize_auto_print()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'PENDING' and new.authorized_at is null and exists (
    select 1 from public.events
    where id = new.event_id and auto_print
  ) then
    new.authorized_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.authorize_auto_print() from public, anon, authenticated;

create trigger print_jobs_auto_print
  before insert on public.print_jobs
  for each row execute function public.authorize_auto_print();

alter table public.operator_actions
  drop constraint operator_actions_action_check;
alter table public.operator_actions
  add constraint operator_actions_action_check
  check (action in (
    'start', 'retry', 'cancel', 'pause', 'resume', 'delete_photo',
    'gallery', 'print_limit', 'close', 'reopen',
    'auto_print_on', 'auto_print_off'
  ));

-- Returns {"result": "applied", "authorized": <requests given the green
-- light>} or {"result": "not_found"}.
--
-- Switching to automatic gives the green light to the requests already
-- waiting for validation, in their order of arrival (assumption to confirm
-- with Germain: otherwise they would wait forever). Switching back keeps the
-- green light already given; only new requests wait for validation.
-- A purged event, or one being purged, is not found, like the other settings.
create function public.set_auto_print(
  p_event_id uuid,
  p_enabled boolean
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_authorized integer := 0;
begin
  if p_enabled is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  update public.events
  set auto_print = p_enabled
  where id = p_event_id
    and purge_started_at is null;

  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  if p_enabled then
    update public.print_jobs
    set authorized_at = now()
    where event_id = p_event_id
      and status = 'PENDING'
      and authorized_at is null;
    get diagnostics v_authorized = row_count;
  end if;

  insert into public.operator_actions (event_id, action)
  values (
    p_event_id,
    case when p_enabled then 'auto_print_on' else 'auto_print_off' end
  );

  return jsonb_build_object('result', 'applied', 'authorized', v_authorized);
end;
$$;

-- Server code only, like the other operator actions: the panel's browser
-- never talks to the database, and the server checks the operator link first.
revoke all on function public.set_auto_print(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.set_auto_print(uuid, boolean) to service_role;
