-- Arama ücreti tarayıcıda hesaplanıp düşülüyordu; personel atlayabilir ya da süreyi küçük yazabilirdi.
-- Artık Asterisk CDR kaydı (gerçek billsec) sunucudan gelir ve bakiye burada düşülür.
create table if not exists public.call_charges (
  uniqueid text primary key,
  firm_id uuid not null references public.firms(id) on delete cascade,
  leg_token text,
  agent_id uuid,
  campaign_id uuid,
  dest text not null,
  billsec integer not null,
  amount numeric(14, 6) not null,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists call_charges_firm_created on public.call_charges (firm_id, created_at desc);
alter table public.call_charges enable row level security;
revoke all on public.call_charges from anon, authenticated;
grant select on public.call_charges to anon, authenticated;
drop policy if exists call_charges_read on public.call_charges;
create policy call_charges_read on public.call_charges for select
  using (mb_private.actor_is_super() or mb_private.actor_same_firm(firm_id));

-- Bakiye kuruş hassasiyetinde; kuruş altı artık burada birikir.
create table if not exists mb_private.firm_bill_carry (
  firm_id uuid primary key references public.firms(id) on delete cascade,
  carry numeric not null default 0
);

create or replace function mb_private.bill_rate(p_settings jsonb, p_dest text)
 returns jsonb
 language plpgsql
 immutable
as $function$
declare
  v_rates jsonb := p_settings #> '{billing,rates}';
  v_digits text := regexp_replace(coalesce(p_dest, ''), '\D', '', 'g');
  v_best jsonb;
  v_best_len int := 0;
  v_r jsonb;
  v_p text;
begin
  if jsonb_typeof(v_rates) is distinct from 'array'
    or not exists (select 1 from jsonb_array_elements(v_rates) e where regexp_replace(coalesce(e ->> 'prefix', ''), '\D', '', 'g') <> '') then
    if coalesce(p_settings #>> '{billing,rates_set}', '') = 'true' then
      return null;
    end if;
    v_rates := '[{"prefix":"49","price":0.025},{"prefix":"491","price":0.055}]'::jsonb;
  end if;
  for v_r in select e from jsonb_array_elements(v_rates) e loop
    v_p := regexp_replace(coalesce(v_r ->> 'prefix', ''), '\D', '', 'g');
    if v_p <> '' and left(v_digits, length(v_p)) = v_p and length(v_p) > v_best_len then
      v_best := v_r;
      v_best_len := length(v_p);
    end if;
  end loop;
  return v_best;
end;
$function$;

create or replace function mb_private.bill_int(p_value text)
 returns integer
 language sql
 immutable
as $function$
  select greatest(1, coalesce(nullif(substring(coalesce(p_value, '') from '^\s*(\d+)'), '')::int, 1))
$function$;

create or replace function mb_private.bill_amount(p_rate jsonb, p_sec integer)
 returns numeric
 language plpgsql
 immutable
as $function$
declare
  v_init int := mb_private.bill_int(p_rate ->> 'initblock');
  v_block int := mb_private.bill_int(p_rate ->> 'billingblock');
  v_price numeric := coalesce(nullif(substring(coalesce(p_rate ->> 'price', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  v_billed int;
begin
  if p_rate is null or coalesce(p_sec, 0) <= 0 then
    return 0;
  end if;
  v_billed := case when p_sec <= v_init then v_init else v_init + ceil((p_sec - v_init)::numeric / v_block)::int * v_block end;
  return round(v_billed / 60.0 * v_price, 6);
end;
$function$;

create or replace function mb_private.bill_debit(p_firm uuid, p_amount numeric)
 returns numeric
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_carry numeric;
  v_take numeric;
begin
  if coalesce(p_amount, 0) <= 0 then
    return 0;
  end if;
  insert into mb_private.firm_bill_carry as c (firm_id, carry) values (p_firm, p_amount)
  on conflict (firm_id) do update set carry = c.carry + excluded.carry
  returning carry into v_carry;
  v_take := floor(v_carry * 100) / 100;
  if v_take > 0 then
    update public.firms set balance = coalesce(balance, 0) - v_take where id = p_firm;
    update mb_private.firm_bill_carry set carry = carry - v_take where firm_id = p_firm;
  end if;
  return v_take;
end;
$function$;

-- p_rows: [{uniqueid, dest, billsec, started, token, ext}] — yalnız hat (trunk) bacakları.
create or replace function public.mb_charge_cdr(p_rows jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_row jsonb;
  v_firm uuid;
  v_agent uuid;
  v_camp uuid;
  v_token text;
  v_ext text;
  v_sec int;
  v_settings jsonb;
  v_amount numeric;
  v_done int := 0;
  v_skip int := 0;
  v_dup int := 0;
  v_ins text;
begin
  for v_row in select e from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) e loop
    v_firm := null; v_agent := null; v_camp := null;
    v_sec := coalesce(nullif(regexp_replace(coalesce(v_row ->> 'billsec', ''), '\D', '', 'g'), '')::int, 0);
    v_token := nullif(substring(coalesce(v_row ->> 'token', '') from '^[a-f0-9]{24,64}$'), '');
    v_ext := nullif(substring(coalesce(v_row ->> 'ext', '') from '^[A-Za-z0-9_.-]{1,40}$'), '');
    if v_sec <= 0 or coalesce(v_row ->> 'uniqueid', '') = '' then
      v_skip := v_skip + 1;
      continue;
    end if;
    if v_token is not null then
      select l.firm_id, l.agent_id, l.campaign_id into v_firm, v_agent, v_camp from public.amd_legs l where l.token = v_token;
    end if;
    if v_firm is null and v_ext is not null then
      select u.firm_id, u.id into v_firm, v_agent from public.user_sip s join public.users u on u.id = s.user_id where s.extension = v_ext limit 1;
    end if;
    if v_firm is null then
      v_skip := v_skip + 1;
      continue;
    end if;
    select f.settings into v_settings from public.firms f where f.id = v_firm;
    v_amount := mb_private.bill_amount(mb_private.bill_rate(v_settings, v_row ->> 'dest'), v_sec);
    insert into public.call_charges (uniqueid, firm_id, leg_token, agent_id, campaign_id, dest, billsec, amount, started_at)
    values (
      left(v_row ->> 'uniqueid', 80), v_firm, v_token, v_agent, v_camp,
      left(regexp_replace(coalesce(v_row ->> 'dest', ''), '\D', '', 'g'), 20), v_sec, v_amount,
      case when coalesce(v_row ->> 'started', '') ~ '^\d{4}-\d{2}-\d{2}' then (v_row ->> 'started')::timestamptz end
    )
    on conflict (uniqueid) do nothing
    returning uniqueid into v_ins;
    if v_ins is null then
      v_dup := v_dup + 1;
      continue;
    end if;
    v_ins := null;
    perform mb_private.bill_debit(v_firm, v_amount);
    v_done := v_done + 1;
  end loop;
  return jsonb_build_object('charged', v_done, 'skipped', v_skip, 'dup', v_dup);
end;
$function$;

revoke all on function public.mb_charge_cdr(jsonb) from public, anon, authenticated;
grant execute on function public.mb_charge_cdr(jsonb) to service_role;
revoke all on function mb_private.bill_debit(uuid, numeric) from public, anon, authenticated;

-- Aylık ücret: fatura günü (İstanbul) gelince bir kez. Tarifesi kurulmamış firmadan alınmaz.
create or replace function public.mb_bill_monthly()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_key text := to_char((now() at time zone 'Europe/Istanbul'), 'YYYY-MM');
  v_f record;
  v_billing jsonb;
  v_day int;
  v_fee numeric;
  v_n int := 0;
begin
  for v_f in select id, settings from public.firms where coalesce(is_active, true) for update loop
    v_billing := coalesce(v_f.settings -> 'billing', '{}'::jsonb);
    if coalesce(v_billing ->> 'rates_set', '') <> 'true' then
      continue;
    end if;
    v_day := least(28, greatest(1, mb_private.bill_int(v_billing ->> 'bill_day')));
    if extract(day from v_today)::int <> v_day then
      continue;
    end if;
    if jsonb_typeof(v_billing -> 'fee_months') = 'array' and v_billing -> 'fee_months' ? v_key then
      continue;
    end if;
    if coalesce(v_billing #>> array['month_fees', v_key], '') <> '' then
      v_fee := greatest(0, coalesce(nullif(substring(v_billing #>> array['month_fees', v_key] from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0));
    elsif coalesce(v_billing ->> 'monthly_fee', '') = '' then
      v_fee := 100;
    else
      v_fee := greatest(0, coalesce(nullif(substring(v_billing ->> 'monthly_fee' from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0));
    end if;
    update public.firms
    set settings = jsonb_set(settings, '{billing,fee_months}',
      (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select x from jsonb_array_elements(case when jsonb_typeof(v_billing -> 'fee_months') = 'array' then v_billing -> 'fee_months' else '[]'::jsonb end || to_jsonb(v_key)) x
        offset greatest(0, jsonb_array_length(case when jsonb_typeof(v_billing -> 'fee_months') = 'array' then v_billing -> 'fee_months' else '[]'::jsonb end) + 1 - 24)
      ) t)),
      balance = coalesce(balance, 0) - round(v_fee, 2)
    where id = v_f.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

revoke all on function public.mb_bill_monthly() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'mb-bill-monthly';
select cron.schedule('mb-bill-monthly', '15 * * * *', 'select public.mb_bill_monthly()');
