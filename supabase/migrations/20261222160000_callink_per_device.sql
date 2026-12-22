-- Callink cihaz bazlı. Her tarayıcı kendi cihaz kimliğiyle kurar; "Kurulu" yalnız o cihazda görünür.
-- Bağlantı, kişinin şu an açık olduğu cihazdaki Callink'e gider.

alter table public.uzak_machines add column if not exists device text not null default '';
alter table public.uzak_machines add column if not exists seen_at timestamptz;
alter table public.uzak_machines drop constraint if exists uzak_machines_pkey;
alter table public.uzak_machines add primary key (user_id, device);

alter table public.uzak_tokens add column if not exists device text not null default '';

create or replace function mb_private.uzak_device(p_device text)
returns text
language sql
immutable
as $function$
  select left(regexp_replace(coalesce(p_device, ''), '[^0-9A-Za-z_-]', '', 'g'), 64);
$function$;

-- Cihaz kayıtlıysa yalnız son 3 dakikada görülen cihaz seçilir; eski (cihazsız) kayıt yedek kalır.
create or replace function mb_private.uzak_pick(p_user uuid)
returns table (desk_id text, secret text)
language sql
stable
security definer
set search_path to public, pg_temp
as $function$
  select m.desk_id, m.secret
  from public.uzak_machines m
  where m.user_id = p_user
    and m.desk_id ~ '^[0-9A-Za-z_]{6,32}$'
    and coalesce(m.secret, '') <> ''
    and (m.device = '' or m.seen_at > now() - interval '3 minutes')
  order by (m.device <> '') desc, m.seen_at desc nulls last, m.updated_at desc
  limit 1;
$function$;

revoke all on function mb_private.uzak_pick(uuid) from public, anon, authenticated;

drop function if exists public.mb_uzak_begin();
create or replace function public.mb_uzak_begin(p_device text default '')
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_firm uuid;
  v_host text;
  v_key text;
  v_token text;
  v_secret text;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.firm_id into v_firm from public.users u where u.id = v_user;
  select c.host, c.public_key into v_host, v_key from public.uzak_config c where c.id = 1;
  v_host := coalesce(nullif(v_host, ''), '2.31.196.149');
  v_key := coalesce(v_key, '');
  if length(v_key) < 20 then
    return jsonb_build_object('error', 'key', 'host', v_host);
  end if;
  v_token := md5(random()::text || clock_timestamp()::text) || md5(random()::text || v_user::text);
  v_secret := substr(md5(random()::text || clock_timestamp()::text), 1, 16);
  delete from public.uzak_tokens t where t.user_id = v_user or t.expires_at < now();
  insert into public.uzak_tokens (token_hash, user_id, firm_id, secret, expires_at, device)
  values (md5(v_token), v_user, v_firm, v_secret, now() + interval '30 minutes', mb_private.uzak_device(p_device));
  return jsonb_build_object('host', v_host, 'key', v_key, 'token', v_token, 'secret', v_secret);
end;
$function$;

create or replace function public.mb_uzak_pair(p_token text, p_desk_id text, p_hostname text)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_hash text := md5(coalesce(p_token, ''));
  v_row public.uzak_tokens%rowtype;
  v_id text := left(regexp_replace(coalesce(p_desk_id, ''), '[^0-9A-Za-z_]', '', 'g'), 32);
  v_host text := left(regexp_replace(coalesce(p_hostname, ''), '[[:cntrl:]]', '', 'g'), 80);
begin
  if v_id !~ '^[0-9A-Za-z_]{6,32}$' then
    return jsonb_build_object('error', 'id');
  end if;
  select * into v_row from public.uzak_tokens t where t.token_hash = v_hash and t.expires_at > now();
  if v_row.user_id is null then
    return jsonb_build_object('error', 'token');
  end if;
  insert into public.uzak_machines (user_id, device, firm_id, desk_id, secret, hostname, updated_at, seen_at)
  values (v_row.user_id, v_row.device, v_row.firm_id, v_id, v_row.secret, v_host, now(), now())
  on conflict (user_id, device) do update
    set firm_id = excluded.firm_id,
        desk_id = excluded.desk_id,
        secret = excluded.secret,
        hostname = excluded.hostname,
        updated_at = now(),
        seen_at = now();
  -- Aynı bilgisayar başka kayıtlarda da varsa şifre yenisiyle eşitlenir.
  update public.uzak_machines m set secret = v_row.secret where m.desk_id = v_id;
  if v_row.device <> '' then
    delete from public.uzak_machines m where m.user_id = v_row.user_id and m.device = '';
  end if;
  delete from public.uzak_tokens t where t.token_hash = v_hash;
  return jsonb_build_object('ok', true);
end;
$function$;

drop function if exists public.mb_uzak_inbox();
create or replace function public.mb_uzak_inbox(p_device text default '')
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_device text := mb_private.uzak_device(p_device);
  v_in jsonb;
  v_out jsonb;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
  end if;
  if v_device <> '' then
    update public.uzak_machines m
      set seen_at = now()
    where m.user_id = v_user and m.device = v_device
      and (m.seen_at is null or m.seen_at < now() - interval '30 seconds');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'name', coalesce(u.name, ''),
    'created_at', r.created_at
  ) order by r.created_at), '[]'::jsonb)
  into v_in
  from public.uzak_requests r
  join public.users u on u.id = r.from_user
  where r.to_user = v_user and r.status = 'pending' and r.expires_at > now();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'user_id', r.to_user,
    'name', coalesce(u.name, ''),
    'status', case
      when r.status = 'pending' and r.expires_at <= now() then 'expired'
      when r.status = 'approved' and r.answered_at <= now() - interval '3 minutes' then 'expired'
      else r.status
    end
  ) order by r.created_at desc), '[]'::jsonb)
  into v_out
  from public.uzak_requests r
  join public.users u on u.id = r.to_user
  where r.from_user = v_user and r.created_at > now() - interval '10 minutes';
  return jsonb_build_object('incoming', v_in, 'outgoing', v_out);
