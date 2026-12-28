-- Rapor ve yıllık muhasebe, ham satırları tarayıcıya indirmeden toplar.
-- Dialer ile aynı indeksleri kullanır: call_logs(firm_id, started_at),
-- agent_status_log(firm_id, started_at), appointments(firm_id, termin_tarih).

create or replace function public.mb_rep_status_span(
  p_from timestamptz,
  p_to timestamptz,
  p_firm uuid
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with logs as (
    select
      l.agent_id,
      l.status,
      l.started_at,
      l.ended_at,
      coalesce(l.duration_sec, 0) as duration_sec,
      s.status as sess_status,
      s.last_seen
    from public.agent_status_log l
    left join public.agent_sessions s on s.agent_id = l.agent_id
    where l.started_at >= p_from
      and l.started_at <= p_to
      and (p_firm is null or l.firm_id = p_firm)
      and l.status in ('break', 'ready', 'wrapping')
  ),
  spanned as (
    select
      agent_id,
      status,
      case
        when ended_at is not null then greatest(duration_sec, 0)
        when sess_status = status and last_seen > now() - interval '90 seconds'
          then least(greatest(floor(extract(epoch from (now() - started_at)))::int, 0), 8 * 3600)
        else greatest(duration_sec, 0)
      end as sec,
      (ended_at is null and status = 'break') as open_break
    from logs
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'a', agent_id,
        'wait', wait_sec,
        'brk', brk_sec,
        'open_break', open_break
      ))
      from (
        select
          agent_id,
          coalesce(sum(sec) filter (where status in ('ready', 'wrapping')), 0)::int as wait_sec,
          coalesce(sum(sec) filter (where status = 'break'), 0)::int as brk_sec,
          bool_or(open_break) as open_break
        from spanned
        group by agent_id
      ) g
    ), '[]'::jsonb)
  );
$$;

create or replace function public.mb_muh_year_pack(
  p_firm uuid,
  p_year int
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'appts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'ym', ym,
        'agent_id', agent_id,
        'customer_id', customer_id,
        'durum', 'basarili',
        'n', n
      ))
      from (
        select
          to_char(a.termin_tarih AT TIME ZONE 'UTC', 'YYYY-MM') as ym,
          a.agent_id,
          a.customer_id,
          count(*)::int as n
        from public.appointments a
        join public.users u on u.id = a.agent_id
        where a.firm_id = p_firm
          and u.firm_id = p_firm
          and coalesce(u.is_active, true)
          and a.termin_tarih >= (p_year::text || '-01-01')::timestamp
          and a.termin_tarih <= (p_year::text || '-12-31 23:59:59')::timestamp
          and lower(a.durum) in ('basarili', 'başarılı')
        group by 1, 2, 3
      ) g
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.mb_rep_status_span(timestamptz, timestamptz, uuid) from public;
grant execute on function public.mb_rep_status_span(timestamptz, timestamptz, uuid) to anon, authenticated, service_role;

revoke all on function public.mb_muh_year_pack(uuid, int) from public;
grant execute on function public.mb_muh_year_pack(uuid, int) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
