-- agent_sessions her temsilci için ~20 sn'de bir güncelleniyor (last_seen nabzı).
-- Realtime bu tablonun her değişikliğini WAL'dan çözüp dağıtıyordu; yalnız eski
-- canlı ekran aboneliği kullanıyordu ve o ekran zaten yoklamayla yenileniyor.
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'agent_sessions'
  ) then
    alter publication supabase_realtime drop table public.agent_sessions;
  end if;
end $$;
