-- İş platformu: başvurulan dilim kadar yer. Takvimli işte kontenjan slot,
-- adetli işte kontenjan sayıdır. Teslim, kabul edilmiş başvurunun dilimini aşamaz.

alter table public.job_posts add column if not exists capacity_mode text;
alter table public.job_posts add column if not exists work_type text;
alter table public.job_posts add column if not exists work_type_label text;

alter table public.job_posts drop constraint if exists job_posts_capacity_mode_chk;
alter table public.job_posts
  add constraint job_posts_capacity_mode_chk
  check (capacity_mode is null or capacity_mode in ('calendar', 'quota'));

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  job_post_id uuid not null references public.job_posts(id) on delete cascade,
  applicant_firm_id uuid not null references public.firms(id) on delete cascade,
  applicant_user_id uuid null references public.users(id) on delete set null,
  staff_count integer not null default 1 check (staff_count > 0),
  requested_units integer not null check (requested_units > 0),
  solo boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  campaign_id uuid null,
  note text null,
  review_note text null,
  reviewed_by uuid null references public.users(id) on delete set null,
  reviewed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_post_id, applicant_firm_id)
);

create index if not exists idx_job_applications_post on public.job_applications(job_post_id, status);
create index if not exists idx_job_applications_firm on public.job_applications(applicant_firm_id, created_at desc);

alter table public.job_applications enable row level security;

drop policy if exists job_applications_select_policy on public.job_applications;
create policy job_applications_select_policy on public.job_applications
for select using (
  mb_private.actor_id() is not null
  and (
    mb_private.actor_is_super()
    or mb_private.actor_firm() = applicant_firm_id
    or mb_private.actor_firm() = (
      select requester_firm_id from public.job_posts where id = job_post_id
    )
  )
);

create or replace function public.job_held_units(
  p_job_id uuid,
  p_firm uuid default null,
  p_proposed integer default 0
) returns integer
language sql
stable
security definer
set search_path = public
as $$
  with firms as (
    select s.worker_firm_id as firm_id
    from public.job_submissions s
    where s.job_post_id = p_job_id
      and s.worker_firm_id is not null
      and s.status in ('approved', 'qc_pending', 'submitted')
    union
    select a.applicant_firm_id
    from public.job_applications a
    where a.job_post_id = p_job_id
      and a.status = 'accepted'
    union
    select p_firm
    where p_firm is not null
  )
  select coalesce(sum(greatest(
    coalesce((
      select a.requested_units
      from public.job_applications a
      where a.job_post_id = p_job_id
        and a.applicant_firm_id = firms.firm_id
        and a.status = 'accepted'
    ), 0),
    coalesce((
      select count(*)::integer
      from public.job_submissions s
      where s.job_post_id = p_job_id
        and s.worker_firm_id = firms.firm_id
        and s.status in ('approved', 'qc_pending', 'submitted')
    ), 0),
    case when firms.firm_id is not distinct from p_firm then coalesce(p_proposed, 0) else 0 end
  )), 0)::integer
  from firms;
$$;

