-- GeoCon haritasi her acilista randevu tablosunu binerli sayfalarla iniyordu.
-- Anon oturumu 3 saniyede kesiyor; kesilen sayfa uc kez yeniden deneniyordu.

create index if not exists appointments_firm_plz_idx
  on public.appointments (firm_id, plz);

create index if not exists appointments_firm_termin_idx
  on public.appointments (firm_id, termin_tarih desc, id desc);

create index if not exists appointments_termin_idx
  on public.appointments (termin_tarih desc, id desc);

create or replace function public.mb_geocon_plz(
  p_firm uuid default null,
  p_firms uuid[] default null,
  p_campaign uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with src as materialized (
    select
      case
        when length(digits) between 4 and 5 then lpad(digits, 5, '0')
        else null
      end as code,
      city,
      termin_tarih,
      durum,
      campaign_id
    from (
      select
        regexp_replace(coalesce(a.plz, ''), '[^0-9]', '', 'g') as digits,
        nullif(btrim(a.ortschaft), '') as city,
        a.termin_tarih,
        lower(btrim(coalesce(a.durum, ''))) as durum,
        a.campaign_id
      from public.appointments a
      where case
        when p_firm is not null then a.firm_id = p_firm
        when p_firms is not null and cardinality(p_firms) > 0 then a.firm_id = any (p_firms)
        else true
      end
    ) raw
  ),
  bounds as (
    select
      (((now() at time zone 'Europe/Berlin')::date - 180)::text || 'T00:00:00')::timestamptz as top_from,
      ((((now() at time zone 'Europe/Berlin')::date + 1)::text || 'T00:00:00'))::timestamptz as up_from,
      ((((now() at time zone 'Europe/Berlin')::date + 1)::text || 'T23:59:59'))::timestamptz as up_to
  ),
  counted as (
    select code, count(*)::integer as n
    from src
    where code is not null
    group by code
  ),
  topped as (
    select s.code, count(*)::integer as n, max(s.city) as city
    from src s
    cross join bounds b
    where s.code is not null
      and s.termin_tarih >= b.top_from
      and s.durum not in ('iptal', 'basarisiz')
      and (p_campaign is null or s.campaign_id = p_campaign)
    group by s.code
    order by count(*) desc, s.code
    limit 20
  ),
  upcoming as (
    select s.code, count(*)::integer as n, max(s.city) as city
    from src s
    cross join bounds b
    where s.code is not null
      and s.termin_tarih >= b.up_from
      and s.termin_tarih <= b.up_to
      and s.durum not in ('iptal', 'basarisiz')
      and (p_campaign is null or s.campaign_id = p_campaign)
    group by s.code
    order by count(*) desc, s.code
  )
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(code, n) from counted), '{}'::jsonb),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object('plz', code, 'count', n, 'city', coalesce(city, '')) order by n desc, code)
      from topped
    ), '[]'::jsonb),
    'upcoming', coalesce((
      select jsonb_agg(jsonb_build_object('plz', code, 'count', n, 'city', coalesce(city, '')) order by n desc, code)
      from upcoming
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.mb_geocon_plz(uuid, uuid[], uuid) from public;
grant execute on function public.mb_geocon_plz(uuid, uuid[], uuid) to anon, authenticated, service_role;
