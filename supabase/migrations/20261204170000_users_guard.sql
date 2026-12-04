-- users politikası aynı firmadaki herkese tüm satırları yazdırıyordu: personel kendi rolünü super_admin yapabilir,
-- başkasının şifre özetini okuyup değiştirebilirdi. Tarayıcıdan gelen yazmalar burada rol ile sınırlanır.
create or replace function mb_private.users_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_client boolean := coalesce(current_setting('role', true), '') in ('anon', 'authenticated');
  v_actor uuid;
  v_role text;
begin
  if not v_client or mb_private.actor_is_super() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_actor := mb_private.actor_id();
  v_role := mb_private.actor_role();
  if v_actor is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if not mb_private.actor_is_firm_admin(new.firm_id) or new.role = 'super_admin' or (new.role = 'admin' and v_role <> 'admin') then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.id = v_actor or not mb_private.actor_is_firm_admin(old.firm_id) or old.role = 'super_admin' or (old.role = 'admin' and v_role <> 'admin') then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return old;
  end if;

  if mb_private.actor_is_firm_admin(old.firm_id) and old.role <> 'super_admin' and (old.role <> 'admin' or v_role = 'admin') then
    if new.firm_id is distinct from old.firm_id
      or new.role = 'super_admin'
      or (new.role = 'admin' and new.role is distinct from old.role and v_role <> 'admin')
      or (old.id = v_actor and new.role is distinct from old.role) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Personel yalnız kendi arayüz tercihlerini yazar.
  if old.id = v_actor
    and (new.firm_id, new.email, new.password_hash, new.name, new.role, new.is_active, new.payroll_category_id, new.payroll_category_months)
      is not distinct from (old.firm_id, old.email, old.password_hash, old.name, old.role, old.is_active, old.payroll_category_id, old.payroll_category_months) then
    return new;
  end if;
  raise exception 'not_allowed' using errcode = '42501';
end;
$function$;

drop trigger if exists mb_users_guard on public.users;
create trigger mb_users_guard
before insert or update or delete on public.users
for each row execute function mb_private.users_guard();

-- Giriş verify_password ile sunucuda doğrulanır; tarayıcının şifre özetini okuması gerekmez.
revoke select on public.users from anon, authenticated;
grant select (id, firm_id, email, name, role, is_active, last_login, created_at, updated_at, ui_prefs, payroll_category_id, payroll_category_months)
  on public.users to anon, authenticated;
