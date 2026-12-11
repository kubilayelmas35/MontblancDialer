-- Giriş teması girişten önce okunur. Yalnız tema adı döner.
create or replace function public.mb_login_theme()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(settings->>'login_theme', ''),
    'aurora'
  )
  from public.firms
  where id = '00000000-0000-0000-0000-000000000001'
  limit 1;
$$;

revoke all on function public.mb_login_theme() from public;
grant execute on function public.mb_login_theme() to anon, authenticated;
