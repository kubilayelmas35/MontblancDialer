-- Tarayıcı firma ayarlarını bu sütundan okur; gizli değerler "kayıtlı" işaretiyle gelir.
-- Kenar fonksiyonlar servis rolüyle gerçek settings sütununu okumaya devam eder.
create or replace function mb_private.firm_secret_paths()
 returns text[]
 language sql
 immutable
as $function$
  select array[
    array['integrations', 'telnyx_api_key'],
    array['integrations', 'elevenlabs_api_key'],
    array['integrations', 'sip_ai_pass'],
    array['integrations', 'sip_password'],
    array['integrations', 'sip_ext_pass'],
    array['sms_reminder', 'telnyx_api_key']
  ]
$function$;

create or replace function mb_private.firm_settings_public(p_settings jsonb)
 returns jsonb
 language plpgsql
 immutable
as $function$
declare
  v_out jsonb := coalesce(p_settings, '{}'::jsonb);
  v_path text[];
begin
  if jsonb_typeof(v_out) <> 'object' then
    return '{}'::jsonb;
  end if;
  foreach v_path slice 1 in array mb_private.firm_secret_paths() loop
    if coalesce(v_out #>> v_path, '') <> '' then
      v_out := jsonb_set(v_out, v_path, '"__mb_saved__"'::jsonb);
    end if;
  end loop;
  return v_out;
end;
$function$;

alter table public.firms
  add column if not exists settings_public jsonb generated always as (mb_private.firm_settings_public(settings)) stored;

grant select (settings_public) on public.firms to anon, authenticated;
