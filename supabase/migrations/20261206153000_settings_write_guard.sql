-- Kampanya, kuyruk ve kişi listesinin yapısal yazmaları firma yöneticisinde kalır.
-- Temsilci aradığı kişiyi güncelleyebilir, listede olmayan numarayı "Manuel" kuyruğa ekleyebilir.
-- Sohbet mesajı yalnız grubun üyesi veya firma yöneticisi tarafından okunur.
-- Sunucu (service_role / postgres) tetikleyiciden geçer; havuz araması kilitlenmez.

create or replace function public.mb_firm_has_phone(p_firm uuid, p_phone text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with tail as (
    select right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10) as t
  )
  select coalesce((select length(t) >= 8 from tail), false)
    and (
      exists (
        select 1
        from public.contacts c
        cross join tail
        where c.firm_id = p_firm
          and (
            right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = tail.t
            or right(regexp_replace(coalesce(c.phone2, ''), '\D', '', 'g'), 10) = tail.t
          )
      )
      or exists (
        select 1
        from public.appointments a
        cross join tail
        where a.firm_id = p_firm
          and (
            right(regexp_replace(coalesce(a.telefonnummer, ''), '\D', '', 'g'), 10) = tail.t
            or right(regexp_replace(coalesce(a.telefon2, ''), '\D', '', 'g'), 10) = tail.t
          )
      )
    );
$$;

revoke all on function public.mb_firm_has_phone(uuid, text) from public;
revoke all on function public.mb_firm_has_phone(uuid, text) from anon, authenticated;
grant execute on function public.mb_firm_has_phone(uuid, text) to service_role;

create or replace function public.mb_settings_write_guard()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_client boolean := current_user in ('anon', 'authenticated');
  v_firm uuid;
begin
  if not v_client then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_table_name = 'campaigns' then
    v_firm := case when tg_op = 'DELETE' then old.firm_id else new.firm_id end;
    if coalesce(mb_private.actor_is_firm_admin(v_firm), false) then
      return case when tg_op = 'DELETE' then old else new end;
    end if;
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if tg_table_name = 'queues' then
    if tg_op = 'DELETE' then
      if coalesce(mb_private.actor_is_firm_admin(old.firm_id), false) then
        return old;
      end if;
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if coalesce(mb_private.actor_is_firm_admin(new.firm_id), false) then
      return new;
    end if;
    if not coalesce(mb_private.actor_same_firm(new.firm_id), false) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' then
      if lower(btrim(coalesce(new.name, ''))) <> 'manuel' then
        raise exception 'not_allowed' using errcode = '42501';
      end if;
      if new.campaign_id is not null and not exists (
        select 1 from public.campaigns c
        where c.id = new.campaign_id and coalesce(mb_private.actor_same_firm(c.firm_id), false)
      ) then
        raise exception 'not_allowed' using errcode = '42501';
      end if;
      return new;
    end if;
    if (to_jsonb(new) - 'total_contacts' - 'dialed_count')
       is distinct from (to_jsonb(old) - 'total_contacts' - 'dialed_count') then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_table_name = 'contacts' then
    if tg_op = 'DELETE' then
      if coalesce(mb_private.actor_is_firm_admin(old.firm_id), false) then
        return old;
      end if;
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if coalesce(mb_private.actor_is_firm_admin(new.firm_id), false) then
      return new;
    end if;
    if not coalesce(mb_private.actor_same_firm(new.firm_id), false) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if new.campaign_id is not null and not exists (
      select 1 from public.campaigns c
      where c.id = new.campaign_id and coalesce(mb_private.actor_same_firm(c.firm_id), false)
    ) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (
      new.firm_id is distinct from old.firm_id
      or new.campaign_id is distinct from old.campaign_id
      or new.id is distinct from old.id
    ) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return new;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists mb_campaigns_write_guard on public.campaigns;
create trigger mb_campaigns_write_guard
before insert or update or delete on public.campaigns
for each row execute function public.mb_settings_write_guard();

drop trigger if exists mb_queues_write_guard on public.queues;
create trigger mb_queues_write_guard
before insert or update or delete on public.queues
for each row execute function public.mb_settings_write_guard();

drop trigger if exists mb_contacts_write_guard on public.contacts;
create trigger mb_contacts_write_guard
before insert or update or delete on public.contacts
for each row execute function public.mb_settings_write_guard();

