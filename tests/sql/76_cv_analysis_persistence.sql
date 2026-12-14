-- ============================================================
-- 76_cv_analysis_persistence.sql
-- Prueba local de la migración
-- 20261213100000_add_cv_analysis_persistence.sql.
--
-- Requiere una base PostgreSQL desechable portal_cv_analysis_test*.
-- No ejecutar sobre portal_test ni producción. No se ejecutó en esta fase.
--
-- Ejemplo:
--   createdb -h 127.0.0.1 -U postgres portal_cv_analysis_test
--   psql -h 127.0.0.1 -U postgres -d portal_cv_analysis_test \
--        -f tests/sql/76_cv_analysis_persistence.sql
-- ============================================================

\set ON_ERROR_STOP on

do $$
begin
  if current_database() not like 'portal_cv_analysis_test%' then
    raise exception 'Guard: usa una base desechable portal_cv_analysis_test* (actual: %)', current_database();
  end if;

  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1 (actual: %)', coalesce(host(inet_client_addr()), 'socket');
  end if;
end $$;

begin;

drop table if exists public.cv_documents cascade;
create table public.cv_documents (
  id int primary key,
  status text not null default 'pending',
  attempts int not null default 0
);

insert into public.cv_documents (id, status, attempts) values (1, 'completed', 1);

\echo 'MIG6-01: migración aditiva sobre una fila existente'
\ir ../../supabase/migrations/20261213100000_add_cv_analysis_persistence.sql

do $$
declare
  v_nullable text;
  v_status_check text;
  v_result_check text;
  v_old_status text;
begin
  select is_nullable into v_nullable
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'cv_documents'
     and column_name = 'analysis_status';
  if v_nullable is distinct from 'YES' then
    raise exception 'MIG6-01: analysis_status debe ser nullable';
  end if;

  select is_nullable into v_nullable
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'cv_documents'
     and column_name = 'analysis_result';
  if v_nullable is distinct from 'YES' then
    raise exception 'MIG6-01: analysis_result debe ser nullable';
  end if;

  select pg_get_constraintdef(oid) into v_status_check
    from pg_constraint
   where conrelid = 'public.cv_documents'::regclass
     and conname = 'cv_documents_analysis_status_check';
  if v_status_check is null or position('ok' in v_status_check) = 0
     or position('partial' in v_status_check) = 0 then
    raise exception 'MIG6-01: falta CHECK de analysis_status';
  end if;

  select pg_get_constraintdef(oid) into v_result_check
    from pg_constraint
   where conrelid = 'public.cv_documents'::regclass
     and conname = 'cv_documents_analysis_result_check';
  if v_result_check is null or position('jsonb_typeof' in v_result_check) = 0 then
    raise exception 'MIG6-01: falta CHECK de objeto JSONB';
  end if;

  select status into v_old_status from public.cv_documents where id = 1;
  if v_old_status <> 'completed' then
    raise exception 'MIG6-01: la migración alteró status existente';
  end if;
end $$;

\echo 'MIG6-02: fila antigua conserva NULL sin backfill'
do $$
declare
  v_status text;
  v_result jsonb;
begin
  select analysis_status, analysis_result into v_status, v_result
    from public.cv_documents where id = 1;
  if v_status is not null or v_result is not null then
    raise exception 'MIG6-02: la migración rellenó una fila antigua';
  end if;
end $$;

\echo 'MIG6-03: valores válidos y rechazo de estados/JSON inválidos'
insert into public.cv_documents (id, status, attempts, analysis_status, analysis_result)
values
  (2, 'completed', 1, 'ok', '{"schema_version":"cv-analysis-v1"}'::jsonb),
  (3, 'completed', 1, 'partial', '{"schema_version":"cv-analysis-v1"}'::jsonb);

do $$
begin
  begin
    insert into public.cv_documents (id, status, attempts, analysis_status)
    values (4, 'completed', 1, 'insufficient');
    raise exception 'MIG6-03: analysis_status insuficiente no fue rechazado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (id, status, attempts, analysis_result)
    values (5, 'completed', 1, '[]'::jsonb);
    raise exception 'MIG6-03: array JSONB no fue rechazado';
  exception when check_violation then null;
  end;
end $$;

rollback;
