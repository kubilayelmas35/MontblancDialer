-- Firma toplantı odası ve davetler. Görüntü anahtarı istemcide tutulmaz.
create table if not exists public.meet_rooms (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null unique references public.firms(id) on delete cascade,
  title text not null,
  secret text not null unique,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.meet_invites (
  room_id uuid not null references public.meet_rooms(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  invited_by uuid,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists meet_invites_user_idx on public.meet_invites (user_id);

alter table public.meet_rooms enable row level security;
alter table public.meet_invites enable row level security;

drop policy if exists mb_meet_rooms_read on public.meet_rooms;
create policy mb_meet_rooms_read on public.meet_rooms
for select using (
  public.mb_req_role() = 'super_admin'
  or (
    public.mb_same_firm(firm_id)
    and public.mb_req_role() in ('admin', 'firm_admin')
  )
  or exists (
    select 1 from public.meet_invites i
    where i.room_id = meet_rooms.id
      and i.user_id = public.mb_req_user_id()
  )
);

drop policy if exists mb_meet_rooms_insert on public.meet_rooms;
create policy mb_meet_rooms_insert on public.meet_rooms
for insert with check (
  public.mb_req_role() = 'super_admin'
  or (
    public.mb_req_role() in ('admin', 'firm_admin')
    and public.mb_same_firm(firm_id)
    and created_by = public.mb_req_user_id()
  )
);

drop policy if exists mb_meet_invites_read on public.meet_invites;
create policy mb_meet_invites_read on public.meet_invites
for select using (
  user_id = public.mb_req_user_id()
  or public.mb_req_role() = 'super_admin'
  or exists (
    select 1 from public.meet_rooms r
    where r.id = meet_invites.room_id
      and public.mb_same_firm(r.firm_id)
      and public.mb_req_role() in ('admin', 'firm_admin')
  )
);

drop policy if exists mb_meet_invites_write on public.meet_invites;
create policy mb_meet_invites_write on public.meet_invites
for insert with check (
  public.mb_req_role() = 'super_admin'
  or (
    public.mb_req_role() in ('admin', 'firm_admin')
    and exists (
      select 1 from public.meet_rooms r
      join public.users u on u.id = meet_invites.user_id
      where r.id = meet_invites.room_id
        and public.mb_same_firm(r.firm_id)
        and public.mb_same_firm(u.firm_id)
    )
  )
);

drop policy if exists mb_meet_invites_delete on public.meet_invites;
create policy mb_meet_invites_delete on public.meet_invites
for delete using (
  public.mb_req_role() = 'super_admin'
  or (
    public.mb_req_role() in ('admin', 'firm_admin')
    and exists (
      select 1 from public.meet_rooms r
      where r.id = meet_invites.room_id
        and public.mb_same_firm(r.firm_id)
    )
  )
);

grant select, insert on public.meet_rooms to anon, authenticated;
grant select, insert, delete on public.meet_invites to anon, authenticated;
grant all on public.meet_rooms to service_role;
grant all on public.meet_invites to service_role;
