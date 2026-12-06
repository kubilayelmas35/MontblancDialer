-- İş platformu: her teslim bir kontenjan yeridir.
-- Zorunlu kalite kontrolde birim ücreti onayda ödenir.
-- Teslimde öde (optional) ve kontrol yok (none) teslim anında bir birim öder.
-- İlan kapanınca ödenmemiş rezerv iade edilir.

alter table public.wallet_ledger
  add column if not exists submission_id uuid null references public.job_submissions(id) on delete set null;

create index if not exists idx_wallet_ledger_submission
  on public.wallet_ledger(submission_id)
  where submission_id is not null;

create or replace function public.job_pay_unit(
  p_job_id uuid,
  p_submission_id uuid,
  p_worker_firm_id uuid,
  p_actor uuid
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.job_posts%rowtype;
  v_unit numeric;
  v_paid numeric;
begin
  select * into v_post from public.job_posts where id = p_job_id for update;
  if v_post.id is null then raise exception 'job_not_found'; end if;
  if exists (
    select 1 from public.wallet_ledger
    where submission_id = p_submission_id and entry_type = 'charge'
  ) then
    return 0;
  end if;

  v_unit := case when coalesce(v_post.unit_price, 0) > 0 then v_post.unit_price else v_post.budget end;
  select coalesce(sum(amount), 0) into v_paid
  from public.wallet_ledger
  where job_post_id = v_post.id
    and firm_id = v_post.requester_firm_id
    and entry_type = 'charge';
  if v_paid + v_unit > v_post.budget + 0.01 then
    raise exception 'budget_exhausted';
  end if;

  update public.firms
     set reserved_balance = greatest(coalesce(reserved_balance, 0) - v_unit, 0),
         balance = coalesce(balance, 0) - v_unit
   where id = v_post.requester_firm_id;
  update public.firms
     set balance = coalesce(balance, 0) + v_unit
   where id = p_worker_firm_id;

  insert into public.wallet_ledger(
    firm_id, counterparty_firm_id, job_post_id, submission_id, entry_type, amount, currency, note, created_by
  ) values
    (v_post.requester_firm_id, p_worker_firm_id, v_post.id, p_submission_id, 'charge', v_unit, v_post.currency, 'Birim ücreti', p_actor),
    (p_worker_firm_id, v_post.requester_firm_id, v_post.id, p_submission_id, 'reward', v_unit, v_post.currency, 'Birim ücreti', p_actor);

  return v_unit;
end;
$$;

create or replace function public.job_release_unspent(
  p_job_id uuid,
  p_actor uuid,
  p_note text
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.job_posts%rowtype;
  v_paid numeric;
  v_left numeric;
begin
  select * into v_post from public.job_posts where id = p_job_id for update;
  if v_post.id is null then return 0; end if;
  select coalesce(sum(amount), 0) into v_paid
  from public.wallet_ledger
  where job_post_id = v_post.id
    and firm_id = v_post.requester_firm_id
    and entry_type = 'charge';
  v_left := greatest(coalesce(v_post.budget, 0) - v_paid, 0);
  if v_left <= 0 then
    return 0;
  end if;
  update public.firms
     set reserved_balance = greatest(coalesce(reserved_balance, 0) - v_left, 0)
   where id = v_post.requester_firm_id;
  insert into public.wallet_ledger(firm_id, job_post_id, entry_type, amount, currency, note, created_by)
  values (v_post.requester_firm_id, v_post.id, 'release', v_left, v_post.currency, coalesce(p_note, 'Kalan rezerv'), p_actor);
  return v_left;
end;
$$;

create or replace function public.job_sync_post_status(p_job_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.job_posts%rowtype;
  v_qty integer;
  v_approved integer;
  v_pending integer;
  v_winner uuid;
  v_win_sub uuid;
  v_actor uuid;
  v_status text;
begin
  select * into v_post from public.job_posts where id = p_job_id for update;
  if v_post.id is null then raise exception 'job_not_found'; end if;
  if v_post.status in ('cancelled', 'expired') then
    return v_post.status;
  end if;

  v_actor := mb_private.actor_id();
  v_qty := greatest(coalesce(v_post.quantity, 1), 1);
  select count(*) into v_approved
  from public.job_submissions
  where job_post_id = p_job_id and status = 'approved';
  select count(*) into v_pending
  from public.job_submissions
  where job_post_id = p_job_id and status in ('qc_pending', 'submitted');
  select id, worker_firm_id into v_win_sub, v_winner
  from public.job_submissions
  where job_post_id = p_job_id and status = 'approved'
  order by created_at desc
  limit 1;

  if v_approved >= v_qty then
    v_status := 'completed';
    perform public.job_release_unspent(p_job_id, v_actor, 'Kontenjan doldu, kalan rezerv iade');
    update public.job_posts
       set status = 'completed',
           winner_firm_id = coalesce(v_winner, winner_firm_id),
           winner_submission_id = coalesce(v_win_sub, winner_submission_id),
           completed_at = coalesce(completed_at, now())
     where id = p_job_id;
    update public.job_post_slots
       set status = 'cancelled'
     where job_post_id = p_job_id and status = 'open';
  elsif v_pending > 0 then
    v_status := 'pending_qc';
    update public.job_posts
       set status = 'pending_qc',
           winner_firm_id = v_winner,
           completed_at = null
     where id = p_job_id;
  else
    v_status := case when v_approved > 0 then 'in_progress' else coalesce(nullif(v_post.status, 'pending_qc'), 'published') end;
    if v_status not in ('published', 'in_progress') then
      v_status := 'in_progress';
    end if;
    update public.job_posts
       set status = v_status,
           winner_firm_id = v_winner,
           completed_at = null
     where id = p_job_id;
  end if;

  return v_status;
end;
$$;

create or replace function public.submit_job_submission(
  p_job_post_id uuid,
  p_submission_type text,
  p_payload jsonb,
  p_appointment_id uuid default null,
  p_field_task_id uuid default null,
  p_idempotency_key text default null
)
returns table(submission_id uuid, submission_status text, post_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_post public.job_posts%rowtype;
  v_sub uuid;
  v_sub_status text;
  v_existing public.job_submissions%rowtype;
  v_qty integer;
  v_taken integer;
  v_pay_now boolean;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then raise exception 'not_authenticated'; end if;
  select * into v_post from public.job_posts where id = p_job_post_id for update;
  if v_post.id is null then raise exception 'job_not_found'; end if;
  if v_post.requester_firm_id = v_user.firm_id then raise exception 'owner_cannot_submit'; end if;
  if v_post.status not in ('published', 'in_progress', 'pending_qc') then raise exception 'job_closed'; end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing
    from public.job_submissions
    where job_post_id = v_post.id
      and worker_firm_id = v_user.firm_id
      and idempotency_key = p_idempotency_key
    limit 1;
    if v_existing.id is not null then
      return query select v_existing.id, v_existing.status, v_post.status;
      return;
    end if;
  end if;

  v_qty := greatest(coalesce(v_post.quantity, 1), 1);
  select count(*) into v_taken
  from public.job_submissions
  where job_post_id = v_post.id
    and status in ('approved', 'qc_pending', 'submitted');
  if v_taken >= v_qty then raise exception 'job_full'; end if;

  perform public.join_job_post(v_post.id);

  v_pay_now := lower(coalesce(v_post.qc_mode, 'required')) in ('none', 'optional');
  v_sub_status := case when v_pay_now then 'approved' else 'qc_pending' end;

  begin
    insert into public.job_submissions(
      job_post_id, worker_firm_id, worker_user_id, submission_type, appointment_id, field_task_id,
      payload, status, idempotency_key, reviewed_at
    )
    values (
      v_post.id, v_user.firm_id, v_user.id, coalesce(p_submission_type, 'custom'), p_appointment_id, p_field_task_id,
      coalesce(p_payload, '{}'::jsonb), v_sub_status, nullif(trim(coalesce(p_idempotency_key, '')), ''),
      case when v_pay_now then now() else null end
    )
    returning id into v_sub;
  exception
    when unique_violation then
      select * into v_existing
      from public.job_submissions
      where job_post_id = v_post.id
        and worker_firm_id = v_user.firm_id
        and idempotency_key = nullif(trim(coalesce(p_idempotency_key, '')), '')
      limit 1;
      if v_existing.id is null then raise; end if;
      return query select v_existing.id, v_existing.status, v_post.status;
      return;
  end;

  if v_pay_now then
    perform public.job_pay_unit(v_post.id, v_sub, v_user.firm_id, v_user.id);
  end if;

  update public.job_post_workers
     set status = 'submitted'
   where job_post_id = v_post.id and worker_firm_id = v_user.firm_id;

  update public.job_posts
     set first_submission_at = coalesce(first_submission_at, now())
   where id = v_post.id;

  perform public.log_job_event(
    v_post.id,
    'submission_created',
    v_user.id,
    v_user.firm_id,
    jsonb_build_object('submission_id', v_sub, 'status', v_sub_status, 'paid_now', v_pay_now)
  );

  return query
    select v_sub, v_sub_status, public.job_sync_post_status(v_post.id);
end;
$$;

create or replace function public.approve_job_submission(
  p_submission_id uuid,
  p_approve boolean,
  p_qc_note text default null
)
returns table(job_post_id uuid, post_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_sub public.job_submissions%rowtype;
  v_post public.job_posts%rowtype;
  v_job_id uuid;
  v_qty integer;
  v_approved integer;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then raise exception 'not_authenticated'; end if;
  select job_post_id into v_job_id from public.job_submissions where id = p_submission_id;
  if v_job_id is null then raise exception 'submission_not_found'; end if;
  select * into v_post from public.job_posts where id = v_job_id for update;
  if v_post.id is null then raise exception 'job_not_found'; end if;
  select * into v_sub from public.job_submissions where id = p_submission_id for update;
  if v_sub.id is null then raise exception 'submission_not_found'; end if;

  if v_user.role <> 'super_admin' then
    if v_user.role not in ('admin', 'firm_admin', 'qc') then
      raise exception 'not_allowed';
    end if;
    if v_user.firm_id is distinct from v_post.requester_firm_id then
      raise exception 'not_allowed_for_firm';
    end if;
  end if;

  if v_sub.status not in ('qc_pending', 'submitted') then
    raise exception 'submission_not_pending';
  end if;
  if v_post.status in ('completed', 'cancelled', 'expired') then
    raise exception 'job_closed';
  end if;

  v_qty := greatest(coalesce(v_post.quantity, 1), 1);
  select count(*) into v_approved
  from public.job_submissions
  where job_post_id = v_post.id and status = 'approved';

  if p_approve then
    if v_approved >= v_qty then raise exception 'job_full'; end if;
    update public.job_submissions
       set status = 'approved', qc_note = p_qc_note, reviewed_by = v_user.id, reviewed_at = now()
     where id = v_sub.id;
    perform public.job_pay_unit(v_post.id, v_sub.id, v_sub.worker_firm_id, v_user.id);
    perform public.log_job_event(v_post.id, 'submission_approved', v_user.id, v_user.firm_id, jsonb_build_object('submission_id', v_sub.id));
  else
    update public.job_submissions
       set status = 'rejected', qc_note = p_qc_note, reviewed_by = v_user.id, reviewed_at = now()
     where id = v_sub.id;
    update public.job_post_workers
       set status = 'working'
     where job_post_id = v_post.id and worker_firm_id = v_sub.worker_firm_id;
    perform public.log_job_event(v_post.id, 'submission_rejected', v_user.id, v_user.firm_id, jsonb_build_object('submission_id', v_sub.id));
  end if;

  return query select v_post.id, public.job_sync_post_status(v_post.id);
end;
$$;

create or replace function public.withdraw_job_post(p_job_post_id uuid)
returns table(ok boolean, message text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_post public.job_posts%rowtype;
  v_auto_skip_deadline boolean;
  v_approved integer;
  v_next text;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then
    return query select false, 'not_authenticated'::text;
    return;
  end if;

  select * into v_post from public.job_posts where id = p_job_post_id for update;
  if v_post.id is null then
    return query select false, 'job_not_found'::text;
    return;
  end if;

  if v_user.role <> 'super_admin' then
    if not (v_user.firm_id = v_post.requester_firm_id and v_user.role in ('admin', 'firm_admin')) then
      return query select false, 'not_allowed'::text;
      return;
    end if;
  end if;

  if v_post.status not in ('published', 'in_progress', 'pending_qc') then
    return query select false, 'job_not_withdrawable'::text;
    return;
  end if;

  v_auto_skip_deadline :=
    (v_post.status = 'pending_qc')
    or (
      v_post.job_type = 'appointment'
      and not exists (
        select 1 from public.job_submissions s
        where s.job_post_id = v_post.id
          and s.appointment_id is not null
          and s.status in ('submitted', 'qc_pending')
      )
    );

  if not v_auto_skip_deadline then
    if v_post.retraction_deadline_at is null or now() < v_post.retraction_deadline_at then
      return query select false, 'retraction_not_yet_allowed'::text;
      return;
    end if;
  end if;

  if v_post.job_type = 'appointment' and v_post.status <> 'pending_qc' then
    if exists (
      select 1 from public.job_submissions s
      where s.job_post_id = v_post.id
        and s.appointment_id is not null
        and s.status in ('submitted', 'qc_pending')
    ) then
      return query select false, 'appointment_already_linked'::text;
      return;
    end if;
  end if;

  update public.job_submissions
     set status = 'rejected',
         qc_note = coalesce(qc_note, 'İlan kapatıldı'),
         reviewed_by = v_user.id,
         reviewed_at = now()
   where job_post_id = v_post.id
     and status in ('qc_pending', 'submitted');

  select count(*) into v_approved
  from public.job_submissions
  where job_post_id = v_post.id and status = 'approved';

  perform public.job_release_unspent(v_post.id, v_user.id, 'İlan kapatıldı, kalan rezerv iade');

  v_next := case when v_approved > 0 then 'completed' else 'cancelled' end;
  update public.job_posts
     set status = v_next,
         completed_at = case when v_next = 'completed' then coalesce(completed_at, now()) else completed_at end
   where id = v_post.id;

  update public.job_post_slots
     set status = 'cancelled'
   where job_post_id = v_post.id and status = 'open';

  perform public.log_job_event(
    v_post.id,
    'job_withdrawn',
    v_user.id,
    v_post.requester_firm_id,
    jsonb_build_object('next_status', v_next, 'approved_units', v_approved)
  );

  return query select true, 'ok'::text;
end;
$$;

create or replace function public.job_market_run_auto_withdrawals()
returns table(processed integer, withdrawn integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  r record;
  v_cnt integer := 0;
  v_w integer := 0;
  v_ok boolean;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then
    return query select 0, 0;
    return;
  end if;

  for r in
    select jp.id
    from public.job_posts jp
    where jp.status in ('published', 'in_progress')
      and jp.retraction_deadline_at is not null
      and jp.retraction_deadline_at <= now()
      and not exists (
        select 1 from public.job_submissions s
        where s.job_post_id = jp.id
          and s.status = 'qc_pending'
      )
      and (
        v_user.role = 'super_admin'
        or (v_user.firm_id = jp.requester_firm_id and v_user.role in ('admin', 'firm_admin'))
      )
  loop
    v_cnt := v_cnt + 1;
    select w.ok into v_ok from public.withdraw_job_post(r.id) w limit 1;
    if coalesce(v_ok, false) then
      v_w := v_w + 1;
    end if;
  end loop;

  return query select v_cnt, v_w;
end;
$$;

revoke all on function public.job_pay_unit(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.job_release_unspent(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.job_sync_post_status(uuid) from public, anon, authenticated;
grant execute on function public.job_pay_unit(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.job_release_unspent(uuid, uuid, text) to service_role;
grant execute on function public.job_sync_post_status(uuid) to service_role;
