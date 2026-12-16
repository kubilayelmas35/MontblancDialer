-- Callin Uzak. Masa numarası ve şifre yalnız yetkili RPC ile okunur.

create table if not exists public.uzak_config (
  id integer primary key default 1 check (id = 1),
  host text not null default '2.31.196.149',
  public_key text not null default ''
);

insert into public.uzak_config (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.uzak_machines (
  user_id uuid primary key references public.users(id) on delete cascade,
  firm_id uuid,
  desk_id text not null default '',
  secret text not null default '',
  hostname text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.uzak_tokens (
  token_hash text primary key,
  user_id uuid not null,
  firm_id uuid,
  secret text not null,
  expires_at timestamptz not null
);

alter table public.uzak_config enable row level security;
alter table public.uzak_machines enable row level security;
alter table public.uzak_tokens enable row level security;

revoke all on table public.uzak_config from public, anon, authenticated;
revoke all on table public.uzak_machines from public, anon, authenticated;
revoke all on table public.uzak_tokens from public, anon, authenticated;

create or replace function public.mb_uzak_begin()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_firm uuid;
  v_host text;
  v_key text;
  v_token text;
  v_secret text;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.firm_id into v_firm from public.users u where u.id = v_user;
  select c.host, c.public_key into v_host, v_key from public.uzak_config c where c.id = 1;
  v_host := coalesce(nullif(v_host, ''), '2.31.196.149');
  v_key := coalesce(v_key, '');
  if length(v_key) < 20 then
    return jsonb_build_object('error', 'key', 'host', v_host);
  end if;
  v_token := md5(random()::text || clock_timestamp()::text) || md5(random()::text || v_user::text);
  v_secret := substr(md5(random()::text || clock_timestamp()::text), 1, 16);
  delete from public.uzak_tokens t where t.user_id = v_user or t.expires_at < now();
  insert into public.uzak_tokens (token_hash, user_id, firm_id, secret, expires_at)
  values (md5(v_token), v_user, v_firm, v_secret, now() + interval '30 minutes');
  return jsonb_build_object('host', v_host, 'key', v_key, 'token', v_token, 'secret', v_secret);
end;
$function$;

create or replace function public.mb_uzak_pair(p_token text, p_desk_id text, p_hostname text)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_hash text := md5(coalesce(p_token, ''));
  v_row public.uzak_tokens%rowtype;
  v_id text := left(regexp_replace(coalesce(p_desk_id, ''), '[^0-9A-Za-z_]', '', 'g'), 32);
  v_host text := left(regexp_replace(coalesce(p_hostname, ''), '[[:cntrl:]]', '', 'g'), 80);
begin
  if v_id !~ '^[0-9A-Za-z_]{6,32}$' then
    return jsonb_build_object('error', 'id');
  end if;
  select * into v_row from public.uzak_tokens t where t.token_hash = v_hash and t.expires_at > now();
  if v_row.user_id is null then
    return jsonb_build_object('error', 'token');
  end if;
  insert into public.uzak_machines (user_id, firm_id, desk_id, secret, hostname, updated_at)
  values (v_row.user_id, v_row.firm_id, v_id, v_row.secret, v_host, now())
  on conflict (user_id) do update
    set firm_id = excluded.firm_id,
        desk_id = excluded.desk_id,
        secret = excluded.secret,
        hostname = excluded.hostname,
        updated_at = now();
  delete from public.uzak_tokens t where t.token_hash = v_hash;
  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.mb_uzak_list()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_user uuid := mb_private.actor_id();
  v_role text;
  v_firm uuid;
  v_rows jsonb;
  v_host text;
  v_ready boolean;
begin
  if v_user is null then
    return jsonb_build_object('error', 'auth');
  end if;
  select u.role, u.firm_id into v_role, v_firm from public.users u where u.id = v_user;
  select c.host, length(coalesce(c.public_key, '')) >= 20
    into v_host, v_ready
  from public.uzak_config c where c.id = 1;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', m.user_id,
    'name', coalesce(u.name, ''),
    'firm', coalesce(f.name, ''),
    'firm_id', m.firm_id,
    'desk_id', m.desk_id,
    'hostname', m.hostname,
    'secret', case
      when v_role = 'super_admin' or (v_role in ('admin', 'firm_admin') and m.firm_id = v_firm) then m.secret
      else ''
    end,
    'updated_at', m.updated_at
  ) order by m.updated_at desc), '[]'::jsonb)
  into v_rows
  from public.uzak_machines m
  join public.users u on u.id = m.user_id
  left join public.firms f on f.id = m.firm_id
  where v_role = 'super_admin'
     or (v_role in ('admin', 'firm_admin') and m.firm_id = v_firm)
     or m.user_id = v_user;
  return jsonb_build_object(
    'rows', v_rows,
    'ready', coalesce(v_ready, false),
    'host', coalesce(v_host, ''),
    'super', v_role = 'super_admin'
  );
end;
$function$;

create or replace function public.mb_uzak_save_key(p_host text, p_key text)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_host text := left(btrim(coalesce(p_host, '')), 120);
  v_key text := btrim(coalesce(p_key, ''));
begin
  if coalesce(mb_private.actor_is_super(), false) is not true then
    return jsonb_build_object('error', 'auth');
  end if;
  if v_host !~ '^[A-Za-z0-9.-]{3,120}$' or v_key !~ '^[A-Za-z0-9+/=]{20,200}$' then
    return jsonb_build_object('error', 'bad');
  end if;
  update public.uzak_config set host = v_host, public_key = v_key where id = 1;
  return jsonb_build_object('ok', true, 'host', v_host);
end;
$function$;

revoke all on function public.mb_uzak_begin() from public;
revoke all on function public.mb_uzak_pair(text, text, text) from public;
revoke all on function public.mb_uzak_list() from public;
revoke all on function public.mb_uzak_save_key(text, text) from public;
grant execute on function public.mb_uzak_begin() to anon, authenticated;
grant execute on function public.mb_uzak_pair(text, text, text) to anon, authenticated;
grant execute on function public.mb_uzak_list() to anon, authenticated;
grant execute on function public.mb_uzak_save_key(text, text) to anon, authenticated;
