-- Kampanya arama sirasi. Ayar yoksa posta kodu, artan.
-- dial_order: plz | name | phone | mix. dial_dir: asc | desc | mix.
-- Karisik ayni posta kodunu veya ayni bas harfi bitirir. Grup sirasi sabittir.

create or replace function public.mb_dial_order(settings jsonb)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $fn$
  select case
    when coalesce(settings->>'dial_order', 'plz') in ('plz', 'name', 'phone', 'mix')
      then coalesce(settings->>'dial_order', 'plz')
    else 'plz'
  end
$fn$;

create or replace function public.mb_dial_dir(settings jsonb)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $fn$
  select case
    when public.mb_dial_order(settings) = 'mix' then 'mix'
    when public.mb_dial_order(settings) = 'phone' and coalesce(settings->>'dial_dir', 'asc') = 'mix' then 'asc'
    when coalesce(settings->>'dial_dir', 'asc') in ('asc', 'desc', 'mix') then coalesce(settings->>'dial_dir', 'asc')
    else 'asc'
  end
$fn$;

create or replace function public.mb_dial_group(settings jsonb, p_plz text, p_last text, p_first text, p_phone text, p_id uuid)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $fn$
  select case public.mb_dial_order(settings)
    when 'mix' then p_id::text
    when 'name' then upper(left(btrim(coalesce(nullif(btrim(p_last), ''), nullif(btrim(p_first), ''), '')), 1))
    when 'phone' then regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
    else nullif(btrim(coalesce(p_plz, '')), '')
  end
$fn$;

create or replace function public.mb_dial_bucket(p_camp uuid, settings jsonb, p_plz text, p_last text, p_first text, p_phone text, p_id uuid)
returns integer
language sql
stable
set search_path to 'public', 'pg_temp'
as $fn$
  select case
    when public.mb_dial_dir(settings) = 'mix' then hashtext(
      p_camp::text || '|' || coalesce(nullif(public.mb_dial_group(settings, p_plz, p_last, p_first, p_phone, p_id), ''), '#')
    )
    else 0
  end
$fn$;

create or replace function public.mb_dial_key(settings jsonb, p_plz text, p_last text, p_first text, p_phone text)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $fn$
  select case public.mb_dial_order(settings)
    when 'name' then nullif(lower(btrim(coalesce(p_last, '')) || ' ' || btrim(coalesce(p_first, ''))), '')
    when 'phone' then nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '')
    when 'mix' then null
    else nullif(lpad(btrim(coalesce(p_plz, '')), 10, '0'), '0000000000')
  end
$fn$;

revoke all on function public.mb_dial_order(jsonb) from public;
revoke all on function public.mb_dial_dir(jsonb) from public;
revoke all on function public.mb_dial_group(jsonb, text, text, text, text, uuid) from public;
revoke all on function public.mb_dial_bucket(uuid, jsonb, text, text, text, text, uuid) from public;
revoke all on function public.mb_dial_key(jsonb, text, text, text, text) from public;
grant execute on function public.mb_dial_order(jsonb) to anon, authenticated, service_role;
grant execute on function public.mb_dial_dir(jsonb) to anon, authenticated, service_role;
grant execute on function public.mb_dial_group(jsonb, text, text, text, text, uuid) to anon, authenticated, service_role;
grant execute on function public.mb_dial_bucket(uuid, jsonb, text, text, text, text, uuid) to anon, authenticated, service_role;
grant execute on function public.mb_dial_key(jsonb, text, text, text, text) to anon, authenticated, service_role;

