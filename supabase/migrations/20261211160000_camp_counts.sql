-- Kampanya kalan sayıları: tarayıcı kampanya başına ayrı sayım açmasın.
create or replace function public.mb_camp_counts(p_firm uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with src as (
    select
      c.campaign_id,
      c.queue_id,
      c.status,
      c.callback_at,
      c.attempt_count,
      c.last_called_at,
      lower(coalesce(q.name, '')) = 'manuel' as manuel,
      coalesce(camp.settings->>'recycle_configured', '') in ('true', '1')
        and coalesce(camp.settings->>'recycle', '') in ('true', '1') as rec_on,
      coalesce(camp.settings->'queue_meta'->(c.queue_id::text)->>'recycle', '') in ('true', '1') as q_rec,
      case
        when coalesce(camp.settings->>'recycle_max', '') ~ '^[0-9]+$'
          then least(5, greatest(1, (camp.settings->>'recycle_max')::integer))
        else 1
      end as rec_max,
      case
        when coalesce(camp.settings->>'recycle_delay', '') ~ '^[0-9]+$'
          then least(1440, greatest(0, (camp.settings->>'recycle_delay')::integer))
        else 0
      end as rec_delay,
      camp.settings->'recycle_statuses' as rec_statuses
    from public.contacts c
    join public.campaigns camp on camp.id = c.campaign_id
    left join public.queues q on q.id = c.queue_id
    where p_firm is not null
      and c.firm_id = p_firm
  )
  select jsonb_build_object(
    'camps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', campaign_id,
        'left', left_n,
        'calling', calling_n,
        'loose', loose_n
      ))
      from (
        select
          campaign_id,
          count(*) filter (
            where not manuel and (
              status = 'pending'
              or (status = 'callback' and (callback_at is null or callback_at <= now()))
              or (
                rec_on and q_rec and queue_id is not null
                and rec_statuses ? status
                and coalesce(attempt_count, 0) < rec_max
                and (last_called_at is null or last_called_at <= now() - make_interval(mins => rec_delay))
              )
            )
          )::integer as left_n,
          count(*) filter (where status = 'calling')::integer as calling_n,
          count(*) filter (
            where queue_id is null and status in ('pending', 'no_answer', 'callback')
          )::integer as loose_n
        from src
        group by campaign_id
      ) camp_rows
    ), '[]'::jsonb),
    'queues', coalesce((
      select jsonb_agg(jsonb_build_object('id', queue_id, 'n', n))
      from (
        select queue_id, count(*)::integer as n
        from src
        where queue_id is not null
        group by queue_id
      ) queue_rows
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.mb_camp_counts(uuid) from public;
grant execute on function public.mb_camp_counts(uuid) to anon, authenticated, service_role;
