-- Çağrı aktarma, Supabase Auth oturumu yokken auth.uid() boş kaldığı için reddediliyordu.
-- Tarayıcı kendi oturumunu x-mb-session ile taşır; aktör mb_private.actor_id().

create or replace function mb_private.transfer_target_ok(p_firm uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.users u
    where u.id = p_user
      and u.firm_id = p_firm
      and u.id is distinct from mb_private.actor_id()
      and coalesce(u.is_active, true)
  )
$$;

revoke all on function mb_private.transfer_target_ok(uuid, uuid) from public;
grant execute on function mb_private.transfer_target_ok(uuid, uuid) to anon, authenticated, service_role;

drop policy if exists agents_create_transfers on public.pending_transfers;
drop policy if exists agents_see_own_transfers on public.pending_transfers;
drop policy if exists agents_update_transfers on public.pending_transfers;

create policy agents_create_transfers on public.pending_transfers
for insert
with check (
  mb_private.actor_is_self(from_agent_id)
  and mb_private.actor_same_firm(firm_id)
  and mb_private.transfer_target_ok(firm_id, to_agent_id)
);

create policy agents_see_own_transfers on public.pending_transfers
for select
using (
  mb_private.actor_same_firm(firm_id)
  and (
    mb_private.actor_is_self(to_agent_id)
    or mb_private.actor_is_self(from_agent_id)
    or mb_private.actor_is_firm_admin(firm_id)
  )
);

create policy agents_update_transfers on public.pending_transfers
for update
using (
  mb_private.actor_same_firm(firm_id)
  and (
    mb_private.actor_is_self(to_agent_id)
    or mb_private.actor_is_self(from_agent_id)
  )
)
with check (
  mb_private.actor_same_firm(firm_id)
  and (
    mb_private.actor_is_self(to_agent_id)
    or mb_private.actor_is_self(from_agent_id)
  )
);

create index if not exists pending_transfers_inbox_idx
  on public.pending_transfers (to_agent_id, created_at desc)
  where status = 'pending';