create or replace function public.mb_dial_ranked(p_campaign uuid, p_queue uuid, p_limit integer, p_only_due boolean)
returns setof public.contacts
language sql
stable
security invoker
set search_path to 'public', 'pg_temp'
as $fn$
  select c.*
  from public.contacts c
  join public.campaigns camp on camp.id = c.campaign_id
  left join public.queues q on q.id = c.queue_id
  where (p_campaign is null or c.campaign_id = p_campaign)
    and (p_queue is null or c.queue_id = p_queue)
    and (
      not coalesce(p_only_due, false)
      or (
        c.phone is not null
        and length(regexp_replace(c.phone, '[^0-9]', '', 'g')) between 8 and 16
        and (q.id is null or (coalesce(q.status, 'active') = 'active' and lower(coalesce(q.name, '')) <> 'manuel'))
        and not (lower(coalesce(c.first_name, '')) in ('yeni', 'neu') and lower(coalesce(c.last_name, '')) in ('çağrı', 'cagri', 'anruf'))
        and (
          c.status = 'pending'
          or (c.status = 'callback' and (c.callback_at is null or c.callback_at <= now()))
          or (
            coalesce(camp.settings->>'recycle', '') in ('true', '1')
            and c.queue_id is not null
            and coalesce(camp.settings #>> array['queue_meta', c.queue_id::text, 'recycle'], '') in ('true', '1')
            and c.status in (select jsonb_array_elements_text(coalesce(camp.settings->'recycle_statuses', '[]'::jsonb)))
            and coalesce(c.attempt_count, 0) < least(5, greatest(1, coalesce(nullif(camp.settings->>'recycle_max', '')::int, 1)))
            and (c.last_called_at is null or c.last_called_at <= now() - make_interval(mins => least(1440, greatest(0, coalesce(nullif(camp.settings->>'recycle_delay', '')::int, 0)))))
          )
        )
      )
    )
  order by
    public.mb_dial_bucket(camp.id, camp.settings, c.plz, c.last_name, c.first_name, c.phone, c.id),
    case when public.mb_dial_dir(camp.settings) = 'desc'
      then public.mb_dial_key(camp.settings, c.plz, c.last_name, c.first_name, c.phone) end desc nulls last,
    case when public.mb_dial_dir(camp.settings) <> 'desc'
      then public.mb_dial_key(camp.settings, c.plz, c.last_name, c.first_name, c.phone) end asc nulls last,
    lower(coalesce(c.last_name, '') || ' ' || coalesce(c.first_name, '')),
    c.id
  limit least(200, greatest(1, coalesce(p_limit, 50)))
$fn$;

revoke all on function public.mb_dial_ranked(uuid, uuid, integer, boolean) from public;
grant execute on function public.mb_dial_ranked(uuid, uuid, integer, boolean) to anon, authenticated, service_role;

create or replace function public.mb_pool_plan(p_firm uuid, p_agent uuid, p_status text, p_campaigns uuid[])
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_status text := case when p_status in ('ready','calling','on_call','wrapping','break','offline') then p_status else 'offline' end;
  v_camps uuid[] := coalesce(p_campaigns, '{}'::uuid[]);
  v_leader boolean;
  v_offer jsonb := null;
  v_dial jsonb := '[]'::jsonb;
  v_deliver jsonb := '[]'::jsonb;
  v_hangup jsonb := '[]'::jsonb;
  v_wait int := 0;
  v_ring int := 0;
  v_agent uuid;
  v_camp uuid;
  v_leg uuid;
  v_ext text;
  v_channel text;
  v_token text;
  v_phone text;
  v_contact uuid;
  v_started timestamptz;
  v_target int;
  v_have int;
  v_need int;
  v_made int := 0;
  v_speed int;
  v_share int;
  v_open int;
  v_pick uuid;
  v_dest text;
  v_caller text;
  v_new uuid;
  v_new_token text;
  v_was boolean;
begin
  v_camps := (select coalesce(array_agg(distinct c.id), '{}'::uuid[]) from public.campaigns c where c.id = any (v_camps) and c.firm_id = p_firm and c.status = 'active');
  insert into public.pool_seats (agent_id, firm_id, status, campaigns, ready_since, last_seen)
  values (p_agent, p_firm, v_status, v_camps, case when v_status = 'ready' then now() else null end, now())
  on conflict (agent_id) do update set firm_id = excluded.firm_id, status = excluded.status, campaigns = excluded.campaigns, last_seen = now(),
    ready_since = case when excluded.status = 'ready' and pool_seats.status is distinct from 'ready' then now() when excluded.status = 'ready' then coalesce(pool_seats.ready_since, now()) else null end;
  v_leader := pg_try_advisory_xact_lock(714202, hashtext(p_firm::text));
  if v_leader then
    for v_leg, v_contact, v_camp, v_phone, v_channel, v_started in
      select l.id, l.contact_id, l.campaign_id, l.dest, l.asterisk_channel, l.created_at from public.amd_legs l
      where l.firm_id = p_firm and l.pool and l.status = 'ringing' and l.created_at < now() - interval '55 seconds'
    loop
      update public.amd_legs set status = 'no_answer' where id = v_leg and status = 'ringing' returning logged into v_was;
      if found then
        if not v_was then
          update public.amd_legs set logged = true where id = v_leg;
          perform public.mb_pool_release(v_contact, 'no_answer', p_firm, v_camp, v_phone, v_started);
        end if;
        if v_channel is not null and v_channel <> '' then v_hangup := v_hangup || jsonb_build_array(jsonb_build_object('id', v_leg, 'channel', v_channel)); end if;
      end if;
    end loop;
    for v_leg, v_contact, v_camp, v_phone, v_channel, v_started in
      select l.id, l.contact_id, l.campaign_id, l.dest, l.asterisk_channel, l.created_at from public.amd_legs l
      where l.firm_id = p_firm and l.pool and l.status = 'human' and coalesce(l.human_at, l.created_at) < now() - interval '90 seconds'
    loop
      update public.amd_legs set status = 'stuck', agent_id = null where id = v_leg and status = 'human' returning logged into v_was;
      if found then
        if not v_was then
          update public.amd_legs set logged = true where id = v_leg;
          perform public.mb_pool_release(v_contact, 'stuck', p_firm, v_camp, v_phone, v_started);
        end if;
        if v_channel is not null and v_channel <> '' then v_hangup := v_hangup || jsonb_build_array(jsonb_build_object('id', v_leg, 'channel', v_channel)); end if;
      end if;
    end loop;
    for v_leg, v_contact, v_camp, v_phone, v_started in
      select l.id, l.contact_id, l.campaign_id, l.dest, l.created_at from public.amd_legs l
      where l.firm_id = p_firm and l.pool and l.status = 'queued' and l.created_at < now() - interval '30 seconds'
    loop
      update public.amd_legs set status = 'no_answer' where id = v_leg and status = 'queued' returning logged into v_was;
      if found and not v_was then
        update public.amd_legs set logged = true where id = v_leg;
        perform public.mb_pool_release(v_contact, 'no_answer', p_firm, v_camp, v_phone, v_started);
      end if;
    end loop;
    update public.amd_legs l set status = 'done'
    where l.firm_id = p_firm and l.pool and l.status = 'bridged' and l.bridged_at < now() - interval '3 hours';
    drop table if exists pg_temp.mb_free;
    create temporary table mb_free on commit drop as
    select s.agent_id, s.campaigns, s.ready_since, u.extension
    from public.pool_seats s join public.user_sip u on u.user_id = s.agent_id
    where s.firm_id = p_firm and s.status = 'ready' and s.last_seen > now() - interval '12 seconds' and cardinality(s.campaigns) > 0 and u.extension ~ '^[0-9]{3,6}$'
      and (s.snooze_until is null or s.snooze_until <= now())
      and not exists (select 1 from public.amd_legs b where b.agent_id = s.agent_id and b.pool and b.status = 'bridged' and b.bridged_at > now() - interval '40 seconds')
      and not exists (select 1 from public.wiedervorlage w where w.agent_id = s.agent_id and w.durum = 'bekliyor' and w.termin_zaman <= now());
    drop table if exists pg_temp.mb_staff;
    create temporary table mb_staff on commit drop as
    select x.camp, (select count(*) from pg_temp.mb_free f where x.camp = any (f.campaigns)) as n
    from (select distinct unnest(f.campaigns) as camp from pg_temp.mb_free f) x;
    for v_camp in
      select x.camp from (select distinct unnest(f.campaigns) as camp from pg_temp.mb_free f) x
      join (select l.campaign_id, count(*) as n from public.amd_legs l where l.firm_id = p_firm and l.pool and l.status = 'human' group by l.campaign_id) h on h.campaign_id = x.camp
      order by (select count(*) from pg_temp.mb_free f where x.camp = any (f.campaigns)), h.n desc, x.camp
    loop
      for v_leg, v_channel, v_token in
        select l.id, l.asterisk_channel, l.token from public.amd_legs l
        where l.firm_id = p_firm and l.pool and l.status = 'human' and l.campaign_id = v_camp
          and (l.agent_id is null or not exists (select 1 from pg_temp.mb_free f where f.agent_id = l.agent_id))
        order by coalesce(l.human_at, l.created_at), l.id
      loop
        v_agent := null; v_ext := null;
        select f.agent_id, f.extension into v_agent, v_ext from pg_temp.mb_free f
        where v_camp = any (f.campaigns) and (
          cardinality(f.campaigns) = 1
          or not exists (
            select 1 from public.amd_legs other join pg_temp.mb_staff st on st.camp = other.campaign_id
            where other.firm_id = p_firm and other.pool and other.status = 'human' and other.campaign_id = any (f.campaigns) and other.campaign_id <> v_camp
              and st.n < (select s2.n from pg_temp.mb_staff s2 where s2.camp = v_camp)
          )
        )
        order by (cardinality(f.campaigns) = 1) desc, f.ready_since nulls last, f.agent_id limit 1;
        if v_agent is null then continue; end if;
        update public.amd_legs set agent_id = v_agent where id = v_leg and status = 'human';
        delete from pg_temp.mb_free where agent_id = v_agent;
        if v_channel is not null and v_channel <> '' and v_ext is not null then
          v_deliver := v_deliver || jsonb_build_array(jsonb_build_object('id', v_leg, 'channel', v_channel, 'extension', v_ext, 'token', v_token, 'agent_id', v_agent));
        end if;
      end loop;
    end loop;
    for v_leg, v_channel, v_token, v_agent, v_ext in
      select l.id, l.asterisk_channel, l.token, l.agent_id, u.extension
      from public.amd_legs l
      join public.user_sip u on u.user_id = l.agent_id
      join public.pool_seats s on s.agent_id = l.agent_id
      where l.firm_id = p_firm and l.pool and l.status = 'human' and l.agent_id is not null and l.asterisk_channel is not null and l.asterisk_channel <> ''
        and s.status = 'ready' and s.last_seen > now() - interval '12 seconds'
        and not exists (select 1 from public.wiedervorlage w where w.agent_id = l.agent_id and w.durum = 'bekliyor' and w.termin_zaman <= now())
        and not exists (select 1 from jsonb_array_elements(v_deliver) d where d->>'id' = l.id::text)
    loop
      v_deliver := v_deliver || jsonb_build_array(jsonb_build_object('id', v_leg, 'channel', v_channel, 'extension', v_ext, 'token', v_token, 'agent_id', v_agent));
    end loop;
    for v_camp in select distinct unnest(f.campaigns) from pg_temp.mb_free f loop
      if exists (select 1 from public.amd_legs l where l.firm_id = p_firm and l.pool and l.status = 'human' and l.campaign_id = v_camp) then continue; end if;
      select least(10, greatest(1, coalesce(c.dial_speed, 1))), nullif(c.telnyx_did, '') into v_speed, v_caller from public.campaigns c where c.id = v_camp;
      v_target := 0;
      for v_open in select greatest(1, cardinality(f.campaigns)) from pg_temp.mb_free f where v_camp = any (f.campaigns) loop
        v_share := greatest(1, floor(v_speed::numeric / v_open)::int);
        v_target := v_target + v_share;
      end loop;
      select count(*) into v_have from public.amd_legs l where l.firm_id = p_firm and l.pool and l.campaign_id = v_camp and l.status in ('queued','ringing');
      v_need := greatest(0, v_target - v_have);
      while v_need > 0 and v_made < 8 loop
        v_pick := null; v_dest := null;
        with cand as (
          select c.id, c.phone from public.contacts c
          join public.campaigns camp on camp.id = c.campaign_id
          left join public.queues q on q.id = c.queue_id
          where c.firm_id = p_firm and c.campaign_id = v_camp and camp.status = 'active' and c.phone is not null
            and length(regexp_replace(c.phone, '[^0-9]', '', 'g')) between 8 and 16
            and (q.id is null or (coalesce(q.status, 'active') = 'active' and lower(coalesce(q.name, '')) <> 'manuel'))
            and not exists (select 1 from public.amd_legs l where l.contact_id = c.id and l.status in ('queued','ringing','human','bridged'))
            and not exists (select 1 from public.firm_dnc d where d.firm_id = c.firm_id and right(regexp_replace(d.phone, '[^0-9]', '', 'g'), 10) = right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10))
            and not (lower(coalesce(c.first_name, '')) in ('yeni','neu') and lower(coalesce(c.last_name, '')) in ('çağrı','cagri','anruf'))
            and (c.status = 'pending' or (c.status = 'callback' and (c.callback_at is null or c.callback_at <= now()))
              or (coalesce(camp.settings->>'recycle','') in ('true','1') and c.queue_id is not null and coalesce(camp.settings #>> array['queue_meta', c.queue_id::text, 'recycle'],'') in ('true','1')
                and c.status in (select jsonb_array_elements_text(coalesce(camp.settings->'recycle_statuses','[]'::jsonb)))
                and coalesce(c.attempt_count,0) < least(5, greatest(1, coalesce(nullif(camp.settings->>'recycle_max','')::int, 1)))
                and (c.last_called_at is null or c.last_called_at <= now() - make_interval(mins => least(1440, greatest(0, coalesce(nullif(camp.settings->>'recycle_delay','')::int, 0)))))))
          order by
            public.mb_dial_bucket(camp.id, camp.settings, c.plz, c.last_name, c.first_name, c.phone, c.id),
            case when public.mb_dial_dir(camp.settings) = 'desc'
              then public.mb_dial_key(camp.settings, c.plz, c.last_name, c.first_name, c.phone) end desc nulls last,
            case when public.mb_dial_dir(camp.settings) <> 'desc'
              then public.mb_dial_key(camp.settings, c.plz, c.last_name, c.first_name, c.phone) end asc nulls last,
            lower(coalesce(c.last_name, '') || ' ' || coalesce(c.first_name, '')),
            c.id
          limit 1 for update of c skip locked
        )
        update public.contacts c set status = 'calling', locked_by = null, locked_at = now(), last_called_at = now()
        where c.id = (select id from cand) returning c.id, regexp_replace(c.phone, '[^0-9]', '', 'g') into v_pick, v_dest;
        exit when v_pick is null or v_dest is null or length(v_dest) < 8;
        v_new := gen_random_uuid();
        v_new_token := replace(gen_random_uuid()::text, '-', '');
        insert into public.amd_legs (id, firm_id, campaign_id, contact_id, dest, token, status, pool, logged, created_at)
        values (v_new, p_firm, v_camp, v_pick, v_dest, v_new_token, 'queued', true, false, now());
        v_dial := v_dial || jsonb_build_array(jsonb_build_object('id', v_new, 'token', v_new_token, 'dest', v_dest, 'caller', coalesce(v_caller,''), 'campaign_id', v_camp, 'contact_id', v_pick));
        v_need := v_need - 1; v_made := v_made + 1;
      end loop;
    end loop;

  end if;
  select count(*) into v_wait from public.amd_legs l where l.firm_id = p_firm and l.pool and l.status = 'human';
  select count(*) into v_ring from public.amd_legs l where l.firm_id = p_firm and l.pool and l.status in ('queued','ringing');
  select jsonb_build_object('id', l.id, 'token', l.token, 'dest', l.dest, 'campaign_id', l.campaign_id, 'contact', to_jsonb(c))
  into v_offer from public.amd_legs l left join public.contacts c on c.id = l.contact_id
  where l.firm_id = p_firm and l.pool and l.agent_id = p_agent and l.status in ('human','bridged')
  order by coalesce(l.human_at, l.created_at) limit 1;
  return jsonb_build_object('leader', v_leader, 'dial', v_dial, 'deliver', v_deliver, 'hangup', v_hangup, 'offer', v_offer, 'waiting', v_wait, 'ringing', v_ring);
end;
$function$;

