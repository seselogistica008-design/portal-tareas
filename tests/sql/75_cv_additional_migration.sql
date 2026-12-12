-- ============================================================
-- 75_cv_additional_migration.sql
-- Prueba reproducible de la migración
-- 20261212013000_fix_cv_documents_additional_object.sql.
--
-- Requiere una base PostgreSQL desechable cuyo nombre empiece por
-- portal_cv_migration_test. No ejecutar sobre portal_test ni producción.
--
-- Ejemplo:
--   createdb -h 127.0.0.1 -U postgres portal_cv_migration_test
--   psql -h 127.0.0.1 -U postgres -d portal_cv_migration_test \
--        -f tests/sql/75_cv_additional_migration.sql
--   dropdb -h 127.0.0.1 -U postgres portal_cv_migration_test
--
-- La tabla de prueba omite NOT NULL a propósito para poder insertar SQL NULL
-- y comprobar que la normalización lo convierte a {}.
-- ============================================================

\set ON_ERROR_STOP on

do $$
begin
  if current_database() not like 'portal_cv_migration_test%' then
    raise exception 'Guard: usa una base desechable portal_cv_migration_test* (actual: %)', current_database();
  end if;

  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1 (actual: %)', coalesce(host(inet_client_addr()), 'socket');
  end if;
end $$;

begin;

\echo 'MIG-01: esquema anterior y datos de prueba'

drop table if exists public.cv_documents cascade;

create table public.cv_documents (
  id int primary key,
  additional jsonb default '[]'::jsonb,
  status text not null default 'ok',
  constraint cv_documents_status_check
    check (status in ('ok', 'bad'))
);

-- El objeto válido simula datos heredados anteriores a la restricción array.
-- Se añade la restricción histórica como NOT VALID para no validar esa fila,
-- igual que puede ocurrir en una base con datos previos.
insert into public.cv_documents (id, additional) values
  (1, '{"languages":["Español"],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb),
  (2, '[]'::jsonb),
  (3, '"texto"'::jsonb),
  (4, 'null'::jsonb),
  (5, null);

alter table public.cv_documents
  add constraint cv_documents_additional_check
  check (jsonb_typeof(additional) = 'array') not valid;

\echo 'MIG-02: primera ejecución de la migración'
\ir ../../supabase/migrations/20261212013000_fix_cv_documents_additional_object.sql

do $$
declare
  v_object jsonb;
  v_default text;
  v_not_null boolean;
  v_additional_constraints int;
  v_status_constraints int;
  v_new_default jsonb;
begin
  select additional into v_object
  from public.cv_documents where id = 1;
  if v_object is distinct from '{"languages":["Español"],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb then
    raise exception 'MIG-02: objeto válido no conservado: %', v_object;
  end if;

  select count(*) into v_additional_constraints
  from public.cv_documents
  where id in (2, 3, 4, 5) and additional = '{}'::jsonb;
  if v_additional_constraints <> 4 then
    raise exception 'MIG-02: normalizados %, esperados 4', v_additional_constraints;
  end if;

  select column_default into v_default
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'cv_documents'
    and column_name = 'additional';
  if v_default is null or v_default not like '%{}%' then
    raise exception 'MIG-02: default %, esperado {}', v_default;
  end if;

  select attnotnull into v_not_null
  from pg_attribute
  where attrelid = 'public.cv_documents'::regclass
    and attname = 'additional'
    and not attisdropped;
  if v_not_null is not true then
    raise exception 'MIG-02: additional sigue admitiendo NULL';
  end if;

  select count(*) into v_additional_constraints
  from pg_constraint
  where conrelid = 'public.cv_documents'::regclass
    and contype = 'c'
    and conname = 'cv_documents_additional_check';
  if v_additional_constraints <> 1 then
    raise exception 'MIG-02: constraints additional %, esperado 1', v_additional_constraints;
  end if;

  select count(*) into v_status_constraints
  from pg_constraint
  where conrelid = 'public.cv_documents'::regclass
    and contype = 'c'
    and conname = 'cv_documents_status_check';
  if v_status_constraints <> 1 then
    raise exception 'MIG-02: se perdió la restricción ajena status';
  end if;

  insert into public.cv_documents (id) values (6)
  returning additional into v_new_default;
  if v_new_default is distinct from '{}'::jsonb then
    raise exception 'MIG-02: default real %, esperado {}', v_new_default;
  end if;

  begin
    insert into public.cv_documents (id, additional) values (7, '[]'::jsonb);
    raise exception 'MIG-02: additional array aceptado';
  exception when check_violation then null;
  end;

  insert into public.cv_documents (id, additional)
  values (8, '{"languages":[],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb);

  raise notice 'MIG-02 OK';
end $$;

\echo 'MIG-03: segunda ejecución idempotente'
\ir ../../supabase/migrations/20261212013000_fix_cv_documents_additional_object.sql

do $$
declare
  v_object jsonb;
  v_default text;
  v_not_null boolean;
  v_additional_constraints int;
  v_status_constraints int;
begin
  select additional into v_object
  from public.cv_documents where id = 1;
  if v_object is distinct from '{"languages":["Español"],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb then
    raise exception 'MIG-03: objeto válido alterado en la segunda ejecución: %', v_object;
  end if;

  select column_default into v_default
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'cv_documents'
    and column_name = 'additional';
  if v_default is null or v_default not like '%{}%' then
    raise exception 'MIG-03: default %, esperado {}', v_default;
  end if;

  select attnotnull into v_not_null
  from pg_attribute
  where attrelid = 'public.cv_documents'::regclass
    and attname = 'additional'
    and not attisdropped;
  if v_not_null is not true then
    raise exception 'MIG-03: additional volvió a admitir NULL';
  end if;

  select count(*) into v_additional_constraints
  from public.cv_documents
  where id in (2, 3, 4, 5) and additional = '{}'::jsonb;
  if v_additional_constraints <> 4 then
    raise exception 'MIG-03: normalizados %, esperados 4', v_additional_constraints;
  end if;

  select count(*) into v_additional_constraints
  from pg_constraint
  where conrelid = 'public.cv_documents'::regclass
    and contype = 'c'
    and conname = 'cv_documents_additional_check';
  if v_additional_constraints <> 1 then
    raise exception 'MIG-03: constraints additional %, esperado 1', v_additional_constraints;
  end if;

  select count(*) into v_status_constraints
  from pg_constraint
  where conrelid = 'public.cv_documents'::regclass
    and contype = 'c'
    and conname = 'cv_documents_status_check';
  if v_status_constraints <> 1 then
    raise exception 'MIG-03: se perdió la restricción ajena status';
  end if;

  begin
    insert into public.cv_documents (id, additional) values (9, '"texto"'::jsonb);
    raise exception 'MIG-03: additional escalar aceptado';
  exception when check_violation then null;
  end;

  raise notice 'MIG-03 OK';
end $$;

rollback;

\echo 'TESTS 75 OK'