revoke all on function public.job_held_units(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.job_held_units(uuid, uuid, integer) to service_role;

alter table public.job_applications alter column applicant_user_id drop not null;
alter table public.job_applications drop constraint if exists job_applications_applicant_user_id_fkey;
alter table public.job_applications
  add constraint job_applications_applicant_user_id_fkey
  foreign key (applicant_user_id) references public.users(id) on delete set null;

create or replace function public.apply_job_post(
  p_job_post_id uuid,
  p_requested_units integer,
  p_staff_count integer default 1,
  p_solo boolean default false,
  p_note text default null
)
returns table(application_id uuid, application_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_post public.job_posts%rowtype;
  v_app public.job_applications%rowtype;
  v_units integer;
  v_staff integer;
  v_taken integer;
  v_cap integer;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then raise exception 'not_authenticated'; end if;
  if v_user.firm_id is null then raise exception 'firm_required'; end if;
  if v_user.role not in ('super_admin', 'admin', 'firm_admin', 'agent') then
    raise exception 'not_allowed';
  end if;

  select * into v_post from public.job_posts where id = p_job_post_id for update;
  if v_post.id is null then raise exception 'job_not_found'; end if;
  if v_post.requester_firm_id = v_user.firm_id then raise exception 'owner_cannot_apply'; end if;
  if v_post.status not in ('published', 'in_progress', 'pending_qc') then raise exception 'job_closed'; end if;

  v_units := greatest(coalesce(p_requested_units, 0), 0);
  if v_units <= 0 then raise exception 'invalid_units'; end if;
  v_staff := case when coalesce(p_solo, false) then 1 else greatest(coalesce(p_staff_count, 1), 1) end;
  if v_staff > v_units then raise exception 'staff_exceeds_units'; end if;

  v_cap := greatest(coalesce(v_post.quantity, 1), 1);
  if public.job_held_units(v_post.id, v_user.firm_id, v_units) > v_cap then raise exception 'capacity_full'; end if;

  select * into v_app
  from public.job_applications
  where job_post_id = v_post.id and applicant_firm_id = v_user.firm_id
  limit 1;

  if v_app.id is not null and v_app.status = 'accepted' then
    raise exception 'already_accepted';
  end if;

  if v_app.id is null then
    insert into public.job_applications(
      job_post_id, applicant_firm_id, applicant_user_id, staff_count, requested_units, solo, status, note
    ) values (
      v_post.id, v_user.firm_id, v_user.id, v_staff, v_units, coalesce(p_solo, false), 'pending', nullif(trim(coalesce(p_note, '')), '')
    )
    returning * into v_app;
  else
    update public.job_applications
       set applicant_user_id = v_user.id,
           staff_count = v_staff,
           requested_units = v_units,
           solo = coalesce(p_solo, false),
           status = 'pending',
           note = nullif(trim(coalesce(p_note, '')), ''),
           review_note = null,
           reviewed_by = null,
           reviewed_at = null,
           updated_at = now()
     where id = v_app.id
     returning * into v_app;
  end if;

  perform public.log_job_event(v_post.id, 'application_submitted', v_user.id, v_user.firm_id,
    jsonb_build_object('application_id', v_app.id, 'units', v_units, 'staff', v_staff, 'solo', coalesce(p_solo, false)));

  return query select v_app.id, v_app.status;
end;
$$;

create or replace function public.review_job_application(
  p_application_id uuid,
  p_accept boolean,
  p_note text default null
)
returns table(application_id uuid, application_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_app public.job_applications%rowtype;
  v_post public.job_posts%rowtype;
  v_taken integer;
  v_cap integer;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then raise exception 'not_authenticated'; end if;
  select * into v_app from public.job_applications where id = p_application_id for update;
  if v_app.id is null then raise exception 'application_not_found'; end if;
  select * into v_post from public.job_posts where id = v_app.job_post_id for update;
  if v_post.id is null then raise exception 'job_not_found'; end if;

  if v_user.role <> 'super_admin' then
    if v_user.role not in ('admin', 'firm_admin') then raise exception 'not_allowed'; end if;
    if v_user.firm_id is distinct from v_post.requester_firm_id then raise exception 'not_allowed_for_firm'; end if;
  end if;
  if v_app.status <> 'pending' then raise exception 'application_not_pending'; end if;
  if p_accept and v_post.status not in ('published', 'in_progress', 'pending_qc') then
    raise exception 'job_closed';
  end if;

  if p_accept then
    v_cap := greatest(coalesce(v_post.quantity, 1), 1);
    if public.job_held_units(v_post.id, v_app.applicant_firm_id, v_app.requested_units) > v_cap then
      raise exception 'capacity_full';
    end if;
    update public.job_applications
       set status = 'accepted', review_note = nullif(trim(coalesce(p_note, '')), ''),
           reviewed_by = v_user.id, reviewed_at = now(), updated_at = now()
     where id = v_app.id;
    if v_post.status = 'published' then
      update public.job_posts set status = 'in_progress' where id = v_post.id;
    end if;
  else
    update public.job_applications
       set status = 'rejected', review_note = nullif(trim(coalesce(p_note, '')), ''),
           reviewed_by = v_user.id, reviewed_at = now(), updated_at = now()
     where id = v_app.id;
  end if;

  perform public.log_job_event(v_post.id, case when p_accept then 'application_accepted' else 'application_rejected' end,
    v_user.id, v_user.firm_id, jsonb_build_object('application_id', v_app.id));

  return query select v_app.id, case when p_accept then 'accepted' else 'rejected' end;
end;
$$;

create or replace function public.bind_job_campaign(
  p_application_id uuid,
  p_campaign_id uuid
)
returns table(bound_job_id uuid, bound_campaign_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_app public.job_applications%rowtype;
  v_post public.job_posts%rowtype;
begin
  select * into v_user from public.users where id = mb_private.actor_id();
  if v_user.id is null then raise exception 'not_authenticated'; end if;
  if p_campaign_id is null then raise exception 'campaign_required'; end if;
  select * into v_app from public.job_applications where id = p_application_id for update;
  if v_app.id is null then raise exception 'application_not_found'; end if;
  if v_app.status <> 'accepted' then raise exception 'application_not_accepted'; end if;
  if v_user.role <> 'super_admin' and v_user.firm_id is distinct from v_app.applicant_firm_id then
    raise exception 'not_allowed';
  end if;
  select * into v_post from public.job_posts where id = v_app.job_post_id for update;
  if v_post.campaign_id is not null and v_post.campaign_id is distinct from p_campaign_id then
    raise exception 'campaign_locked';
  end if;

  update public.job_applications
     set campaign_id = p_campaign_id, updated_at = now()
   where id = v_app.id;
  update public.job_posts as jp
     set campaign_id = p_campaign_id
   where jp.id = v_post.id and jp.campaign_id is null;

  perform public.log_job_event(v_post.id, 'campaign_bound', v_user.id, v_user.firm_id,
    jsonb_build_object('application_id', v_app.id, 'campaign_id', p_campaign_id));

  return query select v_post.id, p_campaign_id;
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
  v_app public.job_applications%rowtype;
  v_qty integer;
  v_taken integer;
  v_mine integer;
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

  select * into v_app
  from public.job_applications
  where job_post_id = v_post.id
    and applicant_firm_id = v_user.firm_id
    and status = 'accepted'
  limit 1;
  if v_app.id is null then raise exception 'application_required'; end if;

  select count(*) into v_mine
  from public.job_submissions
  where job_post_id = v_post.id
    and worker_firm_id = v_user.firm_id
    and status in ('approved', 'qc_pending', 'submitted');
  if v_mine >= v_app.requested_units then raise exception 'applicant_quota_full'; end if;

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
    v_post.id, 'submission_created', v_user.id, v_user.firm_id,
    jsonb_build_object('submission_id', v_sub, 'status', v_sub_status, 'paid_now', v_pay_now, 'application_id', v_app.id)
  );

  return query select v_sub, v_sub_status, public.job_sync_post_status(v_post.id);
end;
$$;

grant execute on function public.apply_job_post(uuid, integer, integer, boolean, text) to anon, authenticated, service_role;
grant execute on function public.review_job_application(uuid, boolean, text) to anon, authenticated, service_role;
grant execute on function public.bind_job_campaign(uuid, uuid) to anon, authenticated, service_role;

create or replace function public.job_close_pending_applications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('cancelled', 'completed', 'expired')
     and old.status is distinct from new.status then
    update public.job_applications
       set status = 'withdrawn',
           review_note = coalesce(review_note, 'İlan kapandı'),
           updated_at = now()
     where job_post_id = new.id
       and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_job_posts_close_applications on public.job_posts;
create trigger trg_job_posts_close_applications
after update of status on public.job_posts
for each row execute function public.job_close_pending_applications();
