-- RLS her satırda mb_same_firm → actor_id zincirini çalıştırıyordu (satır başına ~10 sorgu).
-- actor_id sonucu aynı işlem içinde, aynı istek başlıkları ve JWT için hatırlanır.
-- Başlık değişirse (ör. set_config('request.headers')) yeniden hesaplanır; davranış aynıdır.

create or replace function mb_private.actor_id_uncached()
returns uuid
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_session uuid;
  v_raw text;
  v_requested uuid;
begin
  begin
    v_session := auth.uid();
  exception when others then
    v_session := null;
  end;

  if v_session is null then
    v_session := mb_private.session_user_id();
  end if;

  if v_session is null then
    return null;
  end if;

  if not exists (
    select 1 from public.users u
    where u.id = v_session and coalesce(u.is_active, true)
  ) then
    return null;
  end if;

  v_raw := nullif(public.mb_req_header('x-mb-user-id'), '');
  if v_raw is null then
    return v_session;
  end if;

  begin
    v_requested := v_raw::uuid;
  exception when others then
    return v_session;
  end;

  if v_requested = v_session then
    return v_session;
  end if;

  if exists (
    select 1 from public.users u
    where u.id = v_session
      and u.role = 'super_admin'
      and coalesce(u.is_active, true)
  ) and exists (
    select 1 from public.users t
    where t.id = v_requested
      and coalesce(t.is_active, true)
  ) then
    return v_requested;
  end if;

  return v_session;
end;
$function$;

create or replace function mb_private.actor_id()
returns uuid
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_key text := coalesce(current_setting('request.headers', true), '') || '#' || coalesce(current_setting('request.jwt.claims', true), '');
  v_id uuid;
begin
  if current_setting('mb.actor_key', true) is not distinct from v_key then
    return nullif(current_setting('mb.actor_val', true), '')::uuid;
  end if;
  v_id := mb_private.actor_id_uncached();
  perform set_config('mb.actor_key', v_key, true);
  perform set_config('mb.actor_val', coalesce(v_id::text, ''), true);
  return v_id;
end;
$function$;

revoke all on function mb_private.actor_id_uncached() from public, anon, authenticated;
