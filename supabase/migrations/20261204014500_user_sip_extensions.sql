-- One Asterisk extension per dialer user. The customer trunk stays shared.
-- Secrets stay out of the client session; whoami returns the caller's own row only.

create table if not exists public.user_sip (
  user_id uuid primary key references public.users(id) on delete cascade,
  firm_id uuid not null,
  extension text not null unique,
  secret text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sip_sync_auth (
  id integer primary key,
  token text not null,
  constraint sip_sync_auth_one check (id = 1)
);

alter table public.user_sip enable row level security;
alter table public.sip_sync_auth enable row level security;

drop policy if exists user_sip_select on public.user_sip;
create policy user_sip_select on public.user_sip
for select
using (
  user_id = mb_private.actor_id()
  or coalesce(mb_private.actor_is_super(), false)
  or coalesce(mb_private.actor_is_firm_admin(firm_id), false)
);

revoke all on public.sip_sync_auth from anon, authenticated;
revoke insert, update, delete, truncate on public.user_sip from anon, authenticated;
grant select on public.user_sip to anon, authenticated, service_role;

create or replace function public.mb_assign_user_sip()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ext int;
  v_secret text;
begin
  if new.firm_id is null then
    return new;
  end if;
  if new.role not in ('agent', 'qc', 'firm_admin', 'admin', 'super_admin') then
    return new;
  end if;
  if coalesce(new.is_active, true) = false then
    return new;
  end if;
  if exists (select 1 from public.user_sip where user_id = new.id) then
    return new;
  end if;
  perform pg_advisory_xact_lock(714201);
  select coalesce(max(extension::int), 1000) + 1 into v_ext
  from public.user_sip
  where extension ~ '^[0-9]+$';
  v_secret := encode(extensions.gen_random_bytes(18), 'hex');
  insert into public.user_sip (user_id, firm_id, extension, secret)
  values (new.id, new.firm_id, v_ext::text, v_secret);
  return new;
end;
$$;

drop trigger if exists mb_users_assign_sip on public.users;
create trigger mb_users_assign_sip
after insert or update of role, is_active, firm_id on public.users
for each row execute function public.mb_assign_user_sip();

revoke all on function public.mb_assign_user_sip() from public, anon;
grant execute on function public.mb_assign_user_sip() to authenticated, service_role;

create or replace function public.mb_whoami()
returns table (
  user_id uuid,
  firm_id uuid,
  name text,
  role text,
  email text,
  firm_name text,
  sip_extension text,
  sip_secret text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id, u.firm_id, u.name, u.role, u.email, f.name, s.extension, s.secret
  from public.users u
  left join public.firms f on f.id = u.firm_id
  left join public.user_sip s on s.user_id = u.id
  where u.id = mb_private.actor_id()
$$;

revoke all on function public.mb_whoami() from public;
grant execute on function public.mb_whoami() to anon, authenticated, service_role;

insert into public.sip_sync_auth (id, token)
select 1, encode(extensions.gen_random_bytes(24), 'hex')
where not exists (select 1 from public.sip_sync_auth where id = 1);

update public.users u
set role = u.role
where u.firm_id is not null
  and coalesce(u.is_active, true)
  and u.role in ('agent', 'qc', 'firm_admin', 'admin', 'super_admin')
  and not exists (select 1 from public.user_sip s where s.user_id = u.id);
