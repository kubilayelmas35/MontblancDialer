-- İşlem → Çıkış: temsilcinin uygulama oturumunu kapatır.
create or replace function public.mb_kick_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := mb_private.actor_id();
  v_firm uuid;
begin
  if v_actor is null or p_user is null or p_user = v_actor then
    raise exception 'forbidden';
  end if;
  select u.firm_id into v_firm from public.users u where u.id = p_user;
  if not coalesce(mb_private.actor_is_firm_admin(v_firm), false) then
    raise exception 'forbidden';
  end if;
  delete from public.app_sessions where user_id = p_user;
  update public.agent_sessions
     set status = 'offline',
         updated_at = now(),
         last_seen = now()
   where agent_id = p_user;
end;
$$;

revoke all on function public.mb_kick_user(uuid) from public;
grant execute on function public.mb_kick_user(uuid) to anon, authenticated, service_role;
