-- Kalan veri sayimi her kisi satirina kampanya ayarini yeniden takiyordu.
-- Anon oturumu 3 saniyede kesiyor; yonetici ekrani 15 saniyede bir bunu soruyordu.

create or replace function public.mb_camp_counts(p_firm uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with camp as materialized (
    select
      id,
      coalesce(settings->>'recycle_configured', '') in ('true', '1')
        and coalesce(settings->>'recycle', '') in ('true', '1') as rec_on,
      coalesce(settings->'queue_meta', '{}'::jsonb) as queue_meta,
      case
        when coalesce(settings->>'recycle_max', '') ~ '^[0-9]+$'
          then least(5, greatest(1, (settings->>'recycle_max')::integer))
        else 1
      end as rec_max,
      case
        when coalesce(settings->>'recycle_delay', '') ~ '^[0-9]+$'
          then least(1440, greatest(0, (settings->>'recycle_delay')::integer))
        else 0
      end as rec_delay,
      coalesce(settings->'recycle_statuses', '[]'::jsonb) as rec_statuses
    from public.campaigns
    where p_firm is not null
      and firm_id = p_firm
  ),
  q as materialized (
    select id, lower(coalesce(name, '')) = 'manuel' as manuel
    from public.queues
  ),
  camp_rows as (
    select
      c.campaign_id,
      count(*) filter (
        where coalesce(q.manuel, false) = false and (
          c.status = 'pending'
          or (c.status = 'callback' and (c.callback_at is null or c.callback_at <= now()))
          or (
            camp.rec_on
            and c.queue_id is not null
            and coalesce(camp.queue_meta->(c.queue_id::text)->>'recycle', '') in ('true', '1')
            and camp.rec_statuses ? c.status
            and coalesce(c.attempt_count, 0) < camp.rec_max
            and (c.last_called_at is null or c.last_called_at <= now() - make_interval(mins => camp.rec_delay))
          )
        )
      )::integer as left_n,
      count(*) filter (where c.status = 'calling')::integer as calling_n,
      count(*) filter (
        where c.queue_id is null and c.status in ('pending', 'no_answer', 'callback')
      )::integer as loose_n
    from public.contacts c
    join camp on camp.id = c.campaign_id
    left join q on q.id = c.queue_id
    where c.firm_id = p_firm
    group by c.campaign_id
  ),
  queue_rows as (
    select c.queue_id, count(*)::integer as n
    from public.contacts c
    where c.firm_id = p_firm
      and c.queue_id is not null
    group by c.queue_id
  )
  select jsonb_build_object(
    'camps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', campaign_id,
        'left', left_n,
        'calling', calling_n,
        'loose', loose_n
      ))
      from camp_rows
    ), '[]'::jsonb),
    'queues', coalesce((
      select jsonb_agg(jsonb_build_object('id', queue_id, 'n', n))
      from queue_rows
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.mb_camp_counts(uuid) from public;
grant execute on function public.mb_camp_counts(uuid) to anon, authenticated, service_role;
