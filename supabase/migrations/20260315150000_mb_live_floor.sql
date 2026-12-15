-- Canlı zemin: admin özet / canlı ekran için tek paket (N REST yerine 1 RPC).
create or replace function public.mb_live_floor(
  p_firm uuid,
  p_offline boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_sessions jsonb := '[]'::jsonb;
  v_camps jsonb := '[]'::jsonb;
  v_queues jsonb := '[]'::jsonb;
  v_ringing integer := 0;
  v_counts jsonb;
  v_pool jsonb := '[]'::jsonb;
begin
  if p_firm is null or not public.mb_same_firm(p_firm) then
    return null;
  end if;

  select coalesce(jsonb_agg(row_to_json(s)::jsonb order by s.agent_name asc), '[]'::jsonb)
    into v_sessions
  from (
    select
      agent_id,
      agent_name,
      status,
      break_code,
      break_start,
      login_at,
      campaign_id,
      queue_id,
      firm_id,
      current_contact_id,
      current_contact_name,
      current_contact_phone,
      call_started_at,
      call_start,
      updated_at,
      last_seen,
      telnyx_call_control_id
    from public.agent_sessions
    where firm_id = p_firm
      and (
        coalesce(p_offline, false)
        or (
          status in ('on_call', 'calling', 'ready', 'wrapping', 'break', 'online')
          -- Zombie oturumları (günlerce on_call) canlıya sokma; nabız gecikmesine 20dk pay.
          and coalesce(last_seen, updated_at) >= now() - interval '20 minutes'
        )
      )
  ) s;

  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name asc), '[]'::jsonb)
    into v_camps
  from public.campaigns c
  where c.firm_id = p_firm
    and (
      c.status = 'active'
      or c.id in (
        select distinct x.campaign_id
        from public.agent_sessions x
        where x.firm_id = p_firm and x.campaign_id is not null
      )
    );

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'name', q.name,
      'campaign_id', q.campaign_id
    ) order by q.name asc), '[]'::jsonb)
    into v_queues
  from (
    select id, name, campaign_id
    from public.queues
    where firm_id = p_firm
    order by name asc
    limit 2000
  ) q;

  select count(*)::integer
    into v_ringing
  from public.contacts c
  where c.firm_id = p_firm
    and c.status = 'calling'
    and c.last_called_at is not null
    and c.last_called_at >= now() - interval '3 minutes';

  v_counts := public.mb_camp_counts(p_firm);
  if v_counts is not null and jsonb_typeof(v_counts->'camps') = 'array' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'left', coalesce((x.elem->>'left')::integer, 0)
      ) order by c.name asc), '[]'::jsonb)
      into v_pool
    from public.campaigns c
    join lateral jsonb_array_elements(v_counts->'camps') x(elem)
      on (x.elem->>'id')::uuid = c.id
    where c.firm_id = p_firm
      and c.status = 'active'
      and coalesce((x.elem->>'left')::integer, 0) > 0;
  end if;

  return jsonb_build_object(
    'sessions', v_sessions,
    'camps', v_camps,
    'queues', v_queues,
    'ringing', v_ringing,
    'pool', coalesce(v_pool, '[]'::jsonb),
    'at', to_jsonb(now())
  );
end;
$$;

revoke all on function public.mb_live_floor(uuid, boolean) from public;
grant execute on function public.mb_live_floor(uuid, boolean) to anon, authenticated, service_role;
