-- Sonuç kaydı kuyruktaki bütün kişileri sayıyordu. Sayaç bir artar.

create or replace function public.mb_queue_dialed_bump(p_queue uuid)
returns integer
language sql
security invoker
set search_path = public
as $$
  update public.queues
  set dialed_count = coalesce(dialed_count, 0) + 1
  where id = p_queue
  returning dialed_count;
$$;

revoke all on function public.mb_queue_dialed_bump(uuid) from public;
grant execute on function public.mb_queue_dialed_bump(uuid) to anon, authenticated, service_role;
