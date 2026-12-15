-- Kampanya ve kuyruk sayilari tek taramada. Kuyruk islemleri kisi listesini indirmez.
-- Toplam, sayimi yenileyen oturumda yazilir; her sekme ayri PATCH atmaz.

create or replace function public.mb_camp_counts(p_firm uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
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
      jsonb_array_length(coalesce(v_payload->'queues', '[]'::jsonb)) = 0
      or coalesce(v_payload->'queues'->0, '{}'::jsonb) ? 'left'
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
    select id, lower(coalesce(name, '')) = 'manuel' as manuel
    from public.queues
    where firm_id = p_firm
  ),
  camp_rows as (
    select
      c.campaign_id,
      count(*) filter (
        where coalesce(q.manuel, false) = false and (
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
        where case
          when q.manuel then c.status in ('pending', 'callback')
          else c.status in ('pending', 'no_answer', 'callback')
        end
      )::integer as left_n,
      count(c.id) filter (where c.status = 'appointment')::integer as sales_n
    from q
    left join public.contacts c
      on c.queue_id = q.id and c.firm_id = p_firm
    group by q.id, q.manuel
  )
  select jsonb_build_object(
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
$$;

revoke all on function public.mb_camp_counts(uuid) from public;
grant execute on function public.mb_camp_counts(uuid) to anon, authenticated, service_role;

create or replace function public.mb_queue_ops(p_queue uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_firm uuid;
  v_out jsonb;
begin
  select q.firm_id into v_firm from public.queues q where q.id = p_queue;
  if v_firm is null or not public.mb_same_firm(v_firm) then
    return null;
  end if;

  select jsonb_build_object(
    'counts', coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb),
    'renew', coalesce(
      jsonb_object_agg(s.status, s.levels) filter (where s.levels <> '[]'::jsonb),
      '{}'::jsonb
    )
  )
  into v_out
  from (
    select
      c.status,
      count(*)::int as n,
      coalesce(
        jsonb_agg(distinct (c.extra->>'revert_n')::int)
          filter (where coalesce(c.extra->>'revert_n', '') ~ '^[1-9][0-9]*$'),
        '[]'::jsonb
      ) as levels
    from public.contacts c
    where c.queue_id = p_queue
      and c.firm_id = v_firm
      and (p_from is null or c.created_at >= p_from::timestamptz)
      and (p_to is null or c.created_at < (p_to + 1)::timestamptz)
    group by c.status
  ) s;

  return coalesce(v_out, '{"counts":{},"renew":{}}'::jsonb);
end;
$$;

revoke all on function public.mb_queue_ops(uuid, date, date) from public;
grant execute on function public.mb_queue_ops(uuid, date, date) to anon, authenticated, service_role;
