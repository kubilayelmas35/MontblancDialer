-- Panel girişi santral sunucusunda (/root/.mb-magnus); veritabanında yalnız durum tutulur.
alter table public.magnus_auth alter column base_url drop not null;
alter table public.magnus_auth alter column username drop not null;
alter table public.magnus_auth drop column if exists password;
