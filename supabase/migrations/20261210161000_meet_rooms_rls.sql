-- Oda ve davet politikaları birbirini okuyunca sonsuz döngüye giriyordu.
create or replace function public.mb_meet_can_read_room(p_room uuid, p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.mb_req_role() = 'super_admin'
    or (
      public.mb_same_firm(p_firm)
      and public.mb_req_role() in ('admin', 'firm_admin')
    )
    or exists (
      select 1 from public.meet_invites i
      where i.room_id = p_room
        and i.user_id = public.mb_req_user_id()
    );
$$;

create or replace function public.mb_meet_can_invite(p_room uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.mb_req_role() = 'super_admin'
    or (
      public.mb_req_role() in ('admin', 'firm_admin')
      and exists (
        select 1
        from public.meet_rooms r
        join public.users u on u.id = p_user
        where r.id = p_room
          and public.mb_same_firm(r.firm_id)
          and public.mb_same_firm(u.firm_id)
      )
    );
$$;

create or replace function public.mb_meet_can_see_invite(p_room uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_user = public.mb_req_user_id()
    or public.mb_req_role() = 'super_admin'
    or exists (
      select 1 from public.meet_rooms r
      where r.id = p_room
        and public.mb_same_firm(r.firm_id)
        and public.mb_req_role() in ('admin', 'firm_admin')
    );
$$;

drop policy if exists mb_meet_rooms_read on public.meet_rooms;
create policy mb_meet_rooms_read on public.meet_rooms
for select using (public.mb_meet_can_read_room(id, firm_id));

drop policy if exists mb_meet_invites_read on public.meet_invites;
create policy mb_meet_invites_read on public.meet_invites
for select using (public.mb_meet_can_see_invite(room_id, user_id));

drop policy if exists mb_meet_invites_write on public.meet_invites;
create policy mb_meet_invites_write on public.meet_invites
for insert with check (public.mb_meet_can_invite(room_id, user_id));

drop policy if exists mb_meet_invites_delete on public.meet_invites;
create policy mb_meet_invites_delete on public.meet_invites
for delete using (public.mb_meet_can_invite(room_id, user_id));

grant execute on function public.mb_meet_can_read_room(uuid, uuid) to anon, authenticated;
grant execute on function public.mb_meet_can_invite(uuid, uuid) to anon, authenticated;
grant execute on function public.mb_meet_can_see_invite(uuid, uuid) to anon, authenticated;
