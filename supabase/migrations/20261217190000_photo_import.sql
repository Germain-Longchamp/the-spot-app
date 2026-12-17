-- SCRUM-92 — Photo import is back (SCRUM-73 revisited on 2026-12-17), as an
-- option of each event: off by default, existing events included. The admin
-- turns it on from the Tirage tab (traced); the guest's phone learns it from
-- join_event and shows a discreet link. Only the link depends on it: the
-- origin of a photo is not checked by the server (as decided with SCRUM-73).
-- Additive: one column, a wider list of admin actions, one admin function;
-- join_event keeps its signature and grants.

alter table public.events
  add column photo_import boolean not null default false;

alter table public.admin_actions
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos',
                      'purge_event', 'set_frame_font', 'set_frame_style', 'set_photo_filters',
                      'set_frame_title_lock', 'set_frame_ambiance', 'set_offered_ambiances',
                      'set_photo_import'));

-- Lets the event's guests import a photo, or not. Traced.
-- Returns {"result": "applied", "photo_import": boolean}
--       | {"result": "invalid" | "not_found"}.
create function public.admin_set_photo_import(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_enabled boolean
) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if p_enabled is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  update public.events
  set photo_import = p_enabled
  where id = p_event_id and purge_started_at is null;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  insert into public.admin_actions (event_id, action, admin_user_id)
  values (p_event_id, 'set_photo_import', p_admin_user_id);

  return jsonb_build_object('result', 'applied', 'photo_import', p_enabled);
end;
$$;

revoke all on function public.admin_set_photo_import(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_set_photo_import(uuid, uuid, boolean)
  to service_role;

-- The guest's phone learns whether to offer the import link.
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
          or v_event.frame_ambiance = 'personnalisee'
          or 'personnalisee' = any (v_event.offered_ambiances)
        then v_event.frame_background_path end,
      'frame_text_color', v_event.frame_text_color,
      'photo_filters', v_event.photo_filters,
      'frame_title_locked', v_event.frame_title_locked,
      'frame_ambiance', v_event.frame_ambiance,
      'offered_ambiances', to_jsonb(v_event.offered_ambiances),
      'photo_import', v_event.photo_import
    )
  );
end;
$$;
