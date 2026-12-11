-- Özet sayıları: arama günlüğünü indirmeden, tek taramada kova ve toplam.
create or replace function public.mb_dash_call_pack(
  p_from timestamptz,
  p_to timestamptz,
  p_firm uuid,
  p_agent uuid,
  p_grain text,
  p_termin_only boolean,
  p_ai boolean,
  p_detail boolean
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with src as materialized (
    select
      c.outcome,
      c.agent_id,
      c.campaign_id,
      coalesce(c.cost_usd, 0) as cost_usd,
      coalesce(c.ai_cost, 0) as ai_cost,
      coalesce(c.duration_sec, 0) as duration_sec,
      case
        when p_grain = 'hour' then to_char(timezone('Europe/Berlin', c.started_at), 'HH24')
        when p_grain = 'month' then to_char(timezone('Europe/Berlin', c.started_at), 'YYYY-MM')
        when p_grain = 'day' then to_char(timezone('Europe/Berlin', c.started_at), 'YYYY-MM-DD')
        else null
      end as bucket,
      (c.outcome in ('appointment', 'appointment_done')) as is_termin,
      (c.outcome in ('callback', 'callback_requested')) as is_cb,
      (c.outcome = 'voicemail') as is_vm,
      (c.outcome = 'negative') as is_neg,
      (c.outcome = 'no_answer') as is_na
    from public.call_logs c
    where c.started_at >= p_from
      and c.started_at <= p_to
      and (p_firm is null or c.firm_id = p_firm)
      and (p_agent is null or c.agent_id = p_agent)
      and (p_termin_only is not true or c.outcome in ('appointment', 'appointment_done'))
      and (
        p_ai is not true
        or c.work_type in ('ai_sales', 'ai_qc')
        or c.ai_staff_id is not null
      )
  ),
  wins as (
    select
      case
        when p_grain = 'hour' then to_char(timezone('Europe/Berlin', a.termin_tarih), 'HH24')
        when p_grain = 'month' then to_char(timezone('Europe/Berlin', a.termin_tarih), 'YYYY-MM')
        when p_grain = 'day' then to_char(timezone('Europe/Berlin', a.termin_tarih), 'YYYY-MM-DD')
        else null
      end as bucket,
      count(*)::integer as n
    from public.appointments a
    where p_detail is true
      and p_grain in ('hour', 'day', 'month')
      and a.termin_tarih >= p_from
      and a.termin_tarih <= p_to
      and a.durum = 'basarili'
      and (p_firm is null or a.firm_id = p_firm)
      and (p_agent is null or a.agent_id = p_agent)
    group by 1
  )
  select jsonb_build_object(
    'n', count(*)::integer,
    'termin', count(*) filter (where is_termin)::integer,
    'callback', count(*) filter (where is_cb)::integer,
    'machine', count(*) filter (where is_vm)::integer,
    'negative', count(*) filter (where is_neg)::integer,
    'no_answer', count(*) filter (where is_na)::integer,
    'cost', coalesce(sum(cost_usd), 0),
    'ai_cost', coalesce(sum(ai_cost), 0),
    'talk', coalesce(sum(duration_sec), 0)::integer,
    'buckets', case when p_detail is true and p_grain in ('hour', 'day', 'month') then (
      select coalesce(jsonb_agg(jsonb_build_object('k', bucket, 'n', n, 'termin', termin)), '[]'::jsonb)
      from (
        select bucket, count(*)::integer as n, count(*) filter (where is_termin)::integer as termin
        from src
        where bucket is not null
        group by bucket
      ) b
    ) else '[]'::jsonb end,
    'agents', case when p_detail is true then (
      select coalesce(jsonb_agg(jsonb_build_object('id', agent_id, 'n', n, 'termin', termin, 'talk', talk)), '[]'::jsonb)
      from (
        select agent_id, count(*)::integer as n,
          count(*) filter (where is_termin)::integer as termin,
          coalesce(sum(duration_sec), 0)::integer as talk
        from src
        where agent_id is not null
        group by agent_id
      ) ag
    ) else '[]'::jsonb end,
    'camps', case when p_detail is true then (
      select coalesce(jsonb_agg(jsonb_build_object('id', campaign_id, 'n', n, 'hit', hit)), '[]'::jsonb)
      from (
        select campaign_id, count(*)::integer as n,
          count(*) filter (where not is_na and not is_vm)::integer as hit
        from src
        where campaign_id is not null
        group by campaign_id
      ) cp
    ) else '[]'::jsonb end,
    'wins', case when p_detail is true then (
      select coalesce(jsonb_agg(jsonb_build_object('k', bucket, 'n', n)), '[]'::jsonb)
      from wins
      where bucket is not null
    ) else '[]'::jsonb end
  )
  from src;
$$;

revoke all on function public.mb_dash_call_pack(timestamptz, timestamptz, uuid, uuid, text, boolean, boolean, boolean) from public;
grant execute on function public.mb_dash_call_pack(timestamptz, timestamptz, uuid, uuid, text, boolean, boolean, boolean) to anon, authenticated, service_role;
