-- ============================================================
-- 77_cv_candidates_profile.sql
-- Comprobaciones locales de la migración 4A:
--   hr_candidates, hr_candidate_changes, cv-profile-v2, hash,
--   is_cv_hr_viewer() / is_cv_hr_admin() y RLS.
--
-- Requiere la base local portal_test con el esquema y las migraciones
-- 20261214100000_add_cv_candidates_profiles.sql,
-- 20261214120000_add_cv_profile_overrides_rpc.sql y
-- 20261214130000_fix_cv_profile_audit_effective_values.sql aplicadas.
-- No ejecutar contra Supabase ni producción.
-- ============================================================

\set ON_ERROR_STOP on

do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: este script solo se ejecuta sobre portal_test (actual: %).', current_database();
  end if;

  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1 (actual: %).', coalesce(host(inet_client_addr()), 'socket');
  end if;
end $$;

begin;

\echo 'CV4A-01: tablas, columnas y RLS'
do $$
declare
  n int;
  v_rls boolean;
begin
  if to_regclass('public.hr_candidates') is null then
    raise exception 'CV4A-01: falta public.hr_candidates';
  end if;
  if to_regclass('public.hr_candidate_changes') is null then
    raise exception 'CV4A-01: falta public.hr_candidate_changes';
  end if;

  select count(*) into n
  from information_schema.columns
  where table_schema = 'public' and table_name = 'cv_documents'
    and column_name in ('candidate_id', 'file_sha256', 'analysis_profile');
  if n <> 3 then raise exception 'CV4A-01: columnas nuevas %, esperadas 3', n; end if;

  select relrowsecurity into v_rls
  from pg_class where oid = 'public.hr_candidates'::regclass;
  if v_rls is not true then raise exception 'CV4A-01: RLS de hr_candidates desactivada'; end if;

  select relrowsecurity into v_rls
  from pg_class where oid = 'public.hr_candidate_changes'::regclass;
  if v_rls is not true then raise exception 'CV4A-01: RLS de hr_candidate_changes desactivada'; end if;

  select count(*) into n
  from pg_indexes
  where schemaname = 'public'
    and indexname in ('cv_documents_candidate_idx', 'cv_documents_file_sha256_idx', 'hr_candidate_changes_candidate_idx');
  if n <> 3 then raise exception 'CV4A-01: indices %, esperados 3', n; end if;

  raise notice 'CV4A-01 OK';
end $$;

\echo 'CV4A-02: funciones viewer/admin y permisos'
do $$
declare
  r record;
begin
  for r in
    select prosecdef, proconfig
    from pg_proc
    where oid in (
      'public.is_cv_hr_viewer()'::regprocedure,
      'public.is_cv_hr_admin()'::regprocedure,
      'public.update_cv_candidate_profile(uuid, jsonb)'::regprocedure
    )
  loop
    if not r.prosecdef then raise exception 'CV4A-02: funcion sin security definer'; end if;
    if r.proconfig is null or not exists (
      select 1 from unnest(r.proconfig) c where c in ('search_path=', 'search_path=""')
    ) then
      raise exception 'CV4A-02: search_path %', r.proconfig;
    end if;
  end loop;

  if not has_function_privilege('authenticated', 'public.is_cv_hr_viewer()', 'EXECUTE') then
    raise exception 'CV4A-02: authenticated sin EXECUTE viewer';
  end if;
  if not has_function_privilege('authenticated', 'public.is_cv_hr_admin()', 'EXECUTE') then
    raise exception 'CV4A-02: authenticated sin EXECUTE admin';
  end if;
  if has_function_privilege('anon', 'public.is_cv_hr_viewer()', 'EXECUTE')
     or has_function_privilege('anon', 'public.is_cv_hr_admin()', 'EXECUTE') then
    raise exception 'CV4A-02: anon con EXECUTE';
  end if;
  if has_function_privilege('service_role', 'public.is_cv_hr_viewer()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.is_cv_hr_admin()', 'EXECUTE') then
    raise exception 'CV4A-02: service_role con EXECUTE';
  end if;
  if not has_function_privilege('authenticated', 'public.update_cv_candidate_profile(uuid, jsonb)', 'EXECUTE') then
    raise exception 'CV4A-02: authenticated sin EXECUTE de edicion de perfil';
  end if;
  if has_function_privilege('anon', 'public.update_cv_candidate_profile(uuid, jsonb)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.update_cv_candidate_profile(uuid, jsonb)', 'EXECUTE') then
    raise exception 'CV4A-02: anon o service_role con EXECUTE de edicion de perfil';
  end if;
