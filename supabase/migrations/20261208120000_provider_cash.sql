-- Süper adminin kendi hesapları. Firma cüzdanından ayrıdır.
alter table public.magnus_auth add column if not exists credit numeric;
alter table public.magnus_auth add column if not exists credit_at timestamptz;

create or replace function public.mb_provider_cash()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_credit numeric;
  v_at timestamptz;
begin
  if not coalesce(mb_private.actor_is_super(), false) then
    return null;
  end if;
  select credit, credit_at into v_credit, v_at
  from public.magnus_auth where id = 1;
  return jsonb_build_object('magnus', v_credit, 'magnus_at', v_at);
end;
$function$;

revoke all on function public.mb_provider_cash() from public;
grant execute on function public.mb_provider_cash() to anon, authenticated;
