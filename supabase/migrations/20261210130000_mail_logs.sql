-- Randevu onay mektuplarının gönderim kaydı. Yazmayı yalnız servis rolü yapar.
create table if not exists public.mail_logs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms(id) on delete cascade,
  agent_id uuid,
  appointment_id uuid,
  to_email text not null,
  ad text,
  soyad text,
  randevu_tarih text,
  randevu_saat text,
  adres text,
  durum text not null,
  created_at timestamptz not null default now()
);

create index if not exists mail_logs_firm_created_idx on public.mail_logs (firm_id, created_at desc);

alter table public.mail_logs enable row level security;

drop policy if exists mb_mail_logs_read on public.mail_logs;
create policy mb_mail_logs_read on public.mail_logs
for select
using (
  public.mb_same_firm(firm_id)
  and (
    public.mb_req_role() in ('admin', 'firm_admin', 'super_admin')
    or agent_id = public.mb_req_user_id()
  )
);

grant select on public.mail_logs to anon, authenticated;
grant all on public.mail_logs to service_role;
