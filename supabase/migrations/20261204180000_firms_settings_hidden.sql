-- Gerçek settings yalnız servis rolüne açık; tarayıcı settings_public okur (15.88+).
revoke select on public.firms from anon, authenticated;
grant select (id, name, slug, plan, is_active, created_at, balance, currency, reserved_balance, settings_public)
  on public.firms to anon, authenticated;
