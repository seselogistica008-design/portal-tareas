-- ============================================================
-- 78_cv_replacement.sql
-- Comprobaciones locales del Bloque 2 (reemplazo seguro del CV):
--   columnas vigente/reemplazo, índice único activo, trigger de protección,
--   RPC prepare_cv_replacement/promote_cv_replacement y permisos.
--
-- Requiere la base local portal_test con el esquema y las migraciones
-- 20261215045552_add_cv_candidates_profiles.sql,
-- 20261215045600_add_cv_profile_overrides_rpc.sql,
-- 20261215045603_fix_cv_profile_audit_effective_values.sql y
-- 20261215045608_add_cv_replacement.sql aplicadas.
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

\echo 'CVREP-01: columnas, FKs, índice y trigger'
do $$
declare
  n int;
begin
  select count(*) into n
  from information_schema.columns
  where table_schema = 'public' and table_name = 'hr_candidates'
    and column_name = 'current_document_id';
  if n <> 1 then raise exception 'CVREP-01: falta hr_candidates.current_document_id'; end if;

  select count(*) into n
  from information_schema.columns
  where table_schema = 'public' and table_name = 'cv_documents'
    and column_name = 'replaces_document_id';
  if n <> 1 then raise exception 'CVREP-01: falta cv_documents.replaces_document_id'; end if;

  select count(*) into n
  from pg_constraint
  where conrelid in ('public.hr_candidates'::regclass, 'public.cv_documents'::regclass)
    and conname in (
      'hr_candidates_current_document_fkey',
      'cv_documents_replaces_document_fkey',
      'cv_documents_not_replaces_self_check'
    );
  if n <> 3 then raise exception 'CVREP-01: constraints %, esperadas 3', n; end if;

  select count(*) into n
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'cv_documents'
    and indexname = 'cv_documents_active_replacement_idx';
  if n <> 1 then raise exception 'CVREP-01: falta índice de reemplazo activo'; end if;

  select count(*) into n
  from pg_trigger
  where tgrelid = 'public.cv_documents'::regclass
    and tgname = 'cv_documents_protect_replacement_target'
    and not tgisinternal;
  if n <> 1 then raise exception 'CVREP-01: falta trigger de protección del vigente'; end if;

  raise notice 'CVREP-01 OK';
end $$;

\echo 'CVREP-02: RPCs security definer y permisos exclusivos de service_role'
do $$
declare
  r record;
begin
  for r in
    select prosecdef, proconfig
    from pg_proc
    where oid in (
      'public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint)'::regprocedure,
      'public.promote_cv_replacement(uuid)'::regprocedure,
      'public.prevent_cv_replacement_target_change()'::regprocedure
    )
  loop
    if not r.prosecdef then raise exception 'CVREP-02: función sin security definer'; end if;
    if r.proconfig is null or not exists (
      select 1 from unnest(r.proconfig) c where c in ('search_path=', 'search_path=""')
    ) then
      raise exception 'CVREP-02: search_path %', r.proconfig;
    end if;
  end loop;

  if not has_function_privilege('service_role', 'public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint)', 'EXECUTE') then
    raise exception 'CVREP-02: service_role sin EXECUTE de prepare_cv_replacement';
  end if;
  if not has_function_privilege('service_role', 'public.promote_cv_replacement(uuid)', 'EXECUTE') then
    raise exception 'CVREP-02: service_role sin EXECUTE de promote_cv_replacement';
  end if;
  if has_function_privilege('authenticated', 'public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint)', 'EXECUTE') then
    raise exception 'CVREP-02: authenticated o anon con EXECUTE de prepare_cv_replacement';
  end if;
  if has_function_privilege('authenticated', 'public.promote_cv_replacement(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.promote_cv_replacement(uuid)', 'EXECUTE') then
    raise exception 'CVREP-02: authenticated o anon con EXECUTE de promote_cv_replacement';
  end if;

  if has_table_privilege('authenticated', 'public.cv_documents', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_documents', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_documents', 'DELETE') then
    raise exception 'CVREP-02: authenticated con DML en cv_documents';
  end if;
  if has_column_privilege('authenticated', 'public.hr_candidates', 'current_document_id', 'UPDATE') then
    raise exception 'CVREP-02: authenticated puede cambiar current_document_id';
  end if;
end $$;

\echo 'CVREP-03: prepare no mueve el vigente y el trigger protege el anterior'
do $$
declare
  v_candidate uuid := 'f0f0f0f0-0001-4001-8001-000000000001';
  v_old uuid := 'f0f0f0f0-0002-4002-8002-000000000002';
  v_new uuid := 'f0f0f0f0-0003-4003-8003-000000000003';
  v_path_old text := 'f0f0f0f0-0002-4002-8002-000000000002/a0a0a0a0-0002-4002-8002-000000000002.pdf';
  v_path_new text := 'f0f0f0f0-0003-4003-8003-000000000003/a0a0a0a0-0003-4003-8003-000000000003.pdf';
  v_current uuid;
  v_status text;
  v_error text;
begin
  insert into public.hr_candidates (id, current_document_id)
  values (v_candidate, null);
  insert into public.cv_documents (
    id, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts
  ) values (
    v_old, v_candidate, 'anterior.pdf', v_path_old, 'application/pdf', 1024, 'completed', 1
  );
  update public.hr_candidates set current_document_id = v_old where id = v_candidate;

  perform public.prepare_cv_replacement(
    v_old, v_new, null, 'nuevo.pdf', v_path_new, 'application/pdf', 1024
  );

  select current_document_id into v_current from public.hr_candidates where id = v_candidate;
  if v_current is distinct from v_old then
    raise exception 'CVREP-03: prepare movió el documento vigente';
  end if;

  select status into v_status from public.cv_documents where id = v_new;
  if v_status <> 'pending' then
    raise exception 'CVREP-03: el reemplazo debe quedar pending (actual %)', v_status;
  end if;

  begin
    update public.cv_documents set candidate_name = 'no permitido' where id = v_old;
    raise exception 'CVREP-03: el trigger permitió modificar el vigente con reemplazo activo';
  exception when raise_exception then
    if sqlerrm like '%trigger permitió%' then raise; end if;
  end;

  update public.cv_documents set status = 'processing' where id = v_new;
  perform public.promote_cv_replacement(v_new);

  select current_document_id into v_current from public.hr_candidates where id = v_candidate;
  if v_current is distinct from v_new then
    raise exception 'CVREP-03: promote no movió el vigente al nuevo';
  end if;

  select status, error_code into v_status, v_error from public.cv_documents where id = v_old;
  if v_status <> 'error' or v_error <> 'delete_pending' then
    raise exception 'CVREP-03: el anterior no quedó en tumba (%, %)', v_status, v_error;
  end if;

  raise notice 'CVREP-03 OK';
end $$;

rollback;
