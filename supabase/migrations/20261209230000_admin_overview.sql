-- SCRUM-74: the admin space's list of events (search, filter, sort, pages)
-- and an event's figures. Read only, numbers and dates: no photo, no guest
-- data. Called by the server with the service role, never by a client.

-- The list's counters and its "last activity" sort read these per event.
create index if not exists photos_event_created_idx
  on public.photos (event_id, created_at desc);
create index if not exists print_jobs_event_created_idx
  on public.print_jobs (event_id, created_at desc);
create index if not exists events_created_at_idx
  on public.events (created_at desc);

-- One page of events, with the total that matches.
--   p_search   part of the name (any case) or the exact short code
--   p_state    'open' | 'closed' | 'purging' | 'purged'; anything else: all
--   p_sort     'name' (A to Z) | 'activity' (most recent first);
--              anything else: by date, newest first, then by creation
--   p_page     from 1; p_page_size from 1 to 100
-- "Last activity": the last photo sent or print requested.
create function public.admin_list_events(
  p_search text,
  p_state text,
  p_sort text,
  p_page integer,
  p_page_size integer
) returns jsonb
language sql
stable
set search_path = ''
as $$
  with params as (
    select
      nullif(btrim(coalesce(p_search, '')), '') as search,
      greatest(coalesce(p_page, 1), 1) as page,
      least(greatest(coalesce(p_page_size, 25), 1), 100) as size
  ),
  filtered as (
    select e.*
    from public.events e, params
    where (
        params.search is null
        or e.name ilike '%' || replace(replace(replace(params.search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
        or e.short_code = upper(params.search)
      )
      and case p_state
        when 'open' then e.status = 'open' and e.purge_started_at is null
        when 'closed' then e.status = 'closed' and e.purge_started_at is null
        when 'purging' then e.purge_started_at is not null and e.purged_at is null
        when 'purged' then e.purged_at is not null
        else true
      end
  ),
  counted as (
    select
      f.id, f.name, f.event_date, f.status, f.short_code, f.created_at,
      f.purge_started_at, f.purged_at,
      (select count(*) from public.photos p where p.event_id = f.id) as photos,
      (select count(*) from public.print_jobs j
        where j.event_id = f.id and j.status = 'DONE') as prints,
      greatest(
        (select max(p.created_at) from public.photos p where p.event_id = f.id),
        (select max(j.created_at) from public.print_jobs j where j.event_id = f.id)
      ) as last_activity
    from filtered f
  ),
  ordered as (
    select c.*, row_number() over (
      order by
        case when p_sort = 'name' then lower(c.name) end asc,
        case when p_sort = 'activity' then c.last_activity end desc nulls last,
        c.event_date desc nulls last,
        c.created_at desc,
        c.id
    ) as position
    from counted c
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.id,
          'name', o.name,
          'event_date', o.event_date,
          'status', o.status,
          'short_code', o.short_code,
          'created_at', o.created_at,
          'purge_started_at', o.purge_started_at,
          'purged_at', o.purged_at,
          'photos', o.photos,
          'prints', o.prints,
          'last_activity', o.last_activity
        ) order by o.position)
      from ordered o, params
      where o.position > (params.page - 1) * params.size
        and o.position <= params.page * params.size
    ), '[]'::jsonb)
  );
$$;

-- An event's figures; null for an unknown event.
--   prints: by status (DONE, PENDING, PRINTING, STUCK, FAILED, CANCELLED)
--   remaining: prints left under the event's limit (as
--   get_print_availability counts them), null without a limit
--   agent_last_seen, printer_state: the print computer's last sign of life
--   and the printer's state it sent; printer_online as get_printer_status
create function public.admin_event_overview(p_event_id uuid) returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'photos', (select count(*) from public.photos p where p.event_id = e.id),
    'published', (select count(*) from public.photos p
      where p.event_id = e.id and p.is_published),
    'guests', (select count(*) from public.guests g where g.event_id = e.id),
    'prints', (
      select jsonb_build_object(
        'DONE', count(*) filter (where j.status = 'DONE'),
        'PENDING', count(*) filter (where j.status = 'PENDING'),
        'PRINTING', count(*) filter (where j.status = 'PRINTING'),
        'STUCK', count(*) filter (where j.status = 'STUCK'),
        'FAILED', count(*) filter (where j.status = 'FAILED'),
        'CANCELLED', count(*) filter (where j.status = 'CANCELLED')
      )
      from public.print_jobs j where j.event_id = e.id
    ),
    'print_limit', e.print_limit,
    'remaining', case when e.print_limit is null then null else greatest(
      e.print_limit - (select count(*) from public.print_jobs j
        where j.event_id = e.id and j.status <> 'CANCELLED'), 0) end,
    'last_activity', greatest(
      (select max(p.created_at) from public.photos p where p.event_id = e.id),
      (select max(j.created_at) from public.print_jobs j where j.event_id = e.id)
    ),
    'agent_last_seen', (select max(h.last_seen_at) from public.agent_heartbeats h
      where h.event_id = e.id),
    'printer_state', (select h.printer_state from public.agent_heartbeats h
      where h.event_id = e.id order by h.last_seen_at desc limit 1),
    'printer_online', exists (
      select 1 from public.agent_heartbeats h
      where h.event_id = e.id
        and h.last_seen_at > now() - interval '60 seconds'
        and coalesce(h.printer_state, 'ready') in ('ready', 'unknown')
    )
  )
  from public.events e
  where e.id = p_event_id;
$$;

revoke all on function
  public.admin_list_events(text, text, text, integer, integer),
  public.admin_event_overview(uuid)
  from public, anon, authenticated;

grant execute on function
  public.admin_list_events(text, text, text, integer, integer),
  public.admin_event_overview(uuid)
  to service_role;
