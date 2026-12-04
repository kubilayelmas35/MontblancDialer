-- firms politikası firmadaki herkese tüm sütunları yazdırıyordu: personel bakiyesini artırabilir,
-- planı/aktifliği değiştirebilir, anahtarları ezebilir, firmayı silebilirdi.
-- Tarayıcı settings_public okuduğu için gizli alanlar "__mb_saved__" olarak geri yazılır; burada eskisi korunur.
create or replace function mb_private.firm_keep_key(p_new jsonb, p_old jsonb, p_key text)
 returns jsonb
 language sql
 immutable
as $function$
  select case when p_old ? p_key then p_new || jsonb_build_object(p_key, p_old -> p_key) else p_new - p_key end
$function$;

create or replace function mb_private.firms_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_client boolean := coalesce(current_setting('role', true), '') in ('anon', 'authenticated');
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
  new.settings := mb_private.firm_keep_key(new.settings, old.settings, 'balance_log');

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

drop trigger if exists mb_firms_guard on public.firms;
create trigger mb_firms_guard
before insert or update or delete on public.firms
for each row execute function mb_private.firms_guard();

-- Tarayıcı telefon girişi için gereken şifreyi yalnız kendi firmasının hattı için alır.
create or replace function public.mb_line_login(p_firm uuid default null)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_firm uuid := mb_private.actor_firm();
  v_i jsonb;
begin
  if p_firm is not null and mb_private.actor_is_super() then
    v_firm := p_firm;
  end if;
  if mb_private.actor_id() is null or v_firm is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(f.settings -> 'integrations', '{}'::jsonb) into v_i from firms f where f.id = v_firm;
  v_i := coalesce(v_i, '{}'::jsonb);
  if coalesce(v_i ->> 'voice_provider', '') = 'sip' then
    return jsonb_build_object('sip_ext_pass', coalesce(v_i ->> 'sip_ext_pass', ''));
  end if;
  return jsonb_build_object('sip_password', coalesce(v_i ->> 'sip_password', ''));
end;
$function$;

revoke all on function public.mb_line_login(uuid) from public;
grant execute on function public.mb_line_login(uuid) to anon, authenticated;
