-- Süper admin kasma raporu. Yalnız yavaş, düşen veya donan anlar yazılır.

create table if not exists public.ops_stalls (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid,
  agent_id uuid,
  kind text not null,
  ms integer,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists ops_stalls_created_idx on public.ops_stalls (created_at desc);

alter table public.ops_stalls enable row level security;

drop policy if exists ops_stalls_super_read on public.ops_stalls;
create policy ops_stalls_super_read on public.ops_stalls
  for select to anon, authenticated
  using (coalesce(mb_private.actor_is_super(), false));

revoke all on table public.ops_stalls from public, anon, authenticated;
grant select on table public.ops_stalls to anon, authenticated;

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
  if v_kind not in ('pool_slow', 'pool_fail', 'pool_db', 'invite_busy', 'ice_timeout', 'page_gap') then
    return;
  end if;
  if exists (
    select 1 from public.ops_stalls s
    where s.agent_id = p_agent
      and s.kind = v_kind
      and s.created_at > now() - interval '8 seconds'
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

revoke all on function public.mb_ops_stall(uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.mb_ops_stall(uuid, uuid, text, integer, text) to service_role;
