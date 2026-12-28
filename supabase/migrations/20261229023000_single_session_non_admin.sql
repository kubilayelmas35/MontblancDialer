-- Temsilci, kalite ve saha hesabı tek oturumda kalır.
-- Yeni giriş eski anahtarı düşürür. Admin, firma admini ve süper admin birden fazla oturum açabilir.

create table if not exists public.app_session_replaced (
  token text primary key,
  replaced_at timestamptz not null default now()
);

alter table public.app_session_replaced enable row level security;
revoke all on table public.app_session_replaced from public, anon, authenticated;

create or replace function public.verify_password(p_email text, p_password text)
returns table (
  user_id uuid,
  firm_id uuid,
  name text,
  role text,
  firm_name text,
  session_token text
)
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_firm text;
  v_token text;
begin
  select u.* into v_user
  from public.users u
  where lower(u.email) = lower(trim(p_email))
    and coalesce(u.is_active, true)
    and extensions.crypt(p_password::text, u.password_hash::text) = u.password_hash::text
  limit 1;

  if v_user.id is null then
    return;
  end if;

  delete from public.app_sessions where expires_at <= now();
  delete from public.app_session_replaced where replaced_at < now() - interval '2 days';

  if coalesce(v_user.role, '') not in ('admin', 'firm_admin', 'super_admin') then
    insert into public.app_session_replaced (token, replaced_at)
    select s.token, now()
    from public.app_sessions s
    where s.user_id = v_user.id
    on conflict (token) do update set replaced_at = excluded.replaced_at;

    delete from public.app_sessions where user_id = v_user.id;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.app_sessions (token, user_id, expires_at)
  values (v_token, v_user.id, now() + interval '20 hours');

  select f.name into v_firm from public.firms f where f.id = v_user.firm_id;

  user_id := v_user.id;
  firm_id := v_user.firm_id;
  name := v_user.name;
  role := v_user.role;
  firm_name := v_firm;
  session_token := v_token;
  return next;
end;
$$;

create or replace function public.mb_session_replaced()
returns boolean
language plpgsql
stable
security definer
set search_path to public, pg_temp
as $$
declare
  v_token text;
begin
  v_token := nullif(public.mb_req_header('x-mb-session'), '');
  if v_token is null then
    return false;
  end if;
  return exists (
    select 1
    from public.app_session_replaced r
    where r.token = v_token
      and r.replaced_at > now() - interval '2 days'
  );
end;
$$;

revoke all on function public.verify_password(text, text) from public;
grant execute on function public.verify_password(text, text) to anon, authenticated, service_role;

revoke all on function public.mb_session_replaced() from public;
grant execute on function public.mb_session_replaced() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
