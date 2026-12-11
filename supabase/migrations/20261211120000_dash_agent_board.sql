-- Özet temsilci tablosu: randevu satırı yerine durum sayımı.
create or replace function public.mb_dash_agent_board(
  p_from timestamptz,
  p_to timestamptz,
  p_firm uuid
)
returns table(agent_id uuid, durum text, n integer)
language sql
stable
security invoker
set search_path = public
as $$
  select a.agent_id, a.durum, count(*)::integer
  from public.appointments a
  where a.termin_tarih >= p_from
    and a.termin_tarih <= p_to
    and a.termin_tarih is not null
    and a.agent_id is not null
    and a.durum is distinct from 'ai_sales'
    and a.durum is distinct from 'callback'
    and (p_firm is null or a.firm_id = p_firm)
  group by a.agent_id, a.durum;
$$;

revoke all on function public.mb_dash_agent_board(timestamptz, timestamptz, uuid) from public;
grant execute on function public.mb_dash_agent_board(timestamptz, timestamptz, uuid) to anon, authenticated;
