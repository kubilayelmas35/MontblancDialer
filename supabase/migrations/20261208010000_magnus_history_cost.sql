-- Bakiye Magnus süresine göre düzeliyordu; çağrı geçmişi ilk tahmini cost_usd'de bırakıyordu.
alter table public.call_logs add column if not exists cost_settled boolean not null default false;

create index if not exists call_charges_settled_dest
  on public.call_charges (firm_id, dest, started_at)
  where settled_at is not null;

create index if not exists call_logs_firm_started
  on public.call_logs (firm_id, started_at);

-- Eşleşen ücret, aynı firmanın aynı numarasına ve bitiş saatine en yakın geçmiş satırına yazılır.
create or replace function mb_private.stamp_call_cost(
  p_firm uuid,
  p_dest text,
  p_start timestamptz,
  p_end timestamptz,
  p_amount numeric
) returns uuid
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_id uuid;
  v_dest text := left(regexp_replace(coalesce(p_dest, ''), '\D', '', 'g'), 20);
begin
  if p_firm is null or v_dest = '' or p_start is null or p_end is null then
    return null;
  end if;
  update public.call_logs l
  set cost_usd = coalesce(p_amount, 0),
      cost_settled = true
  where l.id = (
    select c.id
    from public.call_logs c
    where c.firm_id = p_firm
      and c.cost_settled is not true
      and c.started_at between p_start - interval '3 minutes' and p_end + interval '2 minutes'
      and (
        left(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 20) = v_dest
        or (
          length(v_dest) >= 8
          and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), length(v_dest)) = v_dest
        )
      )
    order by abs(extract(epoch from (
      coalesce(c.ended_at, c.started_at + make_interval(secs => greatest(0, coalesce(c.duration_sec, 0)))) - p_end
    )))
    limit 1
  )
  returning l.id into v_id;
  return v_id;
end;
$function$;

revoke all on function mb_private.stamp_call_cost(uuid, text, timestamptz, timestamptz, numeric) from public, anon, authenticated;

-- Tarayıcı tahmini, Magnus yazdıktan sonra cost_usd'yi geri ezmesin.
create or replace function mb_private.call_log_keep_settled()
returns trigger
language plpgsql
security definer
set search_path to public, pg_temp
as $function$
declare
  v_dest text := left(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 20);
  v_at timestamptz := coalesce(new.started_at, now());
  v_final numeric;
begin
  if tg_op = 'UPDATE' then
    if old.cost_settled then
      new.cost_usd := old.cost_usd;
      new.cost_settled := true;
    end if;
    return new;
  end if;
  if v_dest = '' or new.firm_id is null then
    return new;
  end if;
  select c.final_amount into v_final
  from public.call_charges c
  where c.firm_id = new.firm_id
    and c.settled_at is not null
    and c.final_amount is not null
    and (
      c.dest = v_dest
      or (length(c.dest) >= 8 and right(v_dest, length(c.dest)) = c.dest)
      or (length(v_dest) >= 8 and right(c.dest, length(v_dest)) = v_dest)
    )
    and c.started_at between v_at - interval '3 minutes' and coalesce(new.ended_at, v_at) + interval '3 minutes'
  order by abs(extract(epoch from (c.started_at - v_at)))
  limit 1;
  if found then
    new.cost_usd := v_final;
    new.cost_settled := true;
  end if;
  return new;
end;
$function$;

revoke all on function mb_private.call_log_keep_settled() from public, anon, authenticated;

drop trigger if exists call_logs_keep_settled on public.call_logs;
create trigger call_logs_keep_settled
before insert or update of cost_usd, phone, started_at, ended_at, duration_sec, firm_id
on public.call_logs
for each row
execute function mb_private.call_log_keep_settled();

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
      select mb_private.bill_amount(mb_private.bill_rate(f.settings, v_dest), v_sec) into v_final from public.firms f where f.id = v_c.firm_id;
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
    select mb_private.bill_amount(mb_private.bill_rate(f.settings, v_dest), v_sec) into v_final from public.firms f where f.id = v_firm;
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

-- Daha önce eşleşmiş aramaların geçmiş ücretini de Magnus süresine çek.
do $backfill$
declare
  r record;
begin
  for r in
    select firm_id, dest, started_at,
           coalesce(magnus_sec, billsec, 0) as sec,
           coalesce(final_amount, 0) as final
    from public.call_charges
    where settled_at is not null
      and firm_id is not null
      and coalesce(dest, '') <> ''
    order by started_at
  loop
    perform mb_private.stamp_call_cost(
      r.firm_id, r.dest, r.started_at,
      r.started_at + make_interval(secs => greatest(0, r.sec)),
      r.final
    );
  end loop;
end;
$backfill$;
