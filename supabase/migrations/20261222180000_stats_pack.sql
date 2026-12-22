-- Firma özeti: arama günlüğünü tarayıcıya indirmeden sunucuda toplar (4000 satır sınırı yerine).
create or replace function public.mb_stats_pack(
  p_from timestamptz,
  p_to timestamptz,
  p_firm uuid,
  p_camp uuid,
  p_agent uuid
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with src as materialized (
    select
      c.agent_id,
      c.campaign_id,
      c.firm_id,
      case when c.outcome = 'appointment_done' then 'appointment' else coalesce(nullif(trim(c.outcome), ''), '') end as o,
      coalesce(c.duration_sec, 0) as sec,
      coalesce(c.cost_usd, 0) as cost,
      c.operator_name,
      (c.ai_staff_id is not null or coalesce(c.work_type, '') like 'ai\_%') as is_ai,
      extract(hour from timezone('Europe/Berlin', c.started_at))::integer as h,
      left(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) as pre
    from public.call_logs c
    where c.started_at >= p_from
      and c.started_at <= p_to
      and (p_firm is null or c.firm_id = p_firm)
      and (p_camp is null or c.campaign_id = p_camp)
      and (p_agent is null or c.agent_id = p_agent)
  )
  select jsonb_build_object(
    'n', (select count(*) from src)::integer,
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'a', agent_id, 'c', campaign_id, 'f', firm_id, 'o', o,
        'n', n, 'sec', sec, 'nm', nm, 'ai', ai, 'role', role
      )), '[]'::jsonb)
      from (
        select s.agent_id, s.campaign_id, s.firm_id, s.o,
          count(*)::integer as n,
          sum(s.sec)::bigint as sec,
          max(s.operator_name) as nm,
          bool_or(s.is_ai) as ai,
          max(u.role) as role
        from src s
        left join public.users u on u.id = s.agent_id
        group by s.agent_id, s.campaign_id, s.firm_id, s.o
      ) g
    ),
    'hours', (
      select coalesce(jsonb_agg(jsonb_build_object('h', h, 'n', n, 'appt', appt)), '[]'::jsonb)
      from (
        select h, count(*)::integer as n, count(*) filter (where o = 'appointment')::integer as appt
        from src group by h
      ) x
    ),
    'paid', (
      select coalesce(jsonb_agg(jsonb_build_object('p', pre, 'sec', sec, 'eur', eur)), '[]'::jsonb)
      from (
        select pre, sum(sec)::bigint as sec, sum(cost) as eur
        from src where cost > 0 and pre <> '' group by pre
      ) x
    ),
    'open', (
      select coalesce(jsonb_agg(jsonb_build_object('p', pre, 'sec', sec, 'n', n)), '[]'::jsonb)
      from (
        select pre, sec, count(*)::integer as n
        from src where cost <= 0 and pre <> '' and sec > 0 group by pre, sec
      ) x
    ),
    'appts', (
      select coalesce(jsonb_agg(jsonb_build_object('a', agent_id, 'c', campaign_id, 'f', firm_id, 'n', n, 'nm', nm)), '[]'::jsonb)
      from (
        select a.agent_id, a.campaign_id, a.firm_id, count(*)::integer as n, max(u.name) as nm
        from public.appointments a
        left join public.users u on u.id = a.agent_id
        where a.termin_tarih is not null
          and a.durum not in ('ai_sales', 'callback')
          and (
            (a.kayit_tarihi >= p_from and a.kayit_tarihi <= p_to)
            or (a.termin_tarih >= p_from and a.termin_tarih <= p_to)
          )
          and (p_firm is null or a.firm_id = p_firm)
          and (p_camp is null or a.campaign_id = p_camp)
          and (p_agent is null or a.agent_id = p_agent)
        group by a.agent_id, a.campaign_id, a.firm_id
      ) x
    )
  );
$$;

revoke all on function public.mb_stats_pack(timestamptz, timestamptz, uuid, uuid, uuid) from public;
grant execute on function public.mb_stats_pack(timestamptz, timestamptz, uuid, uuid, uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
