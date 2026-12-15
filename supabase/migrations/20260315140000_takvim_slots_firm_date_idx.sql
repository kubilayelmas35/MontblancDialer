-- Firma genel takvim görünümü firm_id + tarih ile tarar.
create index if not exists idx_takvim_slots_firm_date
  on public.takvim_slots (firm_id, tarih);
