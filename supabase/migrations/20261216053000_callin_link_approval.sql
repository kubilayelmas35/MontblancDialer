-- Callink. Bağlantı, karşı taraf onaylamadan açılmaz. Şifre listede durmaz.

create table if not exists public.uzak_requests (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null,
  to_user uuid not null,
  firm_id uuid,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answered_at timestamptz
);

alter table public.uzak_requests enable row level security;
revoke all on table public.uzak_requests from public, anon, authenticated;

create index if not exists uzak_requests_to_idx on public.uzak_requests (to_user, status, expires_at);
create index if not exists uzak_requests_from_idx on public.uzak_requests (from_user, created_at desc);

create or replace function public.mb_uzak_list()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_role text;
  v_firm uuid;
  v_rows jsonb;
  v_host text;
  v_ready boolean;
  v_can boolean;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.role, u.firm_id into v_role, v_firm from public.users u where u.id = v_user;
  select c.host, length(coalesce(c.public_key, '')) >= 20
    into v_host, v_ready
  from public.uzak_config c where c.id = 1;
  v_can := v_role = 'super_admin' or v_role in ('admin', 'firm_admin');
  if not v_can then
    return jsonb_build_object(
      'rows', '[]'::jsonb,
      'ready', coalesce(v_ready, false),
      'host', coalesce(v_host, ''),
      'super', false,
      'can_ask', false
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
      coalesce(m.desk_id, '') ~ '^[0-9A-Za-z_]{6,32}$' as has_desk,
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
    left join public.uzak_machines m on m.user_id = u.id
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
    'can_ask', true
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
  select exists (
    select 1 from public.uzak_machines m
    where m.user_id = p_user and m.desk_id ~ '^[0-9A-Za-z_]{6,32}$'
  ) into v_desk;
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

create or replace function public.mb_uzak_inbox()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_in jsonb;
  v_out jsonb;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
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

create or replace function public.mb_uzak_answer(p_id uuid, p_yes boolean)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_n int;
begin
  if v_user is null or p_id is null then
    return jsonb_build_object('error', 'auth');
  end if;
  update public.uzak_requests r
    set status = case when coalesce(p_yes, false) then 'approved' else 'denied' end,
        answered_at = now()
  where r.id = p_id and r.to_user = v_user and r.status = 'pending' and r.expires_at > now();
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('error', 'expired');
  end if;
  return jsonb_build_object('ok', true, 'yes', coalesce(p_yes, false));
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
  return jsonb_build_object('ok', true, 'desk_id', v_desk, 'secret', v_secret);
end;
$function$;

revoke all on function public.mb_uzak_ask(uuid) from public;
revoke all on function public.mb_uzak_inbox() from public;
revoke all on function public.mb_uzak_answer(uuid, boolean) from public;
revoke all on function public.mb_uzak_open(uuid) from public;
grant execute on function public.mb_uzak_ask(uuid) to anon, authenticated;
grant execute on function public.mb_uzak_inbox() to anon, authenticated;
grant execute on function public.mb_uzak_answer(uuid, boolean) to anon, authenticated;
grant execute on function public.mb_uzak_open(uuid) to anon, authenticated;
