-- Güvenli DB fonksiyonları (iş pazarı bakiye/rezerv) sahibi olarak çalışır; tarayıcı yazması current_user ile ayrılır.
-- features / job_permissions / noise_advanced yalnız süper yöneticinin.
create or replace function mb_private.firms_guard()
 returns trigger
 language plpgsql
 security invoker
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_client boolean := current_user in ('anon', 'authenticated');
  v_super boolean;
  v_admin boolean;
  v_path text[];
  v_new text;
  v_old text;
  v_key text;
  v_ob jsonb;
  v_od jsonb;
begin
  v_super := not v_client or mb_private.actor_is_super();

  if tg_op = 'DELETE' then
    if not v_super then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return old;
  end if;

  if jsonb_typeof(new.settings) is distinct from 'object' then
    new.settings := '{}'::jsonb;
  end if;

  if tg_op = 'INSERT' then
    if not v_super then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    foreach v_path slice 1 in array mb_private.firm_secret_paths() loop
      if new.settings #>> v_path = '__mb_saved__' then
        new.settings := new.settings #- v_path;
      end if;
    end loop;
    return new;
  end if;

  if v_client and mb_private.actor_id() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_admin := v_super or mb_private.actor_is_firm_admin(old.id);
  if jsonb_typeof(old.settings) is distinct from 'object' then
    old.settings := '{}'::jsonb;
  end if;

  -- Gizli alanlar: boş / işaret gelirse eskisi kalır; yeni değeri yalnız yönetici yazar.
  foreach v_path slice 1 in array mb_private.firm_secret_paths() loop
    v_new := coalesce(new.settings #>> v_path, '');
    v_old := coalesce(old.settings #>> v_path, '');
    if v_new in ('', '__mb_saved__') or not v_admin then
      if v_old <> '' then
        if jsonb_typeof(new.settings -> v_path[1]) is distinct from 'object' then
          new.settings := jsonb_set(new.settings, array[v_path[1]], '{}'::jsonb);
        end if;
        new.settings := jsonb_set(new.settings, v_path, to_jsonb(v_old));
      elsif new.settings #> v_path is not null then
        new.settings := new.settings #- v_path;
      end if;
    end if;
  end loop;

  if v_super then
    return new;
  end if;

  if (new.id, new.slug, new.plan, new.is_active, new.created_at, new.reserved_balance)
    is distinct from (old.id, old.slug, old.plan, old.is_active, old.created_at, old.reserved_balance)
    or coalesce(new.balance, 0) > coalesce(old.balance, 0) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not v_admin and (new.name, new.currency) is distinct from (old.name, old.currency) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- Tarifeler ve bakiye geçmişi süper yöneticinin; firma yöneticisi yalnız ilk kurulumu ve aylık ücret işaretini yazar.
  v_ob := coalesce(old.settings -> 'billing', '{}'::jsonb);
  if v_admin and coalesce(v_ob ->> 'rates_set', '') <> 'true'
    and coalesce(jsonb_array_length(case when jsonb_typeof(v_ob -> 'rates') = 'array' then v_ob -> 'rates' end), 0) = 0 then
    null;
  elsif v_admin and jsonb_typeof(new.settings -> 'billing') = 'object' and new.settings -> 'billing' ? 'fee_months' then
    new.settings := jsonb_set(new.settings, '{billing}',
      v_ob || jsonb_build_object('fee_months', new.settings #> '{billing,fee_months}'));
  else
    new.settings := mb_private.firm_keep_key(new.settings, old.settings, 'billing');
  end if;
  foreach v_key in array array['balance_log', 'features', 'job_permissions', 'noise_advanced'] loop
    new.settings := mb_private.firm_keep_key(new.settings, old.settings, v_key);
  end loop;

  -- Gelen arama kilidini yalnız süper yönetici açar.
  v_od := coalesce(old.settings -> 'dialer', '{}'::jsonb);
  if jsonb_typeof(new.settings -> 'dialer') = 'object' then
    new.settings := jsonb_set(new.settings, '{dialer}',
      mb_private.firm_keep_key(new.settings -> 'dialer', v_od, 'incoming_super_enabled'));
  end if;

  if not v_admin then
    foreach v_key in array array[
      'integrations', 'sms_reminder', 'payroll', 'dialer', 'role_permissions', 'role_permissions_rev',
      'custom_roles', 'admin_can_edit_mesai', 'ai', 'ai_staff', 'line_default', 'line_local', 'line_numbers',
      'recording_source', 'currency', 'mesai_plan', 'work_directive', 'call_hours', 'job_market_enabled'
    ] loop
      new.settings := mb_private.firm_keep_key(new.settings, old.settings, v_key);
    end loop;
  end if;
  return new;
end;
$function$;
