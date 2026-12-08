-- Sağlayıcının yazdığı tutar tabandır. Firma satış/alış oranıyla çarpılır.
-- Alış boşsa oran 1: Montblanc Magnus ve ElevenLabs tutarını aynen görür.

alter table public.call_logs add column if not exists ai_cost numeric(14, 6);
alter table public.call_logs add column if not exists ai_cost_raw numeric(14, 6);
alter table public.call_logs add column if not exists ai_cost_settled boolean not null default false;

create or replace function mb_private.bill_scale(p_settings jsonb, p_dest text, p_bill numeric)
returns numeric
language plpgsql
immutable
as $function$
declare
  v_rate jsonb := mb_private.bill_rate(p_settings, p_dest);
  v_sell numeric := coalesce(nullif(substring(coalesce(v_rate ->> 'price', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  v_buy numeric := coalesce(nullif(substring(coalesce(v_rate ->> 'buy', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
begin
  if coalesce(p_bill, 0) = 0 then
    return 0;
  end if;
  if v_buy <= 0 then
    v_buy := v_sell;
  end if;
  if v_sell <= 0 or v_buy <= 0 then
    return round(p_bill, 6);
  end if;
  return round(p_bill * v_sell / v_buy, 6);
end;
$function$;

create or replace function public.mb_magnus_sync(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_from timestamptz;
  v_row jsonb;
  v_id bigint;
  v_start timestamptz;
  v_sec int;
  v_dest text;
  v_bill numeric;
  v_c record;
  v_firm uuid;
  v_final numeric;
  v_matched int := 0;
  v_added int := 0;
  v_pre int := 0;
  v_lost int := 0;
  v_dup int := 0;
  v_refund int := 0;
  v_mark timestamptz;
  v_end timestamptz;
begin
  select bill_from into v_from from public.magnus_auth where id = 1;
  v_from := coalesce(v_from, now());
  for v_row in
    select e from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) e
    order by e ->> 'starttime'
  loop
    v_id := nullif(regexp_replace(coalesce(v_row ->> 'id', ''), '\D', '', 'g'), '')::bigint;
    if v_id is null or coalesce(v_row ->> 'starttime', '') !~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$' then
      continue;
    end if;
    v_start := ((v_row ->> 'starttime') || '+00')::timestamptz;
    v_sec := greatest(0, coalesce(nullif(regexp_replace(coalesce(v_row ->> 'sessiontime', ''), '\D', '', 'g'), '')::int, 0));
    v_dest := left(regexp_replace(coalesce(v_row ->> 'calledstation', ''), '\D', '', 'g'), 20);
    v_bill := coalesce(nullif(substring(coalesce(v_row ->> 'sessionbill', '') from '^\s*(-?\d+(\.\d+)?)'), '')::numeric, 0);
    v_end := v_start + make_interval(secs => v_sec);
    insert into public.magnus_cdr (id, started_at, dest, sec, bill, magnus_uniqueid, state)
    values (v_id, v_start, v_dest, v_sec, v_bill, left(v_row ->> 'uniqueid', 80), 'new')
    on conflict (id) do nothing;
    if not found then
      v_dup := v_dup + 1;
      continue;
    end if;
    if v_end < v_from then
      update public.magnus_cdr set state = 'pre' where id = v_id;
      v_pre := v_pre + 1;
      continue;
    end if;
    select c.uniqueid, c.firm_id, c.amount into v_c
    from public.call_charges c
    where c.magnus_id is null and c.settled_at is null and c.dest = v_dest
      and c.started_at between v_start - interval '20 seconds' and v_end + interval '5 seconds'
    order by abs(extract(epoch from (c.started_at + make_interval(secs => c.billsec)) - v_end)),
             abs(extract(epoch from c.started_at - v_start))
    limit 1
    for update;
    if v_c.uniqueid is not null then
      select mb_private.bill_scale(f.settings, v_dest, v_bill) into v_final from public.firms f where f.id = v_c.firm_id;
      v_final := coalesce(v_final, 0);
      update public.call_charges
      set magnus_id = v_id, magnus_sec = v_sec, final_amount = v_final, settled_at = now()
      where uniqueid = v_c.uniqueid;
      perform mb_private.bill_debit(v_c.firm_id, v_final - v_c.amount);
      perform mb_private.stamp_call_cost(v_c.firm_id, v_dest, v_start, v_end, v_final);
      update public.magnus_cdr set firm_id = v_c.firm_id, charge_uniqueid = v_c.uniqueid, amount = v_final, state = 'matched' where id = v_id;
      v_matched := v_matched + 1;
      v_c := null;
      continue;
    end if;
    v_firm := null;
    select l.firm_id into v_firm from public.amd_legs l
    where l.dest = v_dest and l.created_at between v_start - interval '3 minutes' and v_start + interval '10 seconds'
    order by l.created_at desc limit 1;
    if v_firm is null and (select count(*) from public.firm_ami) = 1 then
      select firm_id into v_firm from public.firm_ami limit 1;
    end if;
    if v_firm is null then
      update public.magnus_cdr set state = 'unassigned' where id = v_id;
      v_lost := v_lost + 1;
      continue;
    end if;
    select mb_private.bill_scale(f.settings, v_dest, v_bill) into v_final from public.firms f where f.id = v_firm;
    v_final := coalesce(v_final, 0);
    insert into public.call_charges (uniqueid, firm_id, dest, billsec, amount, started_at, magnus_id, magnus_sec, final_amount, settled_at)
    values ('magnus-' || v_id, v_firm, v_dest, 0, 0, v_start, v_id, v_sec, v_final, now())
    on conflict (uniqueid) do nothing;
    if found then
      perform mb_private.bill_debit(v_firm, v_final);
    end if;
    perform mb_private.stamp_call_cost(v_firm, v_dest, v_start, v_end, v_final);
    update public.magnus_cdr set firm_id = v_firm, charge_uniqueid = 'magnus-' || v_id, amount = v_final, state = 'added' where id = v_id;
    v_added := v_added + 1;
  end loop;

  select max(started_at) into v_mark from public.magnus_cdr;
  if v_mark is not null then
    for v_c in
      select c.uniqueid, c.firm_id, c.amount, c.dest, c.started_at, c.billsec
      from public.call_charges c
      where c.settled_at is null and c.magnus_id is null
        and c.started_at >= v_from
        and c.started_at + make_interval(secs => c.billsec) + interval '15 minutes' < v_mark
        and c.created_at < now() - interval '30 minutes'
      for update
    loop
      update public.call_charges set final_amount = 0, settled_at = now() where uniqueid = v_c.uniqueid;
      perform mb_private.bill_debit(v_c.firm_id, -v_c.amount);
      perform mb_private.stamp_call_cost(
        v_c.firm_id, v_c.dest, v_c.started_at,
        v_c.started_at + make_interval(secs => greatest(0, coalesce(v_c.billsec, 0))),
        0
      );
      v_refund := v_refund + 1;
    end loop;
  end if;

  update public.magnus_auth set last_sync_at = now(), last_error = null where id = 1;
  return jsonb_build_object('matched', v_matched, 'added', v_added, 'pre', v_pre, 'unassigned', v_lost, 'dup', v_dup, 'refunded', v_refund);
end;
$function$;

revoke all on function public.mb_magnus_sync(jsonb) from public, anon, authenticated;
grant execute on function public.mb_magnus_sync(jsonb) to service_role;

-- ElevenLabs cost_fiat × (satış dakika / alış dakika). Bir kez düşülür.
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
  v_sell := coalesce(nullif(substring(coalesce(v_settings #>> '{ai,rate}', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  v_buy := coalesce(nullif(substring(coalesce(v_settings #>> '{ai,buy_rate}', '') from '^\s*(\d+(\.\d+)?)'), '')::numeric, 0);
  if v_buy <= 0 then
    v_buy := v_sell;
  end if;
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
