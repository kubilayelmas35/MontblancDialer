-- Sistem günlüğü: dakikalık sağlık örneği + tarayıcı takılma raporu + zaman çizelgesi.
-- Veritabanı tıkanınca kayıt da yazılamıyordu; tarayıcı olayları bekletip sonra gönderir,
-- pg_cron'un başlatamadığı dakikalar cron.job_run_details'tan okunur.

create table if not exists public.ops_health (
  at timestamptz not null,
  firm_id uuid not null,
  online integer not null default 0,
  ready integer not null default 0,
  on_call integer not null default 0,
  legs integer not null default 0,
  stuck integer not null default 0,
  calls integer not null default 0,
  pending integer not null default 0,
  db_conns integer not null default 0,
  db_active integer not null default 0,
  longest_ms integer not null default 0,
  primary key (firm_id, at)
);

create index if not exists ops_health_at_idx on public.ops_health (at desc);

alter table public.ops_health enable row level security;
revoke all on table public.ops_health from public, anon, authenticated;

create index if not exists ops_stalls_firm_created_idx on public.ops_stalls (firm_id, created_at desc);
create index if not exists amd_legs_firm_created_idx on public.amd_legs (firm_id, created_at);

create or replace function public.mb_ops_sample()
returns void
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_at timestamptz := date_trunc('minute', now());
  v_conns integer;
  v_active integer;
  v_longest integer;
  f record;
  v_online integer;
  v_ready integer;
  v_on_call integer;
  v_legs integer;
  v_stuck integer;
  v_calls integer;
  v_pending integer;
  v_prev record;
  v_idle record;
begin
  select count(*),
         count(*) filter (where a.state = 'active'),
         coalesce(max(extract(epoch from now() - a.query_start) * 1000)
           filter (where a.state = 'active' and a.pid <> pg_backend_pid()), 0)::integer
    into v_conns, v_active, v_longest
  from pg_stat_activity a
  where a.backend_type = 'client backend';

  for f in
    select distinct x.firm_id from (
      select s.firm_id from public.agent_sessions s
      where s.firm_id is not null and s.last_seen > now() - interval '2 minutes'
      union
      select l.firm_id from public.amd_legs l
      where l.firm_id is not null and l.created_at > now() - interval '60 seconds'
    ) x
  loop
    select count(*) filter (where s.status <> 'offline'),
           count(*) filter (where s.status in ('ready', 'calling')),
           count(*) filter (where s.status = 'on_call')
      into v_online, v_ready, v_on_call
    from public.agent_sessions s
    where s.firm_id = f.firm_id and s.last_seen > now() - interval '90 seconds';

    select count(*), count(*) filter (where l.status = 'stuck')
      into v_legs, v_stuck
    from public.amd_legs l
    where l.firm_id = f.firm_id and l.pool and l.created_at > now() - interval '60 seconds';

    select count(*) into v_calls
    from public.call_logs c
    where c.firm_id = f.firm_id and c.started_at > now() - interval '60 seconds';

    select count(*) into v_pending
    from public.contacts c
    join public.campaigns cp on cp.id = c.campaign_id and cp.status = 'active'
    where c.firm_id = f.firm_id and c.status = 'pending';

    insert into public.ops_health (at, firm_id, online, ready, on_call, legs, stuck, calls, pending, db_conns, db_active, longest_ms)
    values (v_at, f.firm_id, v_online, v_ready, v_on_call, v_legs, v_stuck, v_calls, v_pending, v_conns, v_active, v_longest)
    on conflict (firm_id, at) do update set
      online = excluded.online, ready = excluded.ready, on_call = excluded.on_call,
      legs = excluded.legs, stuck = excluded.stuck, calls = excluded.calls, pending = excluded.pending,
      db_conns = excluded.db_conns, db_active = excluded.db_active, longest_ms = excluded.longest_ms;

    -- Hazır temsilci + aranacak kişi var ama iki dakikadır hiç arama açılmadı.
    if v_ready > 0 and v_legs = 0 and v_calls = 0 and v_pending > 0 then
      select h.ready, h.legs, h.calls into v_prev
      from public.ops_health h
      where h.firm_id = f.firm_id and h.at = v_at - interval '1 minute';
      if found and v_prev.ready > 0 and v_prev.legs = 0 and v_prev.calls = 0 then
        select s.id, s.created_at, s.ms into v_idle
        from public.ops_stalls s
        where s.firm_id = f.firm_id and s.kind = 'dial_idle'
          and s.created_at > now() - interval '2 hours'
        order by s.created_at desc limit 1;
        if found and v_idle.created_at + make_interval(secs => coalesce(v_idle.ms, 0) / 1000.0) > now() - interval '150 seconds' then
          update public.ops_stalls
          set ms = (extract(epoch from now() - v_idle.created_at) * 1000)::integer + 60000,
              detail = format('%s hazır, %s bekleyen kişi', v_ready, v_pending)
          where id = v_idle.id;
        else
          insert into public.ops_stalls (firm_id, agent_id, kind, ms, detail, created_at)
          values (f.firm_id, null, 'dial_idle', 120000, format('%s hazır, %s bekleyen kişi', v_ready, v_pending), now() - interval '1 minute');
        end if;
      end if;
    end if;
  end loop;

  if (v_active >= 20 or v_longest >= 10000)
    and not exists (
      select 1 from public.ops_stalls s
      where s.kind = 'db_slow' and s.created_at > now() - interval '2 minutes'
    ) then
    insert into public.ops_stalls (firm_id, agent_id, kind, ms, detail)
    values (null, null, 'db_slow', v_longest, format('%s aktif sorgu, %s bağlantı', v_active, v_conns));
  end if;

  delete from public.ops_health
  where (firm_id, at) in (
    select h.firm_id, h.at from public.ops_health h
    where h.at < now() - interval '30 days'
    limit 200
  );
