-- Otomatik test çalıştırmaları: süper admin raporu ve indirme için saklanır.
create table if not exists public.autotest_runs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms(id) on delete cascade,
  started_by uuid references public.users(id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  opts jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  seats jsonb not null default '[]'::jsonb,
  calls jsonb not null default '[]'::jsonb,
  log jsonb not null default '[]'::jsonb,
  engine jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists autotest_runs_firm_started_idx on public.autotest_runs (firm_id, started_at desc);

alter table public.autotest_runs enable row level security;
revoke all on public.autotest_runs from anon, authenticated;

-- Arama motoru tarafı: test aralığında havuz bacakları ne oldu.
create or replace function public.mb_autotest_engine(p_firm uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'legs', count(*),
    'by_status', coalesce((select jsonb_object_agg(status, n) from (
        select l2.status, count(*) n from public.amd_legs l2
        where l2.firm_id = p_firm and l2.pool and l2.created_at between p_from and p_to group by 1) s), '{}'::jsonb),
    'human', count(*) filter (where l.human_at is not null),
    'bridged', count(*) filter (where l.bridged_at is not null),
    'human_not_bridged', count(*) filter (where l.human_at is not null and l.bridged_at is null),
    'avg_ring_to_human_ms', round(avg(extract(epoch from (l.human_at - l.created_at)) * 1000) filter (where l.human_at is not null)),
    'avg_human_to_bridge_ms', round(avg(extract(epoch from (l.bridged_at - l.human_at)) * 1000) filter (where l.bridged_at is not null and l.human_at is not null)),
    'max_human_to_bridge_ms', round(max(extract(epoch from (l.bridged_at - l.human_at)) * 1000) filter (where l.bridged_at is not null and l.human_at is not null))
  ) into v
  from public.amd_legs l
  where l.firm_id = p_firm and l.pool and l.created_at between p_from and p_to;
  return v;
end;
$$;

create or replace function public.mb_autotest_save(p_run jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_id := coalesce(nullif(p_run->>'id', '')::uuid, gen_random_uuid());
  insert into public.autotest_runs as r (id, firm_id, started_by, started_at, ended_at, opts, summary, seats, calls, log, engine, updated_at)
  values (
    v_id,
    (p_run->>'firm_id')::uuid,
    mb_private.actor_id(),
    (p_run->>'started_at')::timestamptz,
    nullif(p_run->>'ended_at', '')::timestamptz,
    coalesce(p_run->'opts', '{}'::jsonb),
    coalesce(p_run->'summary', '{}'::jsonb),
    coalesce(p_run->'seats', '[]'::jsonb),
    coalesce(p_run->'calls', '[]'::jsonb),
    coalesce(p_run->'log', '[]'::jsonb),
    coalesce(p_run->'engine', '{}'::jsonb),
    now()
  )
  on conflict (id) do update set
    ended_at = excluded.ended_at,
    opts = excluded.opts,
    summary = excluded.summary,
    seats = excluded.seats,
    calls = excluded.calls,
    log = excluded.log,
    engine = excluded.engine,
    updated_at = now();
  return v_id;
end;
$$;

create or replace function public.mb_autotest_list(p_firm uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'firm', f.name, 'started_at', r.started_at, 'ended_at', r.ended_at, 'summary', r.summary
    ) order by r.started_at desc)
    from (select * from public.autotest_runs
          where p_firm is null or firm_id = p_firm
          order by started_at desc limit 30) r
    join public.firms f on f.id = r.firm_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.mb_autotest_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select to_jsonb(r) || jsonb_build_object('firm', f.name)
          from public.autotest_runs r join public.firms f on f.id = r.firm_id where r.id = p_id);
end;
$$;

revoke all on function public.mb_autotest_engine(uuid, timestamptz, timestamptz) from public;
revoke all on function public.mb_autotest_save(jsonb) from public;
revoke all on function public.mb_autotest_list(uuid) from public;
revoke all on function public.mb_autotest_get(uuid) from public;
grant execute on function public.mb_autotest_engine(uuid, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.mb_autotest_save(jsonb) to anon, authenticated;
grant execute on function public.mb_autotest_list(uuid) to anon, authenticated;
grant execute on function public.mb_autotest_get(uuid) to anon, authenticated;
