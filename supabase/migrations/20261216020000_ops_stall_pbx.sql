-- Sistem günlüğü: santral (Hetzner) ayrı olay olarak yazılır.
-- Firma geneli satırda agent_id boş kalabilir; tekrarlar 8 saniyede birleşir.

create or replace function public.mb_ops_stall(
  p_firm uuid,
  p_agent uuid,
  p_kind text,
  p_ms integer,
  p_detail text
) returns void
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_kind text := left(coalesce(p_kind, ''), 40);
begin
  if v_kind not in (
    'pool_slow', 'pool_fail', 'pool_db', 'invite_busy', 'ice_timeout', 'page_gap',
    'pbx_down', 'pbx_slow', 'line_down', 'line_fail'
  ) then
    return;
  end if;
  if exists (
    select 1 from public.ops_stalls s
    where s.kind = v_kind
      and s.created_at > now() - interval '8 seconds'
      and s.firm_id is not distinct from p_firm
      and s.agent_id is not distinct from p_agent
  ) then
    return;
  end if;
  insert into public.ops_stalls (firm_id, agent_id, kind, ms, detail)
  values (p_firm, p_agent, v_kind, p_ms, left(coalesce(p_detail, ''), 200));
  delete from public.ops_stalls
  where id in (
    select id from public.ops_stalls
    where created_at < now() - interval '14 days'
    limit 40
  );
end;
$function$;
