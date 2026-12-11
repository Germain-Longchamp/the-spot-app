-- SCRUM-90 — The admin chooses the event's default ambiance and the ones
-- offered to the guests, in place of the paper, colour and font settings.
-- The image sent by the admin (SCRUM-85) becomes « Personnalisée ».
-- Existing events take the ambiance nearest their style; a new event starts
-- in Classique. Photos already sent keep their style.
-- Compatible with the code in production: a wider list of admin actions, two
-- admin functions, admin_create_event and join_event (same signatures and grants).

alter table public.admin_actions
  drop constraint admin_actions_action_check,
  add constraint admin_actions_action_check
    check (action in ('create_event', 'reset_operator_link', 'set_frame_title', 'export_photos',
                      'purge_event', 'set_frame_font', 'set_frame_style', 'set_photo_filters',
                      'set_frame_title_lock', 'set_frame_ambiance', 'set_offered_ambiances'));

-- White → Classique, cream → Crème, an image → Personnalisée (hypothesis of
-- the story: the colour and font set by hand give way to the ambiance's).
update public.events
set frame_ambiance = case
  when frame_background = 'cream' then 'creme'
  when frame_background = 'image' and frame_background_path is not null then 'personnalisee'
  else 'classique'
end
where frame_ambiance is null;

-- A new event starts in Classique (the column keeps no default: rows made
-- otherwise keep the event's own style, as the tests' fixtures).
create or replace function public.admin_create_event(
  p_admin_user_id uuid,
  p_creation_key uuid,
  p_name text,
  p_event_date date,
  p_access_token text,
  p_short_code text,
  p_operator_token_hash text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_result text := 'created';
begin
  if p_name is null or length(trim(p_name)) = 0 or length(trim(p_name)) > 120 then
    return jsonb_build_object('result', 'invalid');
  end if;

  select id into v_event_id
  from public.events
  where creation_key = p_creation_key;

  if v_event_id is not null then
    v_result := 'existing';
  else
    begin
      insert into public.events (name, event_date, access_token, short_code, creation_key, frame_ambiance)
      values (trim(p_name), p_event_date, p_access_token, p_short_code, p_creation_key, 'classique')
      returning id into v_event_id;
    exception when unique_violation then
      -- Two identical keys at the same instant: the other one won.
      select id into v_event_id
      from public.events
      where creation_key = p_creation_key;
      if v_event_id is null then
        return jsonb_build_object('result', 'collision');
      end if;
      v_result := 'existing';
    end;
  end if;

  insert into public.event_operator_tokens (event_id, token_hash)
  values (v_event_id, p_operator_token_hash)
  on conflict (event_id) do update
    set token_hash = excluded.token_hash, created_at = now();

  if v_result = 'created' then
    insert into public.admin_actions (event_id, action, admin_user_id)
    values (v_event_id, 'create_event', p_admin_user_id);
  end if;

  return jsonb_build_object('result', v_result, 'event_id', v_event_id);
end;
$$;

-- The default ambiance of the event's prints. « Personnalisée » only once an
-- image was sent. Traced.
-- Returns {"result": "applied", "frame_ambiance": text}
--       | {"result": "invalid" | "not_found"}.
create function public.admin_set_frame_ambiance(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_ambiance text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_path text;
begin
  if p_ambiance is null or not exists (select 1 from public.ambiances where id = p_ambiance) then
    return jsonb_build_object('result', 'invalid');
  end if;

  select frame_background_path into v_path
  from public.events
  where id = p_event_id and purge_started_at is null
  for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if p_ambiance = 'personnalisee' and v_path is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  update public.events set frame_ambiance = p_ambiance where id = p_event_id;

  insert into public.admin_actions (event_id, action, admin_user_id)
  values (p_event_id, 'set_frame_ambiance', p_admin_user_id);

  return jsonb_build_object('result', 'applied', 'frame_ambiance', p_ambiance);
end;
$$;

revoke all on function public.admin_set_frame_ambiance(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_frame_ambiance(uuid, uuid, text)
  to service_role;

-- The ambiances the guests may choose, besides the default one; kept in the
-- library's order, without repeats. Empty: none. Traced.
-- Returns {"result": "applied", "offered_ambiances": [text]}
--       | {"result": "invalid" | "not_found"}.
create function public.admin_set_offered_ambiances(
  p_admin_user_id uuid,
  p_event_id uuid,
  p_ambiances text[]
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_path text;
  v_list text[];
begin
  if p_ambiances is null
     or exists (
       select 1 from unnest(p_ambiances) as a(id)
       where a.id is null or not exists (select 1 from public.ambiances where ambiances.id = a.id)
     ) then
    return jsonb_build_object('result', 'invalid');
  end if;

  select frame_background_path into v_path
  from public.events
  where id = p_event_id and purge_started_at is null
  for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if 'personnalisee' = any (p_ambiances) and v_path is null then
    return jsonb_build_object('result', 'invalid');
  end if;

  select coalesce(array_agg(id order by position), '{}') into v_list
  from public.ambiances
  where id = any (p_ambiances);

  update public.events set offered_ambiances = v_list where id = p_event_id;

  insert into public.admin_actions (event_id, action, admin_user_id)
  values (p_event_id, 'set_offered_ambiances', p_admin_user_id);

  return jsonb_build_object('result', 'applied', 'offered_ambiances', to_jsonb(v_list));
end;
$$;

revoke all on function public.admin_set_offered_ambiances(uuid, uuid, text[])
  from public, anon, authenticated;
grant execute on function public.admin_set_offered_ambiances(uuid, uuid, text[])
  to service_role;

-- The event's own image is sent to the guests when « Personnalisée » is the
-- default or offered, for the preview.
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
      'offered_ambiances', to_jsonb(v_event.offered_ambiances)
    )
  );
end;
$$;
