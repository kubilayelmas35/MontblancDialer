-- Magnus süreyi bizim gördüğümüz cevaptan birkaç saniye önce başlatıyor; Asterisk bunu ölçemez.
-- Anlık ücret Asterisk CDR'dan kesilir, Magnus kaydı gelince firma tarifesiyle Magnus süresine göre fark düzeltilir.
create table if not exists public.magnus_auth (
  id integer primary key default 1 check (id = 1),
  base_url text not null,
  username text not null,
  password text not null,
  bill_from timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text
);
alter table public.magnus_auth enable row level security;
revoke all on public.magnus_auth from anon, authenticated;

create table if not exists public.magnus_cdr (
  id bigint primary key,
  started_at timestamptz not null,
  dest text not null,
  sec integer not null,
  bill numeric(14, 6) not null default 0,
  magnus_uniqueid text,
  firm_id uuid references public.firms(id) on delete set null,
  charge_uniqueid text,
  amount numeric(14, 6),
  state text not null,
  created_at timestamptz not null default now()
);
create index if not exists magnus_cdr_started on public.magnus_cdr (started_at desc);
alter table public.magnus_cdr enable row level security;
revoke all on public.magnus_cdr from anon, authenticated;
grant select on public.magnus_cdr to anon, authenticated;
drop policy if exists magnus_cdr_read on public.magnus_cdr;
create policy magnus_cdr_read on public.magnus_cdr for select
  using (mb_private.actor_is_super() or (firm_id is not null and mb_private.actor_same_firm(firm_id)));

alter table public.call_charges add column if not exists magnus_id bigint;
alter table public.call_charges add column if not exists magnus_sec integer;
alter table public.call_charges add column if not exists final_amount numeric(14, 6);
alter table public.call_charges add column if not exists settled_at timestamptz;
create unique index if not exists call_charges_magnus_id on public.call_charges (magnus_id) where magnus_id is not null;
create index if not exists call_charges_open on public.call_charges (dest, started_at) where settled_at is null;

-- Düzeltme iade de olabilir; kuruş altı artık iki yönde birikir.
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
  if coalesce(p_amount, 0) = 0 then
    return 0;
  end if;
  insert into mb_private.firm_bill_carry as c (firm_id, carry) values (p_firm, p_amount)
  on conflict (firm_id) do update set carry = c.carry + excluded.carry
  returning carry into v_carry;
  v_take := trunc(v_carry * 100) / 100;
  if v_take <> 0 then
    update public.firms set balance = coalesce(balance, 0) - v_take where id = p_firm;
    update mb_private.firm_bill_carry set carry = carry - v_take where firm_id = p_firm;
  end if;
  return v_take;
end;
$function$;
revoke all on function mb_private.bill_debit(uuid, numeric) from public, anon, authenticated;

-- 0 saniyelik bacak da yazılır: Magnus aynı aramadan birkaç saniye alabiliyor ve eşleşecek kayıt gerekir.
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
    if v_sec < 0 or coalesce(v_row ->> 'uniqueid', '') = '' then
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

-- p_rows: Magnus call/read satırları [{id, starttime (UTC), sessiontime, calledstation, sessionbill, uniqueid}]
create or replace function public.mb_magnus_sync(p_rows jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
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
    insert into public.magnus_cdr (id, started_at, dest, sec, bill, magnus_uniqueid, state)
    values (v_id, v_start, v_dest, v_sec, v_bill, left(v_row ->> 'uniqueid', 80), 'new')
    on conflict (id) do nothing;
    if not found then
      v_dup := v_dup + 1;
      continue;
    end if;
    if v_start + make_interval(secs => v_sec) < v_from then
      update public.magnus_cdr set state = 'pre' where id = v_id;
      v_pre := v_pre + 1;
      continue;
    end if;
    -- Bitiş saatleri birebir tutar; başlangıç Magnus'ta birkaç saniye erken olabilir.
    select c.uniqueid, c.firm_id, c.amount into v_c
    from public.call_charges c
    where c.magnus_id is null and c.settled_at is null and c.dest = v_dest
      and c.started_at between v_start - interval '20 seconds' and v_start + make_interval(secs => v_sec) + interval '5 seconds'
    order by abs(extract(epoch from (c.started_at + make_interval(secs => c.billsec)) - (v_start + make_interval(secs => v_sec)))),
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
    update public.magnus_cdr set firm_id = v_firm, charge_uniqueid = 'magnus-' || v_id, amount = v_final, state = 'added' where id = v_id;
    v_added := v_added + 1;
  end loop;

  -- Magnus kaydı ilerlediği halde karşılığı gelmeyen arama Magnus'ta ücretsizdir; anlık kesinti iade edilir.
  select max(started_at) into v_mark from public.magnus_cdr;
  if v_mark is not null then
    for v_c in
      select c.uniqueid, c.firm_id, c.amount from public.call_charges c
      where c.settled_at is null and c.magnus_id is null
        and c.started_at >= v_from
        and c.started_at + make_interval(secs => c.billsec) + interval '15 minutes' < v_mark
        and c.created_at < now() - interval '30 minutes'
      for update
    loop
      update public.call_charges set final_amount = 0, settled_at = now() where uniqueid = v_c.uniqueid;
      perform mb_private.bill_debit(v_c.firm_id, -v_c.amount);
      v_refund := v_refund + 1;
    end loop;
  end if;

  update public.magnus_auth set last_sync_at = now(), last_error = null where id = 1;
  return jsonb_build_object('matched', v_matched, 'added', v_added, 'pre', v_pre, 'unassigned', v_lost, 'dup', v_dup, 'refunded', v_refund);
end;
$function$;
revoke all on function public.mb_magnus_sync(jsonb) from public, anon, authenticated;
grant execute on function public.mb_magnus_sync(jsonb) to service_role;
