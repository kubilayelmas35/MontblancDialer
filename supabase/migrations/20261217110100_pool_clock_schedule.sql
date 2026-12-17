-- YAYINLAMA. Hatlar acikken calistirma.
-- Once sip-amd clock eylemi yayinda olmali, sonra bu dosya.
-- Tarayici saati ancak clock nabzi gorulunce kapanir.

create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'mb-pool-clock',
  '* * * * *',
  $cron$
  select net.http_post(
    url := 'https://gsvvhzyhdhkbozjnlyrn.supabase.co/functions/v1/sip-amd',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-sync', (select s.token from public.sip_sync_auth s where s.id = 1)
    ),
    body := '{"action":"clock"}'::jsonb
  );
  $cron$
);
