-- İş ilanı takviminden seçilen veya oluşturulan slot.
-- Normal takvimden açılan boş slot job_offer değildir; iş oraya konmaz.

alter table public.takvim_slots
  add column if not exists job_offer boolean not null default false;

create index if not exists idx_takvim_slots_job_offer
  on public.takvim_slots (campaign_id)
  where job_offer;