create or replace function public.mb_chat_member_visible(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(mb_private.actor_is_super(), false)
    or p_user = mb_private.actor_id()
    or coalesce(mb_private.actor_is_firm_admin((select g.firm_id from public.chat_groups g where g.id = p_group)), false)
    or exists (
      select 1 from public.chat_group_members m
      where m.group_id = p_group and m.user_id = mb_private.actor_id()
    );
$$;

create or replace function public.mb_chat_member_in_firm(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(mb_private.actor_is_super(), false)
    or coalesce(mb_private.actor_is_firm_admin((select g.firm_id from public.chat_groups g where g.id = p_group)), false)
    or (
      exists (
        select 1 from public.chat_groups g
        where g.id = p_group
          and g.slug = 'firm_wide'
          and coalesce(mb_private.actor_same_firm(g.firm_id), false)
      )
      and coalesce(mb_private.actor_same_firm((select u.firm_id from public.users u where u.id = p_user)), false)
    );
$$;

create or replace function public.mb_chat_group_visible(p_id uuid, p_firm uuid, p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.mb_same_firm(p_firm), false)
    and (
      coalesce(mb_private.actor_is_firm_admin(p_firm), false)
      or coalesce(p_slug, '') = 'firm_wide'
      or exists (
        select 1 from public.chat_group_members m
        where m.group_id = p_id and m.user_id = mb_private.actor_id()
      )
    );
$$;

create or replace function public.mb_chat_message_visible(p_firm uuid, p_group uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(mb_private.actor_is_super(), false)
    or coalesce(mb_private.actor_is_firm_admin(p_firm), false)
    or exists (
      select 1 from public.chat_group_members m
      where m.group_id = p_group and m.user_id = mb_private.actor_id()
    );
$$;

create or replace function public.mb_chat_message_send(p_firm uuid, p_group uuid, p_sender uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(mb_private.actor_is_firm_admin(p_firm), false)
    or (
      exists (
        select 1 from public.chat_group_members m
        where m.group_id = p_group and m.user_id = mb_private.actor_id()
      )
      and (p_sender is null or p_sender = mb_private.actor_id())
    );
$$;

revoke all on function public.mb_chat_member_visible(uuid, uuid) from public;
revoke all on function public.mb_chat_group_visible(uuid, uuid, text) from public;
revoke all on function public.mb_chat_message_visible(uuid, uuid) from public;
revoke all on function public.mb_chat_message_send(uuid, uuid, uuid) from public;
grant execute on function public.mb_chat_member_visible(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.mb_chat_member_in_firm(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.mb_chat_group_visible(uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.mb_chat_message_visible(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.mb_chat_message_send(uuid, uuid, uuid) to anon, authenticated, service_role;

drop policy if exists mb_scope_all on public.chat_group_members;
drop policy if exists mb_chat_members_read on public.chat_group_members;
drop policy if exists mb_chat_members_insert on public.chat_group_members;
drop policy if exists mb_chat_members_update on public.chat_group_members;
drop policy if exists mb_chat_members_delete on public.chat_group_members;

create policy mb_chat_members_read on public.chat_group_members
  for select
  using (public.mb_chat_member_visible(group_id, user_id));

create policy mb_chat_members_insert on public.chat_group_members
  for insert
  with check (public.mb_chat_member_in_firm(group_id, user_id));

create policy mb_chat_members_update on public.chat_group_members
  for update
  using (public.mb_chat_member_in_firm(group_id, user_id))
  with check (public.mb_chat_member_in_firm(group_id, user_id));

create policy mb_chat_members_delete on public.chat_group_members
  for delete
  using (
    coalesce(mb_private.actor_is_super(), false)
    or coalesce(mb_private.actor_is_firm_admin((select g.firm_id from public.chat_groups g where g.id = group_id)), false)
  );

drop policy if exists mb_scope_all on public.chat_groups;
drop policy if exists mb_chat_groups_read on public.chat_groups;
drop policy if exists mb_chat_groups_insert on public.chat_groups;
drop policy if exists mb_chat_groups_update on public.chat_groups;
drop policy if exists mb_chat_groups_delete on public.chat_groups;

create policy mb_chat_groups_read on public.chat_groups
  for select
  using (public.mb_chat_group_visible(id, firm_id, slug));

create policy mb_chat_groups_insert on public.chat_groups
  for insert
  with check (
    coalesce(public.mb_same_firm(firm_id), false)
    and (
      coalesce(mb_private.actor_is_firm_admin(firm_id), false)
      or slug = 'firm_wide'
    )
  );

create policy mb_chat_groups_update on public.chat_groups
  for update
  using (coalesce(mb_private.actor_is_firm_admin(firm_id), false))
  with check (coalesce(mb_private.actor_is_firm_admin(firm_id), false));

create policy mb_chat_groups_delete on public.chat_groups
  for delete
  using (coalesce(mb_private.actor_is_firm_admin(firm_id), false));

drop policy if exists mb_scope_all on public.chat_messages;
drop policy if exists mb_chat_messages_read on public.chat_messages;
drop policy if exists mb_chat_messages_insert on public.chat_messages;
drop policy if exists mb_chat_messages_update on public.chat_messages;
drop policy if exists mb_chat_messages_delete on public.chat_messages;

create policy mb_chat_messages_read on public.chat_messages
  for select
  using (public.mb_chat_message_visible(firm_id, group_id));

create policy mb_chat_messages_insert on public.chat_messages
  for insert
  with check (public.mb_chat_message_send(firm_id, group_id, sender_id));

create policy mb_chat_messages_update on public.chat_messages
  for update
  using (public.mb_chat_message_send(firm_id, group_id, sender_id))
  with check (public.mb_chat_message_send(firm_id, group_id, sender_id));

create policy mb_chat_messages_delete on public.chat_messages
  for delete
  using (coalesce(mb_private.actor_is_firm_admin(firm_id), false));
