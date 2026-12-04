-- Super admins use the dialer too. The pool only dials for a seat that has an extension.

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

revoke all on function public.mb_assign_user_sip() from public, anon;
grant execute on function public.mb_assign_user_sip() to authenticated, service_role;

update public.users u
set role = u.role
where u.role = 'super_admin'
  and u.firm_id is not null
  and coalesce(u.is_active, true)
  and not exists (select 1 from public.user_sip s where s.user_id = u.id);
