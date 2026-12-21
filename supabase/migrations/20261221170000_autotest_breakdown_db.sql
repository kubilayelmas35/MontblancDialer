-- Otomatik test raporu: açılan her arama tek bir sonuca düşer (toplam = açılan arama),
-- bekleme sunucu saatinden, veritabanı yükü pg_stat_statements farkından.
drop function if exists public.mb_autotest_engine(uuid, timestamptz, timestamptz);

create or replace function public.mb_autotest_engine(p_firm uuid, p_from timestamptz, p_to timestamptz, p_end timestamptz default null)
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
  with legs as (
    select l.*,
      case
        when l.bridged_at is not null then 'talked'
        when l.human_at is not null and p_end is not null and l.human_at > p_end then 'after_end'
        when l.human_at is not null and l.status = 'human' then 'waiting'
        when l.human_at is not null then 'hung_up'
        when l.status in ('voicemail', 'no_answer', 'unused', 'busy', 'phone_off') then l.status
        when l.status in ('queued', 'ringing') then 'ringing'
        else 'other'
      end as bucket
    from public.amd_legs l
    where l.firm_id = p_firm and l.pool and l.created_at between p_from and p_to
  )
  select jsonb_build_object(
    'legs', count(*),
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from legs group by 1) s), '{}'::jsonb),
    'breakdown', coalesce((select jsonb_object_agg(bucket, n) from (select bucket, count(*) n from legs group by 1) b), '{}'::jsonb),
    'human', count(*) filter (where human_at is not null),
    'bridged', count(*) filter (where bridged_at is not null),
    'human_not_bridged', count(*) filter (where human_at is not null and bridged_at is null and (p_end is null or human_at <= p_end)),
    'avg_ring_to_human_ms', round(avg(extract(epoch from (human_at - created_at)) * 1000) filter (where human_at is not null)),
    'avg_human_to_bridge_ms', round(avg(extract(epoch from (bridged_at - human_at)) * 1000) filter (where bridged_at is not null and human_at is not null)),
    'max_human_to_bridge_ms', round(max(extract(epoch from (bridged_at - human_at)) * 1000) filter (where bridged_at is not null and human_at is not null)),
    'waits', coalesce(jsonb_object_agg(token, round(extract(epoch from (bridged_at - human_at)) * 1000)) filter (where bridged_at is not null and human_at is not null and token is not null), '{}'::jsonb)
  ) into v
  from legs;
  return v;
end;
$$;

-- Tüm veritabanının o anki toplam sorgu süresi; başta ve sonda alınır, fark test süresindeki yüktür.
create or replace function public.mb_autotest_dbstat()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v jsonb;
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'at', now(),
    'exec_ms', round(coalesce(sum(s.total_exec_time), 0)),
    'calls', coalesce(sum(s.calls), 0),
    'conns', (select count(*) from pg_stat_activity a where a.datname = current_database()),
    'active', (select count(*) from pg_stat_activity a where a.datname = current_database() and a.state = 'active'),
    'max_conns', current_setting('max_connections')::int
  ) into v
  from extensions.pg_stat_statements s
  where s.dbid = (select oid from pg_database where datname = current_database());
  return v;
end;
$$;

revoke all on function public.mb_autotest_engine(uuid, timestamptz, timestamptz, timestamptz) from public;
revoke all on function public.mb_autotest_dbstat() from public;
grant execute on function public.mb_autotest_engine(uuid, timestamptz, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.mb_autotest_dbstat() to anon, authenticated;
