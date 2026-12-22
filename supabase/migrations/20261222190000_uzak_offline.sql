-- Callink: kurulu ama çevrimdışı cihazları da listele (son görülme ile).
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
    'live', q.live,
    'last_seen', q.last_seen,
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
      case when q_live.live then s.status else 'offline' end as status,
      q_live.live,
      s.last_seen,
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
    cross join lateral (select (
        (s.status in ('on_call', 'calling', 'wrapping') and s.last_seen > now() - interval '15 minutes')
        or (s.status in ('ready', 'online', 'break') and s.last_seen > now() - interval '90 seconds')
      ) as live) q_live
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
      and (q_live.live or (exists (select 1 from mb_private.uzak_pick(u.id)) and s.last_seen > now() - interval '30 days'))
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

grant execute on function public.mb_uzak_list(text) to anon, authenticated;
