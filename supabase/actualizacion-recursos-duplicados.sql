-- Limpieza opcional de recursos duplicados por URL.
--
-- IMPORTANTE: este script conserva una fila por URL y elimina las demás.
-- Antes de ejecutarlo, revisa los grupos duplicados con:
--
--   select lower(btrim(url)) as url_key, count(*) as copias,
--          array_agg(id) as ids, array_agg(audience) as audiencias
--   from public.resources
--   group by 1
--   having count(*) > 1;
--
-- Si hay dos versiones con contenidos distintos y quieres conservar ambas,
-- no ejecutes este script: edita una a "Todo el equipo y RH" y elimina la otra
-- desde el portal.

begin;

-- 1. Deja una sola fila por URL y combina las audiencias.
with ranked as (
  select
    id,
    audience,
    row_number() over (
      partition by lower(btrim(url))
      order by
        case audience when 'both' then 0 when 'all' then 1 else 2 end,
        updated_at desc,
        created_at desc,
        id
    ) as rn,
    bool_or(audience in ('hr', 'both')) over (partition by lower(btrim(url))) as has_hr,
    bool_or(audience in ('all', 'both')) over (partition by lower(btrim(url))) as has_all,
    count(*) over (partition by lower(btrim(url))) as total
  from public.resources
),
keep as (
  select
    id,
    case
      when has_hr and has_all then 'both'
      when has_hr then 'hr'
      else 'all'
    end as new_audience
  from ranked
  where rn = 1 and total > 1
)
update public.resources r
set audience = keep.new_audience,
    updated_at = now()
from keep
where r.id = keep.id;

-- 2. Elimina las copias restantes.
with ranked as (
  select
    id,
    row_number() over (
      partition by lower(btrim(url))
      order by
        case audience when 'both' then 0 when 'all' then 1 else 2 end,
        updated_at desc,
        created_at desc,
        id
    ) as rn
  from public.resources
)
delete from public.resources r
using ranked
where r.id = ranked.id
  and ranked.rn > 1;

-- 3. Impide que vuelvan a crearse dos recursos con la misma URL.
create unique index if not exists resources_url_unique_idx
  on public.resources(lower(btrim(url)));

notify pgrst, 'reload schema';

commit;
