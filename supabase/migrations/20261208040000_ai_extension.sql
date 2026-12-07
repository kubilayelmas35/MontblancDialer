-- YZ personeli 8000'li bir dahili alır. Tarayıcı hattı değildir; santral çağrıyı ElevenLabs'e uzatır.

create or replace function public.mb_ai_extension(p_user uuid, p_firm uuid)
returns text
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $fn$
declare
  v_ext text;
  v_n int;
begin
  if p_user is null or p_firm is null then
    return null;
  end if;
  select extension into v_ext from public.user_sip where user_id = p_user;
  if v_ext ~ '^8[0-9]{3}$' then
    return v_ext;
  end if;
  perform pg_advisory_xact_lock(714204);
  select coalesce(max(extension::int), 8000) + 1 into v_n
  from public.user_sip
  where extension ~ '^8[0-9]{3}$';
  if v_n < 8001 then
    v_n := 8001;
  end if;
  if v_n > 8999 then
    return null;
  end if;
  if v_ext is not null then
    update public.user_sip set extension = v_n::text, firm_id = p_firm where user_id = p_user;
  else
    insert into public.user_sip (user_id, firm_id, extension, secret)
    values (p_user, p_firm, v_n::text, encode(extensions.gen_random_bytes(18), 'hex'));
  end if;
  return v_n::text;
end;
$fn$;

revoke all on function public.mb_ai_extension(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mb_ai_extension(uuid, uuid) to service_role;

-- İnsan dahilisi 8xxx bandına kaymasın. O bant yalnız YZ koltuğu.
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
  where extension ~ '^[0-9]+$' and extension !~ '^8';
  if v_ext >= 8000 then
    v_ext := 1001;
  end if;
  v_secret := encode(extensions.gen_random_bytes(18), 'hex');
  insert into public.user_sip (user_id, firm_id, extension, secret)
  values (new.id, new.firm_id, v_ext::text, v_secret);
  return new;
end;
$$;