end;
$function$;

drop function if exists public.mb_uzak_list();
create or replace function public.mb_uzak_list(p_device text default '')
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_device text := mb_private.uzak_device(p_device);
  v_role text;
  v_firm uuid;
  v_rows jsonb;
  v_host text;
  v_ready boolean;
  v_can boolean;
  v_installed boolean;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.role, u.firm_id into v_role, v_firm from public.users u where u.id = v_user;
  select c.host, length(coalesce(c.public_key, '')) >= 20
    into v_host, v_ready
  from public.uzak_config c where c.id = 1;
  select v_device <> '' and exists (
    select 1 from public.uzak_machines m
    where m.user_id = v_user and m.device = v_device
      and coalesce(m.desk_id, '') ~ '^[0-9A-Za-z_]{6,32}$'
  ) into v_installed;
  v_can := v_role = 'super_admin' or v_role in ('admin', 'firm_admin');
  if not v_can then
    return jsonb_build_object(
      'rows', '[]'::jsonb,
      'ready', coalesce(v_ready, false),
      'host', coalesce(v_host, ''),
      'super', false,
      'can_ask', false,
      'installed', coalesce(v_installed, false)
    );
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', q.user_id,
    'name', q.name,
    'firm', q.firm,
    'status', q.status,
    'has_desk', q.has_desk,
    'ask', q.ask,
    'request_id', q.request_id
  ) order by q.name), '[]'::jsonb)
  into v_rows
  from (
    select
      u.id as user_id,
      coalesce(u.name, '') as name,
      coalesce(f.name, '') as firm,
      s.status,
      exists (select 1 from mb_private.uzak_pick(u.id)) as has_desk,
      case
        when r.status = 'pending' and r.expires_at > now() then 'pending'
        when r.status = 'approved' and r.answered_at > now() - interval '3 minutes' then 'approved'
        else ''
      end as ask,
      case
        when r.status = 'approved' and r.answered_at > now() - interval '3 minutes' then r.id
        when r.status = 'pending' and r.expires_at > now() then r.id
        else null
      end as request_id
    from public.users u
    left join public.firms f on f.id = u.firm_id
    join lateral (
      select s.status, s.last_seen
      from public.agent_sessions s
      where s.agent_id = u.id
      order by s.last_seen desc nulls last
      limit 1
    ) s on true
    left join lateral (
      select r.id, r.status, r.expires_at, r.answered_at
      from public.uzak_requests r
      where r.from_user = v_user and r.to_user = u.id
      order by r.created_at desc
      limit 1
    ) r on true
    where u.id <> v_user
      and coalesce(u.is_active, true)
      and (v_role = 'super_admin' or u.firm_id = v_firm)
      and (
        (s.status in ('on_call', 'calling', 'wrapping') and s.last_seen > now() - interval '15 minutes')
        or (s.status in ('ready', 'online', 'break') and s.last_seen > now() - interval '90 seconds')
      )
  ) q;
  return jsonb_build_object(
    'rows', v_rows,
    'ready', coalesce(v_ready, false),
    'host', coalesce(v_host, ''),
    'super', v_role = 'super_admin',
    'can_ask', true,
    'installed', coalesce(v_installed, false)
  );
end;
$function$;

create or replace function public.mb_uzak_ask(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_role text;
  v_firm uuid;
  v_target_firm uuid;
  v_open boolean;
  v_desk boolean;
  v_id uuid;
begin
  if v_user is null or p_user is null or p_user = v_user then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.role, u.firm_id into v_role, v_firm from public.users u where u.id = v_user;
  if v_role is null or (v_role <> 'super_admin' and v_role not in ('admin', 'firm_admin')) then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.firm_id into v_target_firm from public.users u where u.id = p_user and coalesce(u.is_active, true);
  if v_target_firm is null and v_role <> 'super_admin' then
    return jsonb_build_object('error', 'auth');
  end if;
  if v_role <> 'super_admin' and v_target_firm is distinct from v_firm then
    return jsonb_build_object('error', 'auth');
  end if;
  select exists (select 1 from mb_private.uzak_pick(p_user)) into v_desk;
  if not coalesce(v_desk, false) then
    return jsonb_build_object('error', 'desk');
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
  update public.uzak_requests r
    set status = 'expired'
  where r.from_user = v_user and r.to_user = p_user and r.status = 'pending';
  insert into public.uzak_requests (from_user, to_user, firm_id, status, expires_at)
  values (v_user, p_user, v_target_firm, 'pending', now() + interval '2 minutes')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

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
  select k.desk_id, k.secret into v_desk, v_secret from mb_private.uzak_pick(p_user) k;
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
  select k.desk_id, k.secret into v_desk, v_secret from mb_private.uzak_pick(v_to) k;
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

revoke all on function public.mb_uzak_begin(text) from public;
revoke all on function public.mb_uzak_inbox(text) from public;
revoke all on function public.mb_uzak_list(text) from public;
grant execute on function public.mb_uzak_begin(text) to anon, authenticated;
grant execute on function public.mb_uzak_inbox(text) to anon, authenticated;
grant execute on function public.mb_uzak_list(text) to anon, authenticated;
