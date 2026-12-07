-- Kampanya takvim ayarı: boş slotlar seçilen kurala göre kalkar.
-- Dolu, kilitli ve gün kapalı satırları durur.

create or replace function public.mb_clear_empty_slots(p_campaign uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  v_time time := (now() at time zone 'Europe/Berlin')::time;
  v_n integer := 0;
  v_del integer;
  r record;
  v_mode text;
  v_cut date;
begin
  for r in
    select c.id, coalesce(c.settings #>> '{takvim,empty_slot_clear}', 'off') as mode
    from public.campaigns c
    where p_campaign is null or c.id = p_campaign
  loop
    v_mode := r.mode;
    if v_mode is null or v_mode = 'off' then
      continue;
    elsif v_mode = 'same_day' then
      delete from public.takvim_slots s
      where s.campaign_id = r.id
        and s.durum = 'bos'
        and s.appointment_id is null
        and coalesce(s.gun_kapali, false) = false
        and s.tarih <= v_today;
    elsif v_mode = 'after_day' then
      delete from public.takvim_slots s
      where s.campaign_id = r.id
        and s.durum = 'bos'
        and s.appointment_id is null
        and coalesce(s.gun_kapali, false) = false
        and s.tarih < v_today;
    elsif v_mode = 'after_time' then
      delete from public.takvim_slots s
      where s.campaign_id = r.id
        and s.durum = 'bos'
        and s.appointment_id is null
        and coalesce(s.gun_kapali, false) = false
        and (
          s.tarih < v_today
          or (s.tarih = v_today and coalesce(s.bitis_saat, '23:59:59'::time) <= v_time)
        );
    elsif v_mode in ('after_3', 'after_7') then
      v_cut := v_today - (case v_mode when 'after_3' then 3 else 7 end);
      delete from public.takvim_slots s
      where s.campaign_id = r.id
        and s.durum = 'bos'
        and s.appointment_id is null
        and coalesce(s.gun_kapali, false) = false
        and s.tarih <= v_cut;
    else
      continue;
    end if;
    get diagnostics v_del = row_count;
    v_n := v_n + v_del;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.mb_clear_empty_slots(uuid) from public;
grant execute on function public.mb_clear_empty_slots(uuid) to anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'mb-clear-empty-slots';
select cron.schedule('mb-clear-empty-slots', '5 * * * *', 'select public.mb_clear_empty_slots(null)');
