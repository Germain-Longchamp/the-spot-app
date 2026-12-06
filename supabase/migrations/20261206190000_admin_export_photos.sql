-- SCRUM-33 — An admin exports every photo of an event as one zip, to hand
-- them to the organiser. The server checks the admin session, then calls this
-- function with the service key; the files are reached through short-lived
-- signed links, never made public.
-- Additive: a wider list of admin actions and one new admin function.

alter table public.admin_actions
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos'));

-- The event's photos at this moment, oldest first: every photo sent, shared in
-- the gallery or not, except deleted ones. A photo arriving afterwards is not
-- in this export. An export with photos is traced in admin_actions.
-- Returns {"result": "applied", "event_name": text, "event_date": date | null,
--          "photos": [{"path": text, "created_at": timestamptz}, ...]}
--       | {"result": "not_found"}.
create function public.admin_export_photos(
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
             jsonb_build_object('path', p.storage_path, 'created_at', p.created_at)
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

revoke all on function public.admin_export_photos(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_export_photos(uuid, uuid)
  to service_role;