end $$;

\echo 'CV4A-03: politicas RLS y privilegios de columnas'
do $$
declare
  n int;
begin
  select count(*) into n
  from pg_policies
  where schemaname = 'public'
    and policyname in (
      'hr_candidates_select_hr',
      'hr_candidate_changes_select_hr',
      'cv_documents_select_hr'
    );
  if n <> 3 then raise exception 'CV4A-03: politicas %, esperadas 3', n; end if;

  select count(*) into n
  from pg_policies
  where schemaname = 'public'
    and policyname = 'hr_candidates_update_admin';
  if n <> 0 then raise exception 'CV4A-03: sigue existiendo UPDATE directo de hr_candidates'; end if;

  select count(*) into n
  from pg_policies
  where schemaname = 'public'
    and tablename = 'hr_candidate_changes'
    and cmd in ('INSERT', 'UPDATE', 'DELETE');
  if n <> 0 then raise exception 'CV4A-03: hr_candidate_changes permite escritura directa'; end if;

  if has_column_privilege('authenticated', 'public.hr_candidates', 'profile_overrides', 'UPDATE') then
    raise exception 'CV4A-03: authenticated conserva UPDATE directo de profile_overrides';
  end if;
  if has_column_privilege('authenticated', 'public.hr_candidates', 'id', 'UPDATE') then
    raise exception 'CV4A-03: authenticated puede cambiar id de candidato';
  end if;
  if has_table_privilege('authenticated', 'public.hr_candidate_changes', 'INSERT')
     or has_table_privilege('authenticated', 'public.hr_candidate_changes', 'UPDATE')
     or has_table_privilege('authenticated', 'public.hr_candidate_changes', 'DELETE') then
    raise exception 'CV4A-03: authenticated con DML en auditoria';
  end if;
  if has_table_privilege('authenticated', 'public.cv_documents', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_documents', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_documents', 'DELETE') then
    raise exception 'CV4A-03: authenticated con DML en cv_documents';
  end if;

  select count(*) into n
  from pg_policies
  where schemaname = 'storage'
    and tablename = 'objects'
    and policyname = 'hr_cvs_storage_read'
    and qual like '%is_cv_hr_viewer%';
  if n <> 1 then raise exception 'CV4A-03: policy de storage sin viewer'; end if;
end $$;

\echo 'CV4A-04: CHECK de hash y perfil'
do $$
begin
  begin
    insert into public.cv_documents (id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, file_sha256)
    values (
      'd0d0d0d0-0001-4001-8001-000000000001',
      'ficticio.pdf',
      'd0d0d0d0-0001-4001-8001-000000000001/e0e0e0e0-0001-4001-8001-000000000001.pdf',
      'application/pdf',
      1024,
      'pending',
      0,
      'no-es-sha'
    );
    raise exception 'CV4A-04: hash invalido aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, analysis_profile)
    values (
      'd0d0d0d0-0002-4001-8001-000000000002',
      'ficticio.pdf',
      'd0d0d0d0-0002-4001-8001-000000000002/e0e0e0e0-0002-4001-8001-000000000002.pdf',
      'application/pdf',
      1024,
      'pending',
      0,
      '{"schema_version":"cv-profile-v1"}'::jsonb
    );
    raise exception 'CV4A-04: perfil con version invalida aceptado';
  exception when check_violation then null;
  end;
end $$;

rollback;