end;
$function$;

revoke all on function public.mb_ops_sample() from public, anon, authenticated;

-- Tarayıcıdan gelen takılma olayları. Kimlik oturumdan okunur, parametre olarak alınmaz.
create or replace function public.mb_ops_report(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_agent uuid := mb_private.actor_id();
  v_firm uuid := mb_private.actor_firm();
  v_n integer := 0;
  e jsonb;
  v_kind text;
  v_at timestamptz;
  v_ms integer;
  v_raw text;
begin
  if v_agent is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  if (
    select count(*) from public.ops_stalls s
    where s.agent_id = v_agent and s.created_at > now() - interval '10 minutes'
  ) >= 300 then
    return 0;
  end if;
  for e in select value from jsonb_array_elements(p_events) limit 20 loop
    v_kind := left(coalesce(e->>'kind', ''), 40);
    if v_kind not in (
      'api_slow', 'api_fail', 'db_busy', 'page_gap', 'page_crash',
      'ice_timeout', 'invite_busy', 'line_down', 'line_fail'
    ) then
      continue;
    end if;
    v_raw := coalesce(e->>'at', '');
    v_at := case
      when v_raw ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}' then v_raw::timestamptz
      else now()
    end;
    if v_at > now() or v_at < now() - interval '1 day' then
      v_at := now();
    end if;
    v_raw := coalesce(e->>'ms', '');
    v_ms := case when v_raw ~ '^\d{1,9}$' then least(v_raw::bigint, 3600000)::integer else null end;
    if exists (
      select 1 from public.ops_stalls s
      where s.agent_id = v_agent and s.kind = v_kind
        and s.created_at between v_at - interval '8 seconds' and v_at + interval '8 seconds'
    ) then
      continue;
    end if;
    insert into public.ops_stalls (firm_id, agent_id, kind, ms, detail, created_at)
    values (v_firm, v_agent, v_kind, v_ms, left(coalesce(e->>'detail', ''), 200), v_at);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

revoke all on function public.mb_ops_report(jsonb) from public;
grant execute on function public.mb_ops_report(jsonb) to anon, authenticated;

