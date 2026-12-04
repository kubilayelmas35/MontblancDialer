-- API anahtarları ve SIP şifreleri firms.settings içinde her personele açıktı; yalnız servis rolü okur.
create table if not exists public.firm_secrets (
  firm_id uuid primary key references public.firms(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.firm_secrets enable row level security;
revoke all on public.firm_secrets from public, anon, authenticated;
grant all on public.firm_secrets to service_role;
