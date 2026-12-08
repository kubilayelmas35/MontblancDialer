-- mb_line_busy her aday kisi icin calisir. Indeks olmadan havuz plani 8 sn sinirini asar.

create index if not exists appointments_callin_dialing_idx
  on public.appointments (firm_id)
  where (form_ek->>'callin_state') = 'dialing';

create index if not exists contacts_firm_calling_idx
  on public.contacts (firm_id, locked_at)
  where status = 'calling';
