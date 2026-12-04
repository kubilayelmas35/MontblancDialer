-- Oturumsuz çağrıda yardımcılar NULL dönüyordu; plpgsql içindeki "if not ..." NULL'u reddetmez ve kapı açık kalırdı.
create or replace function mb_private.actor_is_super()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(mb_private.actor_role() = 'super_admin', false)
$function$;

create or replace function mb_private.actor_same_firm(p_firm uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(mb_private.actor_is_super()
    or (p_firm is not null and mb_private.actor_firm() = p_firm), false)
$function$;

create or replace function mb_private.actor_is_firm_admin(p_firm uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(mb_private.actor_is_super()
    or (
      mb_private.actor_role() in ('admin', 'firm_admin')
      and p_firm is not null
      and mb_private.actor_firm() = p_firm
    ), false)
$function$;
