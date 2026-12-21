-- Kısa görüşme biter bitmez koltuk hâlâ eski 'hazır' nabzıyla boş görünüyordu; 0,3 sn sonra yeni çağrı
-- verilip 'meşgul' reddediliyordu. Son nabızdan sonra bu temsilciye bağlanmış bir görüşme varsa
-- o nabız bayattır: yeni nabız gelene kadar çağrı verilmez. Gerçek uygulama görüşme başında ve
-- bitişinde hemen nabız atar, yani hazır temsilci beklemez.

CREATE OR REPLACE FUNCTION public.mb_pool_plan(p_firm uuid, p_agent uuid, p_status text, p_campaigns uuid[], p_keep_seat boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET lock_timeout TO '1500ms'
 SET statement_timeout TO '4s'
AS $function$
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
  v_human_first boolean := true;
  v_settings jsonb;
  v_order text;
  v_dir text;
  v_dnc text[] := '{}'::text[];
  v_busy text[] := '{}'::text[];
  v_recycle boolean := false;
  v_recycle_max int := 1;
  v_recycle_delay int := 0;
  v_recycle_set text[] := '{}'::text[];
  v_batch int := 0;
  v_got int := 0;
  v_stop boolean := false;
  v_ids uuid[] := '{}'::uuid[];
  v_beat timestamptz := clock_timestamp();
begin
  select coalesce(f.settings #>> '{ai,human_first}', '1') not in ('0', 'false')
    into v_human_first
  from public.firms f
  where f.id = p_firm;
  v_human_first := coalesce(v_human_first, true);
  v_camps := (select coalesce(array_agg(distinct c.id order by c.id), '{}'::uuid[]) from public.campaigns c where c.id = any (v_camps) and c.firm_id = p_firm and c.status = 'active');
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
      where l.firm_id = p_firm and l.pool and l.status = 'human'
        and coalesce(l.human_at, l.created_at) < now() - interval '90 seconds'
        and (
          coalesce(l.human_at, l.created_at) < now() - interval '4 minutes'
          or not exists (
            select 1 from public.pool_seats s
            where s.firm_id = p_firm
              and s.last_seen > now() - interval '90 seconds'
              and s.status in ('ready', 'calling', 'on_call', 'wrapping')
              and l.campaign_id = any (s.campaigns)
          )
        )
    loop
      update public.amd_legs set status = 'stuck', agent_id = null, deliver_at = null where id = v_leg and status = 'human' returning logged into v_was;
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
    with stuck as (
      select c.id
      from public.contacts c
      where c.firm_id = p_firm
        and c.status = 'calling'
        and c.locked_by is null
        and c.locked_at < now() - interval '45 seconds'
        and not exists (
          select 1 from public.amd_legs l
          where l.contact_id = c.id
            and l.status in ('queued', 'ringing', 'human', 'bridged')
        )
      order by c.locked_at
      limit 30
    )
    update public.contacts c
    set status = 'pending', locked_by = null, locked_at = null
    from stuck
    where c.id = stuck.id and c.status = 'calling';
    drop table if exists pg_temp.mb_free;
    create temporary table mb_free on commit drop as
    select s.agent_id, s.campaigns, s.ready_since, u.extension
    from public.pool_seats s join public.user_sip u on u.user_id = s.agent_id
    where s.firm_id = p_firm and s.status in ('ready', 'calling') and s.last_seen > now() - interval '60 seconds' and cardinality(s.campaigns) > 0 and u.extension ~ '^[0-9]{3,6}$'
      and (s.snooze_until is null or s.snooze_until <= now())
      and not exists (
        select 1 from public.amd_legs b
        where b.agent_id = s.agent_id and b.pool
          and (
            (b.status = 'bridged' and b.bridged_at > now() - interval '40 seconds')
            or (b.status = 'human' and b.deliver_at > now() - interval '4 seconds')
            or (b.bridged_at > s.last_seen and b.bridged_at > now() - interval '2 minutes')
          )
      )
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
          and (
            l.agent_id is null
            or (
              (l.deliver_at is null or l.deliver_at < now() - interval '4 seconds')
              and not exists (select 1 from pg_temp.mb_free f where f.agent_id = l.agent_id)
            )
          )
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
          and (
            not v_human_first
            or f.extension !~ '^8'
            or not exists (
              select 1 from pg_temp.mb_free h
              where v_camp = any (h.campaigns) and h.extension !~ '^8'
            )
          )
          and not exists (
            select 1 from public.amd_legs held
            where held.agent_id = f.agent_id and held.pool and held.status = 'human' and held.id <> v_leg
          )
        order by (f.extension ~ '^8'), (cardinality(f.campaigns) = 1) desc, f.ready_since nulls last, f.agent_id limit 1;
        if v_agent is null then continue; end if;
        update public.amd_legs set agent_id = v_agent, deliver_at = now() where id = v_leg and status = 'human';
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
        and (l.deliver_at is null or l.deliver_at < now() - interval '4 seconds')
        and s.status in ('ready', 'calling') and s.last_seen > now() - interval '60 seconds'
        and not exists (select 1 from public.wiedervorlage w where w.agent_id = l.agent_id and w.durum = 'bekliyor' and w.termin_zaman <= now())
        and not exists (
          select 1 from public.amd_legs r
          where r.agent_id = l.agent_id and r.pool and r.id <> l.id
            and r.bridged_at > s.last_seen and r.bridged_at > now() - interval '2 minutes'
        )
        and not exists (select 1 from jsonb_array_elements(v_deliver) d where d->>'id' = l.id::text)
    loop
      update public.amd_legs set deliver_at = now() where id = v_leg and status = 'human';
      v_deliver := v_deliver || jsonb_build_array(jsonb_build_object('id', v_leg, 'channel', v_channel, 'extension', v_ext, 'token', v_token, 'agent_id', v_agent));
    end loop;
    select coalesce(array_agg(distinct t), '{}') into v_busy from (
      select right(regexp_replace(coalesce(dest, ''), '\D', '', 'g'), 10) as t
      from public.amd_legs
      where firm_id = p_firm and status in ('queued', 'ringing', 'human', 'bridged')
      union
      select right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10)
      from public.contacts
      where firm_id = p_firm and status = 'calling' and locked_at > now() - interval '3 minutes'
      union
      select right(regexp_replace(coalesce(telefonnummer, ''), '\D', '', 'g'), 10)
      from public.appointments
      where firm_id = p_firm and form_ek->>'callin_state' = 'dialing'
        and coalesce(form_ek->>'callin_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
        and (form_ek->>'callin_at')::timestamptz > now() - interval '45 minutes'
    ) s where length(s.t) >= 8;
    select coalesce(array_agg(distinct right(regexp_replace(d.phone, '\D', '', 'g'), 10)), '{}') into v_dnc
    from public.firm_dnc d
    where d.firm_id = p_firm and length(regexp_replace(d.phone, '\D', '', 'g')) >= 8;
    for v_camp in select distinct unnest(f.campaigns) from pg_temp.mb_free f loop
      -- Hazir koltuk human'dan fazlaysa yeni hat ac; aksi halde once human bagla.
      select count(*) into v_have
      from public.amd_legs l
      where l.firm_id = p_firm and l.pool and l.status = 'human' and l.campaign_id = v_camp
        and (
          l.agent_id is null
          or (
            (l.deliver_at is null or l.deliver_at < now() - interval '4 seconds')
            and not exists (select 1 from pg_temp.mb_free f where f.agent_id = l.agent_id)
          )
        );
      select count(*) into v_open from pg_temp.mb_free f where v_camp = any (f.campaigns);
      if coalesce(v_have,0) > 0 and coalesce(v_open,0) <= coalesce(v_have,0) then continue; end if;
      select least(10, greatest(1, coalesce(c.dial_speed, 1))), nullif(c.telnyx_did, ''), c.settings
        into v_speed, v_caller, v_settings
      from public.campaigns c where c.id = v_camp;
      v_order := public.mb_dial_order(v_settings);
      v_dir := public.mb_dial_dir(v_settings);
      v_recycle := coalesce(v_settings->>'recycle', '') in ('true', '1');
      v_recycle_max := least(5, greatest(1, coalesce(nullif(v_settings->>'recycle_max', '')::int, 1)));
      v_recycle_delay := least(1440, greatest(0, coalesce(nullif(v_settings->>'recycle_delay', '')::int, 0)));
      select coalesce(array_agg(x), '{}') into v_recycle_set
      from jsonb_array_elements_text(coalesce(v_settings->'recycle_statuses', '[]'::jsonb)) x;
      v_target := 0;
      for v_open, v_ext in
        select greatest(1, cardinality(f.campaigns)), f.extension from pg_temp.mb_free f
        where v_camp = any (f.campaigns)
          and (
            not v_human_first
            or f.extension !~ '^8'
            or not exists (
              select 1 from pg_temp.mb_free h
              where v_camp = any (h.campaigns) and h.extension !~ '^8'
            )
          )
      loop
        v_share := case when v_ext ~ '^8' then 1 else greatest(1, floor(v_speed::numeric / v_open)::int) end;
        v_target := v_target + v_share;
      end loop;
      select count(*) into v_have from public.amd_legs l where l.firm_id = p_firm and l.pool and l.campaign_id = v_camp and l.status in ('queued','ringing');
      v_need := greatest(0, v_target - v_have);
      while v_need > 0 and v_made < 8 loop
        v_got := 0;
        v_stop := false;
        v_batch := least(v_need, 8 - v_made);
        v_ids := '{}'::uuid[];
        if not v_recycle and v_order = 'plz' and v_dir = 'asc' then
          for v_pick in
            select s.id
            from (
              (
                select c.id,
                  nullif(lpad(btrim(coalesce(c.plz, '')), 10, '0'), '0000000000') as k,
                  lower(coalesce(c.last_name, '') || ' ' || coalesce(c.first_name, '')) as n
                from public.contacts c
                where c.firm_id = p_firm and c.campaign_id = v_camp and c.status = 'pending'
                  and c.phone is not null
                  and length(regexp_replace(c.phone, '[^0-9]', '', 'g')) between 8 and 16
                  and (
                    c.queue_id is null
                    or exists (
                      select 1 from public.queues q
                      where q.id = c.queue_id
                        and coalesce(q.status, 'active') = 'active'
                        and lower(coalesce(q.name, '')) <> 'manuel'
                    )
                  )
                  and not exists (select 1 from public.amd_legs l where l.contact_id = c.id and l.status in ('queued','ringing','human','bridged'))
                  and not (right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) = any (v_busy))
                  and not (right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) = any (v_dnc))
                  and not (lower(coalesce(c.first_name, '')) in ('yeni','neu') and lower(coalesce(c.last_name, '')) in ('çağrı','cagri','anruf'))
                order by 2 asc nulls last, 3, c.id
                limit v_batch
              )
              union all
              (
                select c.id,
                  nullif(lpad(btrim(coalesce(c.plz, '')), 10, '0'), '0000000000'),
                  lower(coalesce(c.last_name, '') || ' ' || coalesce(c.first_name, ''))
                from public.contacts c
                where c.firm_id = p_firm and c.campaign_id = v_camp and c.status = 'callback'
                  and (c.callback_at is null or c.callback_at <= now())
                  and c.phone is not null
                  and length(regexp_replace(c.phone, '[^0-9]', '', 'g')) between 8 and 16
                  and (
                    c.queue_id is null
                    or exists (
                      select 1 from public.queues q
                      where q.id = c.queue_id
                        and coalesce(q.status, 'active') = 'active'
                        and lower(coalesce(q.name, '')) <> 'manuel'
                    )
                  )
                  and not exists (select 1 from public.amd_legs l where l.contact_id = c.id and l.status in ('queued','ringing','human','bridged'))
                  and not (right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) = any (v_busy))
                  and not (right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) = any (v_dnc))
                  and not (lower(coalesce(c.first_name, '')) in ('yeni','neu') and lower(coalesce(c.last_name, '')) in ('çağrı','cagri','anruf'))
                order by 2 asc nulls last, 3, c.id
                limit v_batch
              )
            ) s
            order by s.k asc nulls last, s.n, s.id
            limit v_batch
          loop
            v_ids := v_ids || v_pick;
          end loop;
        else
          for v_pick in
            select c.id
            from public.contacts c
            left join public.queues q on q.id = c.queue_id
            where c.firm_id = p_firm and c.campaign_id = v_camp and c.phone is not null
              and length(regexp_replace(c.phone, '[^0-9]', '', 'g')) between 8 and 16
              and (q.id is null or (coalesce(q.status, 'active') = 'active' and lower(coalesce(q.name, '')) <> 'manuel'))
              and not exists (select 1 from public.amd_legs l where l.contact_id = c.id and l.status in ('queued','ringing','human','bridged'))
              and not (right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) = any (v_busy))
              and not (right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) = any (v_dnc))
              and not (lower(coalesce(c.first_name, '')) in ('yeni','neu') and lower(coalesce(c.last_name, '')) in ('çağrı','cagri','anruf'))
              and (c.status = 'pending' or (c.status = 'callback' and (c.callback_at is null or c.callback_at <= now()))
                or (v_recycle and c.queue_id is not null and coalesce(v_settings #>> array['queue_meta', c.queue_id::text, 'recycle'],'') in ('true','1')
                  and c.status = any (v_recycle_set)
                  and coalesce(c.attempt_count,0) < v_recycle_max
                  and (c.last_called_at is null or c.last_called_at <= now() - make_interval(mins => v_recycle_delay))))
            order by
              case when v_dir = 'mix' then hashtext(v_camp::text || '|' || coalesce(case v_order
                when 'name' then upper(left(btrim(coalesce(nullif(btrim(c.last_name), ''), nullif(btrim(c.first_name), ''), '')), 1))
                when 'phone' then regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g')
                when 'mix' then c.id::text
                else nullif(btrim(coalesce(c.plz, '')), '') end, '#')) else 0 end,
              case when v_dir = 'desc' then case v_order
                when 'name' then nullif(lower(btrim(coalesce(c.last_name, '')) || ' ' || btrim(coalesce(c.first_name, ''))), '')
                when 'phone' then nullif(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), '')
                when 'mix' then null
                else nullif(lpad(btrim(coalesce(c.plz, '')), 10, '0'), '0000000000') end end desc nulls last,
              case when v_dir <> 'desc' then case v_order
                when 'name' then nullif(lower(btrim(coalesce(c.last_name, '')) || ' ' || btrim(coalesce(c.first_name, ''))), '')
                when 'phone' then nullif(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), '')
                when 'mix' then null
                else nullif(lpad(btrim(coalesce(c.plz, '')), 10, '0'), '0000000000') end end asc nulls last,
              lower(coalesce(c.last_name, '') || ' ' || coalesce(c.first_name, '')),
              c.id
            limit v_batch
          loop
            v_ids := v_ids || v_pick;
          end loop;
        end if;
        for v_pick, v_dest in
          select c.id, regexp_replace(c.phone, '[^0-9]', '', 'g')
          from unnest(v_ids) with ordinality as u(id, ord)
          join public.contacts c on c.id = u.id
          order by u.ord
          for update of c skip locked
        loop
          if v_dest is null or length(v_dest) < 8 then
            v_stop := true;
            exit;
          end if;
          if right(v_dest, 10) = any (v_busy) then
            continue;
          end if;
          update public.contacts c set status = 'calling', locked_by = null, locked_at = now(), last_called_at = now()
          where c.id = v_pick
            and (
              c.status = 'pending'
              or (c.status = 'callback' and (c.callback_at is null or c.callback_at <= now()))
              or (v_recycle and c.queue_id is not null and coalesce(v_settings #>> array['queue_meta', c.queue_id::text, 'recycle'],'') in ('true','1')
                and c.status = any (v_recycle_set)
                and coalesce(c.attempt_count,0) < v_recycle_max
                and (c.last_called_at is null or c.last_called_at <= now() - make_interval(mins => v_recycle_delay)))
            );
          if not found then
            continue;
          end if;
          v_new := gen_random_uuid();
          v_new_token := replace(gen_random_uuid()::text, '-', '');
          insert into public.amd_legs (id, firm_id, campaign_id, contact_id, dest, token, status, pool, logged, created_at)
          values (v_new, p_firm, v_camp, v_pick, v_dest, v_new_token, 'queued', true, false, now());
          v_dial := v_dial || jsonb_build_array(jsonb_build_object('id', v_new, 'token', v_new_token, 'dest', v_dest, 'caller', coalesce(v_caller,''), 'campaign_id', v_camp, 'contact_id', v_pick));
          v_busy := v_busy || right(v_dest, 10);
          v_need := v_need - 1;
          v_made := v_made + 1;
          v_got := v_got + 1;
        end loop;
        exit when v_stop or v_got = 0;
      end loop;
    end loop;

  end if;
  select count(*) into v_wait from public.amd_legs l where l.firm_id = p_firm and l.pool and l.status = 'human';
  select count(*) into v_ring from public.amd_legs l where l.firm_id = p_firm and l.pool and l.status in ('queued','ringing');
  select jsonb_build_object('id', l.id, 'token', l.token, 'dest', l.dest, 'campaign_id', l.campaign_id, 'human_at', l.human_at, 'bridged_at', l.bridged_at, 'contact', to_jsonb(c))
  into v_offer from public.amd_legs l left join public.contacts c on c.id = l.contact_id
  where l.firm_id = p_firm and l.pool and l.agent_id = p_agent and l.status in ('human','bridged')
  order by coalesce(l.human_at, l.created_at) limit 1;
  if not coalesce(p_keep_seat, false) then
    insert into public.pool_seats (agent_id, firm_id, status, campaigns, ready_since, last_seen)
    values (p_agent, p_firm, v_status, v_camps, case when v_status = 'ready' then now() else null end, now())
    on conflict (agent_id) do update set firm_id = excluded.firm_id, status = excluded.status, campaigns = excluded.campaigns, last_seen = now(),
      ready_since = case when excluded.status = 'ready' and pool_seats.status is distinct from 'ready' then now() when excluded.status = 'ready' then coalesce(pool_seats.ready_since, now()) else null end
    where pool_seats.last_seen <= v_beat;
  end if;
  return jsonb_build_object('leader', v_leader, 'dial', v_dial, 'deliver', v_deliver, 'hangup', v_hangup, 'offer', v_offer, 'waiting', v_wait, 'ringing', v_ring);
end;
$function$;
