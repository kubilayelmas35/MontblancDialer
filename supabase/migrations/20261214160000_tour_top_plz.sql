-- Tur planlayici her dakika 180 gunluk randevuyu sayfa sayfa iniyordu.
-- Kampanya basina en cok randevu alinan posta kodu burada bulunur; tarayici saatte bir sorar.

create or replace function public.mb_tour_top_plz(p_firm uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with src as (
    select campaign_id, lpad(digits, 5, '0') as code, termin_tarih
    from (
      select
        a.campaign_id,
        regexp_replace(coalesce(a.plz, ''), '[^0-9]', '', 'g') as digits,
        a.termin_tarih
      from public.appointments a
      where a.firm_id = p_firm
        and a.termin_tarih >= (((now() at time zone 'Europe/Berlin')::date - 180)::text || 'T00:00:00')::timestamptz
        and a.durum not in ('iptal', 'basarisiz')
        and a.campaign_id is not null
    ) raw
    where length(digits) between 4 and 5
  ),
  grouped as (
    select campaign_id, code, count(*)::integer as n, min(termin_tarih) as first_at
    from src
    group by campaign_id, code
  ),
  best as (
    select distinct on (campaign_id) campaign_id, code, n
    from grouped
    order by campaign_id, n desc, first_at asc, code
  )
  select coalesce(
    jsonb_agg(jsonb_build_object('campaign_id', campaign_id, 'plz', code, 'n', n)),
    '[]'::jsonb
  )
  from best;
$$;

revoke all on function public.mb_tour_top_plz(uuid) from public;
grant execute on function public.mb_tour_top_plz(uuid) to anon, authenticated, service_role;
