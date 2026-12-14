-- Sonuclandirma dugmesinin Almanca adi. Ruckruf, tekrar aranacak kayitla karisiyordu.

update public.campaigns c
set settings = jsonb_set(
  c.settings,
  '{outcomes}',
  (
    select jsonb_agg(
      case
        when o->>'key' = 'callback' and o->>'label_de' = 'Rückruf'
          then jsonb_set(o, '{label_de}', to_jsonb('Wiedervorlage'::text))
        else o
      end
      order by ord
    )
    from jsonb_array_elements(c.settings->'outcomes') with ordinality as t(o, ord)
  )
)
where exists (
  select 1
  from jsonb_array_elements(c.settings->'outcomes') o
  where o->>'key' = 'callback' and o->>'label_de' = 'Rückruf'
);
