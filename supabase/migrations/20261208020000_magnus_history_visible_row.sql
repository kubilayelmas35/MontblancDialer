-- Magnus ücreti süre 0 "stuck" satırına yazılmıştı. Geçmişte görünen konuşma satırı tahminde kalıyordu.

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
      and (
        (coalesce(c.duration_sec, 0) > 0 and coalesce(c.outcome, '') is distinct from 'stuck')
        or not exists (
          select 1
          from public.call_logs t
          where t.firm_id = c.firm_id
            and t.id <> c.id
            and coalesce(t.duration_sec, 0) > 0
            and coalesce(t.outcome, '') is distinct from 'stuck'
            and t.started_at between p_start - interval '3 minutes' and p_end + interval '2 minutes'
            and (
              left(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 20) = v_dest
              or (
                length(v_dest) >= 8
                and right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), length(v_dest)) = v_dest
              )
            )
        )
      )
    order by
      case
        when coalesce(c.duration_sec, 0) > 0 and coalesce(c.outcome, '') is distinct from 'stuck' then 0
        when coalesce(c.outcome, '') is distinct from 'stuck' then 1
        else 2
      end,
      abs(extract(epoch from (
        coalesce(c.ended_at, c.started_at + make_interval(secs => greatest(0, coalesce(c.duration_sec, 0)))) - p_end
      )))
    limit 1
  )
  returning l.id into v_id;
  return v_id;
end;
$function$;

revoke all on function mb_private.stamp_call_cost(uuid, text, timestamptz, timestamptz, numeric) from public, anon, authenticated;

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
  if tg_op = 'UPDATE'
     and old.cost_settled
     and coalesce(current_setting('request.jwt.claim.role', true), '') in ('anon', 'authenticated') then
    new.cost_usd := old.cost_usd;
    new.cost_settled := true;
    return new;
  end if;
  if tg_op = 'UPDATE' then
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

-- Süre yazılmış konuşma varken ücreti yutmuş stuck satırını boşalt.
update public.call_logs stuck
set cost_usd = 0,
    cost_settled = false
where stuck.cost_settled
  and (coalesce(stuck.duration_sec, 0) = 0 or coalesce(stuck.outcome, '') = 'stuck')
  and exists (
    select 1
    from public.call_logs talk
    where talk.id <> stuck.id
      and talk.firm_id = stuck.firm_id
      and coalesce(talk.duration_sec, 0) > 0
      and coalesce(talk.outcome, '') is distinct from 'stuck'
      and talk.started_at between stuck.started_at - interval '5 minutes' and stuck.started_at + interval '5 minutes'
      and left(regexp_replace(coalesce(talk.phone, ''), '\D', '', 'g'), 20)
        = left(regexp_replace(coalesce(stuck.phone, ''), '\D', '', 'g'), 20)
  );

-- Eşleşmiş Magnus ücretini konuşma satırına yeniden yaz.
do $restamp$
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
$restamp$;
