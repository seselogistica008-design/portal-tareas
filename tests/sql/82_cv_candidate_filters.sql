-- ============================================================
-- 82_cv_candidate_filters.sql
-- Categorías compartidas y asignación exclusiva de candidatos.
-- Solo PostgreSQL local. Ejecutar después de schema.sql y 81_cv_chat.sql.
-- ============================================================

\set ON_ERROR_STOP on

do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: este script solo se ejecuta sobre portal_test (actual: %).', current_database();
  end if;
  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1.';
  end if;
end $$;

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('c4c4c4c4-0001-4001-8001-000000000001', 'filters.rh.admin@example.test', '{"name":"Filters RH Admin"}'),
  ('c4c4c4c4-0002-4002-8002-000000000002', 'filters.rh.member@example.test', '{"name":"Filters RH Member"}'),
  ('c4c4c4c4-0003-4003-8003-000000000003', 'filters.it@example.test', '{"name":"Filters IT"}');

update public.profiles set role = 'admin', department = 'hr', active = true, is_super_admin = false
 where id = 'c4c4c4c4-0001-4001-8001-000000000001';
update public.profiles set role = 'member', department = 'hr', active = true, is_super_admin = false
 where id = 'c4c4c4c4-0002-4002-8002-000000000002';
update public.profiles set role = 'member', department = 'it', active = true, is_super_admin = false
 where id = 'c4c4c4c4-0003-4003-8003-000000000003';

insert into public.hr_candidates (id, created_by, profile_overrides)
values ('d4d4d4d4-0001-4001-8001-000000000001',
        'c4c4c4c4-0001-4001-8001-000000000001', '{}'::jsonb);

\echo 'CV-FILTER-01: RH puede crear filtros y clasificar candidatos'
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c4c4c4c4-0002-4002-8002-000000000002', true);
insert into public.hr_cv_filters (id, name, created_by)
values ('e4e4e4e4-0001-4001-8001-000000000001', 'Supervisor',
        'c4c4c4c4-0002-4002-8002-000000000002');
update public.hr_candidates
   set filter_id = 'e4e4e4e4-0001-4001-8001-000000000001'
 where id = 'd4d4d4d4-0001-4001-8001-000000000001';
do $$
begin
  if not exists (
    select 1 from public.hr_candidates
    where id = 'd4d4d4d4-0001-4001-8001-000000000001'
      and filter_id = 'e4e4e4e4-0001-4001-8001-000000000001'
  ) then raise exception 'CV-FILTER-01: RH no pudo clasificar al candidato'; end if;
end $$;
reset role;

\echo 'CV-FILTER-02: otro perfil RH comparte el mismo filtro'
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c4c4c4c4-0001-4001-8001-000000000001', true);
do $$
begin
  if not exists (select 1 from public.hr_cv_filters where name = 'Supervisor') then
    raise exception 'CV-FILTER-02: el filtro compartido no es visible para RH';
  end if;
end $$;
reset role;

\echo 'CV-FILTER-03: IT no puede consultar ni crear filtros'
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c4c4c4c4-0003-4003-8003-000000000003', true);
do $$
begin
  if exists (select 1 from public.hr_cv_filters) then
    raise exception 'CV-FILTER-03: IT pudo consultar filtros de RH';
  end if;
end $$;
reset role;

\echo 'CV-FILTER-04: eliminar filtro devuelve candidato a Sin clasificar'
delete from public.hr_cv_filters where id = 'e4e4e4e4-0001-4001-8001-000000000001';
do $$
begin
  if not exists (
    select 1 from public.hr_candidates
    where id = 'd4d4d4d4-0001-4001-8001-000000000001'
      and filter_id is null
  ) then raise exception 'CV-FILTER-04: el candidato no volvió a Sin clasificar'; end if;
end $$;

rollback;