-- Süper admin zaman çizelgesi: grafik serisi + olay listesi.
create or replace function public.mb_ops_timeline(p_from timestamptz, p_to timestamptz, p_firm uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to public, pg_temp
as $function$
declare
  v_to timestamptz := least(coalesce(p_to, now()), now() + interval '1 minute');
  v_from timestamptz;
  v_bucket integer;
  v_series jsonb;
  v_events jsonb;
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_from := greatest(coalesce(p_from, v_to - interval '1 day'), v_to - interval '31 days');
  v_bucket := case
    when v_to - v_from <= interval '6 hours' then 60
    when v_to - v_from <= interval '2 days' then 300
    else 3600
  end;

  -- Arama sayıları kayıtlardan (geçmiş günler de görünür); hazır/DB yalnız örneklerden.
  with slots as (
    select g as t
    from generate_series(
      to_timestamp(floor(extract(epoch from v_from) / v_bucket) * v_bucket),
      v_to,
      make_interval(secs => v_bucket)
    ) g
  ), minute as (
    select h.at,
           sum(h.online) as online, sum(h.ready) as ready, sum(h.on_call) as on_call,
           max(h.db_active) as db_active, max(h.longest_ms) as longest_ms
    from public.ops_health h
    where h.at >= v_from and h.at <= v_to
      and (p_firm is null or h.firm_id = p_firm)
    group by h.at
  ), hb as (
    select to_timestamp(floor(extract(epoch from m.at) / v_bucket) * v_bucket) as t,
           max(m.online) as online, max(m.ready) as ready, max(m.on_call) as on_call,
           max(m.db_active) as db_active, max(m.longest_ms) as longest_ms
    from minute m
    group by 1
  ), lb as (
    select to_timestamp(floor(extract(epoch from l.created_at) / v_bucket) * v_bucket) as t,
           count(*) as legs, count(*) filter (where l.status = 'stuck') as stuck
    from public.amd_legs l
    where l.pool and l.created_at >= v_from and l.created_at <= v_to
      and (p_firm is null or l.firm_id = p_firm)
    group by 1
  ), cb as (
    select to_timestamp(floor(extract(epoch from c.started_at) / v_bucket) * v_bucket) as t,
           count(*) as calls, count(*) filter (where c.agent_id is not null and coalesce(c.duration_sec, 0) > 0) as talks
    from public.call_logs c
    where c.started_at >= v_from and c.started_at <= v_to
      and (p_firm is null or c.firm_id = p_firm)
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    't', s.t, 'online', hb.online, 'ready', hb.ready, 'on_call', hb.on_call,
    'legs', coalesce(lb.legs, 0), 'stuck', coalesce(lb.stuck, 0),
    'calls', coalesce(cb.calls, 0), 'talks', coalesce(cb.talks, 0),
    'db_active', hb.db_active, 'longest_ms', hb.longest_ms
  ) order by s.t), '[]'::jsonb) into v_series
  from slots s
  left join hb on hb.t = s.t
  left join lb on lb.t = s.t
  left join cb on cb.t = s.t;

  with ev as (
    select s.created_at as t, s.kind, s.ms, s.detail, s.firm_id, s.agent_id
    from public.ops_stalls s
    where s.created_at >= v_from and s.created_at <= v_to
      and (p_firm is null or s.firm_id = p_firm or s.firm_id is null)
    union all
    select d.start_time, 'cron_fail', (extract(epoch from d.end_time - d.start_time) * 1000)::integer,
           j.jobname || ': ' || left(coalesce(d.return_message, ''), 120), null::uuid, null::uuid
    from cron.job_run_details d
    join cron.job j on j.jobid = d.jobid
    where d.start_time >= v_from and d.start_time <= v_to and d.status = 'failed'
  ), top as (
    select * from ev order by t desc limit 500
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    't', top.t, 'kind', top.kind, 'ms', top.ms, 'detail', top.detail,
    'who', u.name, 'firm', f.name
  ) order by top.t desc), '[]'::jsonb) into v_events
  from top
  left join public.users u on u.id = top.agent_id
  left join public.firms f on f.id = top.firm_id;

  return jsonb_build_object('bucket', v_bucket, 'from', v_from, 'to', v_to, 'series', v_series, 'events', v_events);
end;
$function$;

revoke all on function public.mb_ops_timeline(timestamptz, timestamptz, uuid) from public;
grant execute on function public.mb_ops_timeline(timestamptz, timestamptz, uuid) to anon, authenticated;

select cron.schedule('mb-ops-sample', '* * * * *', 'select public.mb_ops_sample()');
