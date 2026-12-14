-- Sonuc dugmesinin Almanca adi Ruckruf kalir. 56 kampanyasi elle Wiedervorlage birakildi.

update public.campaigns c
set settings = jsonb_set(
  c.settings,
  '{outcomes}',
  (
    select jsonb_agg(
      case
        when o->>'key' = 'callback' and o->>'label_de' = 'Wiedervorlage'
          then jsonb_set(o, '{label_de}', to_jsonb('Rückruf'::text))
        else o
      end
      order by ord
    )
    from jsonb_array_elements(c.settings->'outcomes') with ordinality as t(o, ord)
  )
)
where c.id <> '5f7cade6-bed7-40a3-b48c-0991ff47b710'
  and exists (
    select 1
    from jsonb_array_elements(c.settings->'outcomes') o
    where o->>'key' = 'callback' and o->>'label_de' = 'Wiedervorlage'
  );
