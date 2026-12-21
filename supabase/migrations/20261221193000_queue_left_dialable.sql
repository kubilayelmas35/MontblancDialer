-- Kuyruk "Aranacak" sayısı kampanyanın "Kalan" kuralıyla aynı: bekleyen + geri arama
-- + (yeniden kuyruğa alma açıksa) uygun sonuçlar. Cevap yok artık kendiliğinden sayılmaz.
-- dial_idle uyarısı yalnız aranabilir kişileri sayar (durdurulmuş / manuel kuyruk hariç).

create or replace function public.mb_camp_counts(p_firm uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_payload jsonb;
  v_at timestamptz;
  v_fresh boolean := false;
begin
  if p_firm is null or not public.mb_same_firm(p_firm) then
    return null;
  end if;

  select s.payload, s.updated_at
    into v_payload, v_at
  from public.firm_count_snap s
  where s.firm_id = p_firm;

  v_fresh := v_payload is not null
    and v_at > now() - interval '30 seconds'
    and (
      (
        jsonb_array_length(coalesce(v_payload->'queues', '[]'::jsonb)) = 0
        or coalesce(v_payload->'queues'->0, '{}'::jsonb) ? 'left'
      )
      and coalesce(v_payload->>'scope', '') = 'active2'
    );
  if v_fresh then
    return v_payload;
  end if;

  if not pg_try_advisory_xact_lock(714203, hashtext(p_firm::text)) then
    return v_payload;
  end if;

  with camp as materialized (
    select
      id,
      coalesce(settings->>'recycle_configured', '') in ('true', '1')
        and coalesce(settings->>'recycle', '') in ('true', '1') as rec_on,
      coalesce(settings->'queue_meta', '{}'::jsonb) as queue_meta,
      case
        when coalesce(settings->>'recycle_max', '') ~ '^[0-9]+$'
          then least(5, greatest(1, (settings->>'recycle_max')::integer))
        else 1
      end as rec_max,
      case
        when coalesce(settings->>'recycle_delay', '') ~ '^[0-9]+$'
          then least(1440, greatest(0, (settings->>'recycle_delay')::integer))
        else 0
      end as rec_delay,
      coalesce(settings->'recycle_statuses', '[]'::jsonb) as rec_statuses
    from public.campaigns
    where firm_id = p_firm
  ),
  q as materialized (
    select qq.id,
           lower(coalesce(qq.name, '')) = 'manuel' as manuel,
           coalesce(qq.status, 'active') = 'active' as live,
           coalesce(cp.rec_on and coalesce(cp.queue_meta->(qq.id::text)->>'recycle', '') in ('true', '1'), false) as rec,
           coalesce(cp.rec_statuses, '[]'::jsonb) as rec_statuses,
           coalesce(cp.rec_max, 1) as rec_max
    from public.queues qq
    left join camp cp on cp.id = qq.campaign_id
    where qq.firm_id = p_firm
  ),
  camp_rows as (
    select
      c.campaign_id,
      count(*) filter (
        where coalesce(q.manuel, false) = false
          and (c.queue_id is null or coalesce(q.live, false))
          and (
          c.status = 'pending'
          or (c.status = 'callback' and (c.callback_at is null or c.callback_at <= now()))
          or (
            camp.rec_on
            and c.queue_id is not null
            and coalesce(camp.queue_meta->(c.queue_id::text)->>'recycle', '') in ('true', '1')
            and camp.rec_statuses ? c.status
            and coalesce(c.attempt_count, 0) < camp.rec_max
            and (c.last_called_at is null or c.last_called_at <= now() - make_interval(mins => camp.rec_delay))
          )
        )
      )::integer as left_n,
      count(*) filter (where c.status = 'calling')::integer as calling_n,
      count(*) filter (
        where c.queue_id is null and c.status in ('pending', 'no_answer', 'callback')
      )::integer as loose_n
    from public.contacts c
    join camp on camp.id = c.campaign_id
    left join q on q.id = c.queue_id
    where c.firm_id = p_firm
    group by c.campaign_id
  ),
  queue_rows as (
    select
      q.id as queue_id,
      count(c.id)::integer as n,
      count(c.id) filter (
        where c.status in ('pending', 'callback')
          or (
            not q.manuel
            and q.rec
            and q.rec_statuses ? c.status
            and coalesce(c.attempt_count, 0) < q.rec_max
          )
      )::integer as left_n,
      count(c.id) filter (where c.status = 'appointment')::integer as sales_n
    from q
    left join public.contacts c
      on c.queue_id = q.id and c.firm_id = p_firm
    group by q.id, q.manuel, q.rec, q.rec_statuses, q.rec_max
  )
  select jsonb_build_object(
    'scope', 'active2',
    'camps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', campaign_id,
        'left', left_n,
        'calling', calling_n,
        'loose', loose_n
      ))
      from camp_rows
    ), '[]'::jsonb),
    'queues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', queue_id,
        'n', n,
        'left', left_n,
        'sales', sales_n
      ))
      from queue_rows
    ), '[]'::jsonb)
  )
  into v_payload;

  update public.queues qu
  set total_contacts = src.n
  from (
    select (elem->>'id')::uuid as id, coalesce((elem->>'n')::int, 0) as n
    from jsonb_array_elements(coalesce(v_payload->'queues', '[]'::jsonb)) elem
  ) src
  where qu.id = src.id
    and qu.firm_id = p_firm
    and qu.total_contacts is distinct from src.n;

  insert into public.firm_count_snap (firm_id, payload, updated_at)
  values (p_firm, coalesce(v_payload, '{}'::jsonb), now())
  on conflict (firm_id) do update
    set payload = excluded.payload,
        updated_at = excluded.updated_at;

  return v_payload;
end;
$function$;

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
    left join public.queues q on q.id = c.queue_id
    where c.firm_id = f.firm_id and c.status = 'pending'
      and (c.queue_id is null or (coalesce(q.status, 'active') = 'active' and lower(coalesce(q.name, '')) <> 'manuel'));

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
