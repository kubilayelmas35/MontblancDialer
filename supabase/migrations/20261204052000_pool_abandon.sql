-- When no dialer tab has been seen for 12 seconds, close that firm's pool.
-- Waiting humans are stuck. Numbers still ringing are no_answer.
-- The edge function hangs the Asterisk channels up after this returns.

create or replace function public.mb_pool_abandon()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_firm uuid;
  v_leg uuid;
  v_contact uuid;
  v_camp uuid;
  v_phone text;
  v_channel text;
  v_started timestamptz;
  v_status text;
  v_wrote boolean;
  v_hangup jsonb := '[]'::jsonb;
  v_stuck int := 0;
  v_miss int := 0;
begin
  for v_firm in
    select distinct l.firm_id
    from public.amd_legs l
    where l.pool
      and l.status in ('queued', 'ringing', 'human', 'bridged')
      and not exists (
        select 1 from public.pool_seats s
        where s.firm_id = l.firm_id
          and s.last_seen > now() - interval '12 seconds'
      )
  loop
    if not pg_try_advisory_xact_lock(714202, hashtext(v_firm::text)) then
      continue;
    end if;
    if exists (
      select 1 from public.pool_seats s
      where s.firm_id = v_firm
        and s.last_seen > now() - interval '12 seconds'
    ) then
      continue;
    end if;

    for v_leg, v_contact, v_camp, v_phone, v_channel, v_started, v_status in
      select l.id, l.contact_id, l.campaign_id, l.dest, l.asterisk_channel, l.created_at, l.status
      from public.amd_legs l
      where l.firm_id = v_firm
        and l.pool
        and l.status in ('queued', 'ringing', 'human', 'bridged')
      for update skip locked
    loop
      if exists (
        select 1 from public.pool_seats s
        where s.firm_id = v_firm
          and s.last_seen > now() - interval '12 seconds'
      ) then
        exit;
      end if;
      v_wrote := false;
      if v_status in ('human', 'bridged') then
        update public.amd_legs
        set status = 'stuck', logged = true, agent_id = null
        where id = v_leg and logged = false and status in ('human', 'bridged');
        v_wrote := found;
        if v_wrote then
          perform public.mb_pool_release(v_contact, 'stuck', v_firm, v_camp, v_phone, v_started);
          v_stuck := v_stuck + 1;
        end if;
      else
        update public.amd_legs
        set status = 'no_answer', logged = true, agent_id = null
        where id = v_leg and logged = false and status in ('queued', 'ringing');
        v_wrote := found;
        if v_wrote then
          perform public.mb_pool_release(v_contact, 'no_answer', v_firm, v_camp, v_phone, v_started);
          v_miss := v_miss + 1;
        end if;
      end if;
      if v_wrote and v_channel is not null and v_channel <> '' then
        v_hangup := v_hangup || jsonb_build_array(jsonb_build_object(
          'firm_id', v_firm,
          'channel', v_channel
        ));
      end if;
    end loop;
  end loop;

  return jsonb_build_object('hangup', v_hangup, 'stuck', v_stuck, 'miss', v_miss);
end;
$$;

revoke all on function public.mb_pool_abandon() from public, anon, authenticated;
grant execute on function public.mb_pool_abandon() to service_role;
