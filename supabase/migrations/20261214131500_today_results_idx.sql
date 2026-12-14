-- Bugünkü sonuç sayacı kayıt tarihine göre süzülüyor. İndeks yokken tüm randevu tablosu okunuyordu.

create index if not exists appointments_firm_kayit_idx
  on public.appointments (firm_id, kayit_tarihi desc, id desc);
