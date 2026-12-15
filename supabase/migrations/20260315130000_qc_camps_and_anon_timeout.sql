-- QC: tarihteki kampanyaları distinct döndür (8000 satır çekmek yerine)
-- Anon timeout: tarayıcı anon key kullandığı için 3s → 8s (authenticated ile aynı)

alter role anon set statement_timeout = '8s';

create or replace function public.mb_qc_camps_in_range(
  p_firm uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table(id uuid, name text)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select distinct c.id, c.name
  from public.appointments a
  join public.campaigns c on c.id = a.campaign_id
  where a.firm_id = p_firm
    and a.campaign_id is not null
    and (p_from is null or a.termin_tarih >= p_from)
    and (p_to is null or a.termin_tarih <= p_to)
  order by c.name;
$$;

grant execute on function public.mb_qc_camps_in_range(uuid, timestamptz, timestamptz)
  to anon, authenticated, service_role;
