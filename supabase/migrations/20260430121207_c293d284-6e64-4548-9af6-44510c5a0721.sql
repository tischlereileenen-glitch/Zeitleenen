-- Tätigkeit "AB - Abwesenheit" anlegen, falls sie noch nicht existiert.
-- Dadurch kann die bestehende Auto-Auswahl für AWH/Urlaub/Krank die richtige Tätigkeit setzen.
insert into public.activities (code, label, sort_order)
select 'AB', 'AB - Abwesenheit', coalesce(max(sort_order), 0) + 1
from public.activities
where not exists (
  select 1
  from public.activities
  where lower(trim(code)) = 'ab'
);