-- İş ilanı kampanyası: zorunlu kampanya, seçilen slotlar, kuyruk paylaşımı
-- ve işi alan firmanın yalnız kendinde geçerli hız / kuyruk anahtarı.

alter table public.job_posts
  add column if not exists share_queue boolean not null default false;

alter table public.job_posts
  add column if not exists offered_slot_ids uuid[] not null default '{}';

create table if not exists public.job_campaign_prefs (
  firm_id uuid not null references public.firms(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  dial_speed integer,
  paused_queue_ids uuid[] not null default '{}',
  primary key (firm_id, campaign_id)
);

alter table public.job_campaign_prefs enable row level security;

drop policy if exists job_campaign_prefs_own on public.job_campaign_prefs;
create policy job_campaign_prefs_own on public.job_campaign_prefs
  for all
  using (public.mb_same_firm(firm_id))
  with check (public.mb_same_firm(firm_id));

grant select, insert, update, delete on public.job_campaign_prefs to anon, authenticated, service_role;

create or replace function public.mb_job_campaign_access(p_campaign uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.mb_is_admin()
    or exists (
      select 1
      from public.job_applications a
      join public.job_posts p on p.id = a.job_post_id
      where p.campaign_id = p_campaign
        and a.applicant_firm_id = public.mb_req_firm_id()
        and a.status = 'accepted'
        and p.status in ('published', 'in_progress', 'pending_qc')
    );
$$;

revoke all on function public.mb_job_campaign_access(uuid) from public;
grant execute on function public.mb_job_campaign_access(uuid) to anon, authenticated, service_role;

drop policy if exists job_worker_read_campaign on public.campaigns;
create policy job_worker_read_campaign on public.campaigns
  for select using (public.mb_job_campaign_access(id));

drop policy if exists job_worker_read_queues on public.queues;
create policy job_worker_read_queues on public.queues
  for select using (
    public.mb_job_campaign_access(campaign_id)
    and exists (
      select 1
      from public.job_posts p
      join public.job_applications a on a.job_post_id = p.id
      where p.campaign_id = queues.campaign_id
        and p.share_queue
        and a.applicant_firm_id = public.mb_req_firm_id()
        and a.status = 'accepted'
    )
  );

drop policy if exists job_worker_read_slots on public.takvim_slots;
create policy job_worker_read_slots on public.takvim_slots
  for select using (public.mb_job_campaign_access(campaign_id));

drop policy if exists job_worker_book_slots on public.takvim_slots;
create policy job_worker_book_slots on public.takvim_slots
  for update
  using (
    public.mb_job_campaign_access(campaign_id)
    and exists (
      select 1 from public.job_posts p
      where p.campaign_id = takvim_slots.campaign_id
        and takvim_slots.id = any (p.offered_slot_ids)
    )
  )
  with check (public.mb_job_campaign_access(campaign_id));

drop policy if exists job_worker_read_contacts on public.contacts;
create policy job_worker_read_contacts on public.contacts
  for select using (
    contacts.queue_id is not null
    and exists (
      select 1
      from public.queues q
      join public.job_posts p on p.campaign_id = q.campaign_id
      join public.job_applications a on a.job_post_id = p.id
      where q.id = contacts.queue_id
        and p.share_queue
        and a.status = 'accepted'
        and a.applicant_firm_id = public.mb_req_firm_id()
        and not (q.id = any (coalesce((
          select prefs.paused_queue_ids
          from public.job_campaign_prefs prefs
          where prefs.firm_id = public.mb_req_firm_id()
            and prefs.campaign_id = p.campaign_id
        ), '{}'::uuid[])))
    )
  );

drop policy if exists job_worker_hear_own_calls on public.call_logs;
create policy job_worker_hear_own_calls on public.call_logs
  for select using (
    public.mb_job_campaign_access(campaign_id)
    and (
      agent_id = public.mb_req_user_id()
      or agent_id in (select id from public.users where firm_id = public.mb_req_firm_id())
    )
  );
