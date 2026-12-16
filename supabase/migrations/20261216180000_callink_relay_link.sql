-- Baglanti adresi sunucu ve acik anahtari tasir, ilk deneme role olur.
-- Onay kurali ayni: super admin beklemez, firma yoneticisi bekler.

create or replace function public.mb_uzak_direct(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_role text;
  v_open boolean;
  v_desk text;
  v_secret text;
  v_host text;
  v_key text;
begin
  if v_user is null or p_user is null or p_user = v_user then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.role into v_role from public.users u where u.id = v_user;
  if v_role is distinct from 'super_admin' then
    return jsonb_build_object('error', 'auth');
  end if;
  if not exists (
    select 1 from public.users u
    where u.id = p_user and coalesce(u.is_active, true)
  ) then
    return jsonb_build_object('error', 'auth');
  end if;
  select exists (
    select 1 from public.agent_sessions s
    where s.agent_id = p_user
      and (
        (s.status in ('on_call', 'calling', 'wrapping') and s.last_seen > now() - interval '15 minutes')
        or (s.status in ('ready', 'online', 'break') and s.last_seen > now() - interval '90 seconds')
      )
  ) into v_open;
  if not coalesce(v_open, false) then
    return jsonb_build_object('error', 'offline');
  end if;
  select m.desk_id, m.secret into v_desk, v_secret
  from public.uzak_machines m
  where m.user_id = p_user and m.desk_id ~ '^[0-9A-Za-z_]{6,32}$';
  if coalesce(v_desk, '') = '' or coalesce(v_secret, '') = '' then
    return jsonb_build_object('error', 'desk');
  end if;
  select c.host, c.public_key into v_host, v_key from public.uzak_config c where c.id = 1;
  return jsonb_build_object(
    'ok', true,
    'desk_id', v_desk,
    'secret', v_secret,
    'host', coalesce(v_host, ''),
    'key', coalesce(v_key, '')
  );
end;
$function$;

create or replace function public.mb_uzak_open(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_to uuid;
  v_desk text;
  v_secret text;
  v_host text;
  v_key text;
begin
  if v_user is null or p_id is null then
    return jsonb_build_object('error', 'auth');
  end if;
  select r.to_user into v_to
  from public.uzak_requests r
  where r.id = p_id
    and r.from_user = v_user
    and r.status = 'approved'
    and r.answered_at > now() - interval '3 minutes';
  if v_to is null then
    return jsonb_build_object('error', 'expired');
  end if;
  select m.desk_id, m.secret into v_desk, v_secret
  from public.uzak_machines m
  where m.user_id = v_to and m.desk_id ~ '^[0-9A-Za-z_]{6,32}$';
  if coalesce(v_desk, '') = '' or coalesce(v_secret, '') = '' then
    return jsonb_build_object('error', 'desk');
  end if;
  select c.host, c.public_key into v_host, v_key from public.uzak_config c where c.id = 1;
  return jsonb_build_object(
    'ok', true,
    'desk_id', v_desk,
    'secret', v_secret,
    'host', coalesce(v_host, ''),
    'key', coalesce(v_key, '')
  );
end;
$function$;
