-- Telefon push: cihaz anahtarları, oturumdan kimlik; gönderici (push-dispatch) dakikada bir mb_push_due okur.

create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  lang text not null default 'tr' check (lang in ('tr', 'de')),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;
revoke all on table public.push_tokens from public, anon, authenticated;

create table if not exists public.push_sent (
  key text primary key,
  at timestamptz not null default now()
);

alter table public.push_sent enable row level security;
revoke all on table public.push_sent from public, anon, authenticated;

create or replace function public.mb_push_register(p_platform text, p_token text, p_lang text default 'tr')
returns boolean
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_user uuid := mb_private.session_user_id();
begin
  if v_user is null then
    return false;
  end if;
  if p_platform not in ('android', 'ios') or length(coalesce(p_token, '')) not between 20 and 4096 then
    return false;
  end if;
  insert into public.push_tokens (token, user_id, platform, lang, updated_at)
  values (p_token, v_user, p_platform, case when p_lang = 'de' then 'de' else 'tr' end, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        lang = excluded.lang,
        updated_at = now();
  return true;
end;
$$;

revoke all on function public.mb_push_register(text, text, text) from public;
grant execute on function public.mb_push_register(text, text, text) to anon, authenticated, service_role;

create or replace function public.mb_push_unregister(p_token text)
returns void
language sql
security definer
set search_path to public, pg_temp
as $$
  delete from public.push_tokens where token = p_token;
$$;

revoke all on function public.mb_push_unregister(text) from public;
grant execute on function public.mb_push_unregister(text) to anon, authenticated, service_role;

-- Her öğe bir kez döner: anahtar push_sent'e yazılır.
create or replace function public.mb_push_due()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_out jsonb;
begin
  delete from public.push_sent where at < now() - interval '3 days';

  with wv as (
    select 'wv:' || w.id || ':' || floor(extract(epoch from w.termin_zaman))::bigint as key, 'wv' as kind, w.agent_id as user_id,
           w.id::text as ref,
           jsonb_build_object(
             'name', coalesce(nullif(trim(w.nachname), ''), ''),
             'at', w.termin_zaman,
             'note', left(coalesce(w.notiz, ''), 140),
             'ids', w.id::text
           ) as data
    from public.wiedervorlage w
    where w.durum = 'bekliyor'
      and w.agent_id is not null
      and w.termin_zaman between now() - interval '2 minutes' and now() + interval '5 minutes'
  ),
  ops as (
    select 'ops:' || s.kind || ':' || floor(extract(epoch from now()) / 600)::bigint as key,
           'ops' as kind,
           s.kind as ref,
           jsonb_build_object(
             'op', s.kind,
             'count', count(*),
             'detail', left((array_agg(coalesce(s.detail, '') order by s.created_at desc))[1], 160),
             'at', max(s.created_at),
             'ids', string_agg(s.id::text, ',' order by s.created_at desc)
           ) as data
    from public.ops_stalls s
    where s.created_at > now() - interval '3 minutes'
      and s.kind in ('dial_idle', 'db_slow', 'pool_fail', 'pool_db', 'line_down')
    group by s.kind
  ),
  items as (
    select key, kind, user_id, data from wv
    union all
    select o.key, o.kind, u.id, o.data
    from ops o
    join public.users u on u.role = 'super_admin' and coalesce(u.is_active, true)
  ),
  fresh as (
    insert into public.push_sent (key)
    select distinct key from items
    on conflict (key) do nothing
    returning key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', i.key,
           'kind', i.kind,
           'data', i.data,
           'tokens', t.tokens
         )), '[]'::jsonb)
    into v_out
  from items i
  join fresh f on f.key = i.key
  join lateral (
    select jsonb_agg(jsonb_build_object('token', p.token, 'platform', p.platform, 'lang', p.lang)) as tokens
    from public.push_tokens p
    where p.user_id = i.user_id
  ) t on t.tokens is not null;

  return v_out;
end;
$$;

revoke all on function public.mb_push_due() from public, anon, authenticated;
grant execute on function public.mb_push_due() to service_role;

do $$
begin
  perform cron.unschedule('mb-push-dispatch');
exception when others then
  null;
end;
$$;

select cron.schedule(
  'mb-push-dispatch',
  '* * * * *',
  $cron$
  select net.http_post(
    url := 'https://gsvvhzyhdhkbozjnlyrn.supabase.co/functions/v1/push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-sync', (select s.token from public.sip_sync_auth s where s.id = 1)
    ),
    body := '{}'::jsonb
  );
  $cron$
);
