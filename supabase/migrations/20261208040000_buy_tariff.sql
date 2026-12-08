-- Alış fiyatı firmadan okunmaz. Süper admin tek listede tutar.
-- AI alış boşsa oran 1: ElevenLabs'in yazdığı tutar aynen düşülür.

create table if not exists public.buy_tariff (
  id integer primary key,
  rates jsonb not null default '[]'::jsonb,
  ai_per_min numeric,
  updated_at timestamptz not null default now(),
  constraint buy_tariff_singleton check (id = 1)
);

insert into public.buy_tariff (id, rates)
values (
  1,
  '[
    {"prefix":"491371","name":"Almanya özel","price":5},
    {"prefix":"491372","name":"Almanya özel","price":5},
    {"prefix":"491373","name":"Almanya özel","price":5},
    {"prefix":"491374","name":"Almanya özel","price":5},
    {"prefix":"491375","name":"Almanya özel","price":5},
    {"prefix":"491376","name":"Almanya özel","price":5},
    {"prefix":"491377","name":"Almanya özel","price":5},
    {"prefix":"491378","name":"Almanya özel","price":5},
    {"prefix":"491379","name":"Almanya özel","price":5},
    {"prefix":"491802","name":"Almanya özel","price":5},
    {"prefix":"491804","name":"Almanya özel","price":5},
    {"prefix":"491806","name":"Almanya özel","price":5},
    {"prefix":"49160","name":"Almanya mobil","price":0.055},
    {"prefix":"49170","name":"Almanya mobil","price":0.055},
    {"prefix":"4915","name":"Almanya mobil","price":0.055},
    {"prefix":"4916","name":"Almanya mobil","price":0.055},
    {"prefix":"4917","name":"Almanya mobil","price":0.055},
    {"prefix":"491","name":"Almanya mobil","price":0.055},
    {"prefix":"492","name":"Almanya sabit","price":0.025},
    {"prefix":"493","name":"Almanya sabit","price":0.025},
    {"prefix":"494","name":"Almanya sabit","price":0.025},
    {"prefix":"495","name":"Almanya sabit","price":0.025},
    {"prefix":"496","name":"Almanya sabit","price":0.025},
    {"prefix":"497","name":"Almanya sabit","price":0.025},
    {"prefix":"498","name":"Almanya sabit","price":0.025},
    {"prefix":"499","name":"Almanya sabit","price":0.025},
    {"prefix":"49","name":"Almanya sabit","price":0.025}
  ]'::jsonb
)
on conflict (id) do nothing;

alter table public.buy_tariff enable row level security;
grant select, update on public.buy_tariff to anon, authenticated;
drop policy if exists buy_tariff_super_read on public.buy_tariff;
create policy buy_tariff_super_read on public.buy_tariff
  for select using (mb_private.actor_is_super());
drop policy if exists buy_tariff_super_write on public.buy_tariff;
create policy buy_tariff_super_write on public.buy_tariff
  for update using (mb_private.actor_is_super())
  with check (mb_private.actor_is_super());

create or replace function mb_private.bill_scale(p_settings jsonb, p_dest text, p_bill numeric)
returns numeric
language plpgsql
stable
as $function$
declare
  v_sell_rate jsonb := mb_private.bill_rate(p_settings, p_dest);
  v_sell numeric := coalesce(nullif(substring(coalesce(v_sell_rate ->> 'price', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  v_buy_rates jsonb;
  v_buy_rate jsonb;
  v_buy numeric := 0;
begin
  if coalesce(p_bill, 0) = 0 then
    return 0;
  end if;
  select rates into v_buy_rates from public.buy_tariff where id = 1;
  v_buy_rate := mb_private.bill_rate(jsonb_build_object('billing', jsonb_build_object('rates', coalesce(v_buy_rates, '[]'::jsonb), 'rates_set', true)), p_dest);
  v_buy := coalesce(nullif(substring(coalesce(v_buy_rate ->> 'price', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  if v_sell <= 0 or v_buy <= 0 then
    return round(p_bill, 6);
  end if;
  return round(p_bill * v_sell / v_buy, 6);
end;
$function$;

create or replace function public.mb_ai_charge(p_log uuid, p_raw numeric)
returns numeric
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_firm uuid;
  v_settled boolean;
  v_settings jsonb;
  v_sell numeric;
  v_buy numeric;
  v_amount numeric;
  v_id uuid;
begin
  if p_log is null or coalesce(p_raw, 0) <= 0 then
    return 0;
  end if;
  select firm_id, ai_cost_settled into v_firm, v_settled
  from public.call_logs where id = p_log for update;
  if v_firm is null then
    return 0;
  end if;
  if v_settled then
    return coalesce((select ai_cost from public.call_logs where id = p_log), 0);
  end if;
  select settings into v_settings from public.firms where id = v_firm;
  select ai_per_min into v_buy from public.buy_tariff where id = 1;
  v_sell := coalesce(nullif(substring(coalesce(v_settings #>> '{ai,rate}', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  v_buy := coalesce(v_buy, 0);
  if v_sell <= 0 or v_buy <= 0 then
    v_amount := round(p_raw, 6);
  else
    v_amount := round(p_raw * v_sell / v_buy, 6);
  end if;
  update public.call_logs
  set ai_cost_raw = round(p_raw, 6), ai_cost = v_amount, ai_cost_settled = true
  where id = p_log and ai_cost_settled is not true
  returning id into v_id;
  if v_id is null then
    return coalesce((select ai_cost from public.call_logs where id = p_log), 0);
  end if;
  perform mb_private.bill_debit(v_firm, v_amount);
  return v_amount;
end;
$function$;

revoke all on function public.mb_ai_charge(uuid, numeric) from public, anon, authenticated;
grant execute on function public.mb_ai_charge(uuid, numeric) to service_role;
