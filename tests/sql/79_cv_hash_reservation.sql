-- ============================================================
-- 79_cv_hash_reservation.sql
-- Comprobaciones locales de la reserva atómica por SHA-256:
--   tabla/permisos, adquisición concurrente real con dos transacciones,
--   duplicado completado, liberación por error, recuperación de reserva
--   caducada, protección por attempt_id, documentos históricos sin hash y
--   completados históricos con hash.
--
-- Requiere la base local portal_test con el esquema y las migraciones
-- 20261214100000, 20261214120000, 20261214130000, 20261214140000 y
-- 20261214150000 aplicadas, además de la extensión local dblink.
-- Solo PostgreSQL local; no ejecutar contra Supabase ni producción.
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

create extension if not exists dblink;

-- Limpieza de restos de ejecuciones anteriores (solo ids propios).
delete from public.cv_documents where id::text like 'b1b1b1b1-%';
delete from public.hr_candidates where id::text like 'd1d1d1d1-%';

\echo 'CVHASH-01: estructura, RLS, trigger, RPC y permisos'
do $$
declare
  n int;
  v_rls boolean;
  r record;
begin
  if to_regclass('public.cv_hash_reservations') is null then
    raise exception 'CVHASH-01: falta public.cv_hash_reservations';
  end if;

  select relrowsecurity into v_rls
  from pg_class where oid = 'public.cv_hash_reservations'::regclass;
  if v_rls is not true then
    raise exception 'CVHASH-01: RLS desactivada en cv_hash_reservations';
  end if;

  select count(*) into n
  from pg_constraint
  where conrelid = 'public.cv_hash_reservations'::regclass
    and contype = 'p';
  if n <> 1 then
    raise exception 'CVHASH-01: falta PK sobre file_sha256';
  end if;

  select count(*) into n
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'cv_hash_reservations'
    and indexname = 'cv_hash_reservations_document_idx';
  if n <> 1 then
    raise exception 'CVHASH-01: falta índice por document_id';
  end if;

  select count(*) into n
  from pg_trigger
  where tgrelid = 'public.cv_documents'::regclass
    and tgname = 'cv_documents_sync_hash_reservation'
    and not tgisinternal;
  if n <> 1 then
    raise exception 'CVHASH-01: falta trigger de sincronización de reserva';
  end if;

  for r in
    select prosecdef, proconfig
    from pg_proc
    where oid in (
      'public.acquire_cv_hash_reservation(uuid, uuid, text)'::regprocedure,
      'public.sync_cv_document_hash_reservation()'::regprocedure
    )
  loop
    if not r.prosecdef then
      raise exception 'CVHASH-01: función sin security definer';
    end if;
    if r.proconfig is null or not exists (
      select 1 from unnest(r.proconfig) c where c in ('search_path=', 'search_path=""')
    ) then
      raise exception 'CVHASH-01: search_path inválido %', r.proconfig;
    end if;
  end loop;

  if not has_function_privilege('service_role', 'public.acquire_cv_hash_reservation(uuid, uuid, text)', 'EXECUTE') then
    raise exception 'CVHASH-01: service_role sin EXECUTE de la RPC';
  end if;
  if has_function_privilege('authenticated', 'public.acquire_cv_hash_reservation(uuid, uuid, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.acquire_cv_hash_reservation(uuid, uuid, text)', 'EXECUTE') then
    raise exception 'CVHASH-01: authenticated o anon con EXECUTE de la RPC';
  end if;
  if has_table_privilege('authenticated', 'public.cv_hash_reservations', 'SELECT')
     or has_table_privilege('authenticated', 'public.cv_hash_reservations', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_hash_reservations', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_hash_reservations', 'DELETE')
     or has_table_privilege('anon', 'public.cv_hash_reservations', 'SELECT')
     or has_table_privilege('anon', 'public.cv_hash_reservations', 'INSERT') then
    raise exception 'CVHASH-01: anon o authenticated con privilegios directos sobre la reserva';
  end if;

  raise notice 'CVHASH-01 OK';
end $$;

-- Fixtures comprometidos para la prueba de concurrencia real con dblink.
begin;

insert into public.hr_candidates (id, profile_overrides)
values
  ('d1d1d1d1-0001-4001-8001-000000000001', '{"summary":"perfil-1"}'::jsonb),
  ('d1d1d1d1-0002-4002-8002-000000000002', '{"summary":"perfil-2"}'::jsonb);

insert into public.cv_documents (
  id, candidate_id, original_file_name, storage_path, mime_type,
  size_bytes, status, attempts, attempt_id
) values
  (
    'b1b1b1b1-0001-4001-8001-000000000001',
    'd1d1d1d1-0001-4001-8001-000000000001',
    'candidato-1.pdf',
    'b1b1b1b1-0001-4001-8001-000000000001/b2b2b2b2-0001-4001-8001-000000000001.pdf',
    'application/pdf', 1024, 'processing', 1,
    'a1a1a1a1-0001-4001-8001-000000000001'
  ),
  (
    'b1b1b1b1-0002-4002-8002-000000000002',
    'd1d1d1d1-0002-4002-8002-000000000002',
    'candidato-2.pdf',
    'b1b1b1b1-0002-4002-8002-000000000002/b2b2b2b2-0002-4002-8002-000000000002.pdf',
    'application/pdf', 1024, 'processing', 1,
    'a1a1a1a1-0002-4002-8002-000000000002'
  );

commit;

\echo 'CVHASH-02: dos transacciones concurrentes solo adquieren una reserva'
do $$
declare
  v_d1 uuid := 'b1b1b1b1-0001-4001-8001-000000000001';
  v_d2 uuid := 'b1b1b1b1-0002-4002-8002-000000000002';
  v_a1 uuid := 'a1a1a1a1-0001-4001-8001-000000000001';
  v_a2 uuid := 'a1a1a1a1-0002-4002-8002-000000000002';
  v_hash text := repeat('1', 64);
  v_res1 jsonb;
  v_res2 jsonb;
  v_waiting int := 0;
  v_owner_doc uuid;
  v_owner_attempt uuid;
  v_state text;
  v_n int;
  v_overrides text;
  i int;
begin
  begin perform dblink_disconnect('cvhash_c1'); exception when others then null; end;
  begin perform dblink_disconnect('cvhash_c2'); exception when others then null; end;

  perform dblink_connect(
    'cvhash_c1',
    format(
      'host=127.0.0.1 port=%s dbname=%s user=%s',
      current_setting('port'), current_database(), current_user
    )
  );
  perform dblink_connect(
    'cvhash_c2',
    format(
      'host=127.0.0.1 port=%s dbname=%s user=%s',
      current_setting('port'), current_database(), current_user
    )
  );

  perform dblink_exec('cvhash_c1', 'begin');
  perform dblink_exec('cvhash_c2', 'begin');

  perform dblink_send_query(
    'cvhash_c1',
    format(
      'select public.acquire_cv_hash_reservation(%L::uuid, %L::uuid, %L)',
      v_d1::text, v_a1::text, v_hash
    )
  );
  select payload::jsonb into v_res1
    from dblink_get_result('cvhash_c1') as t(payload jsonb);
  if v_res1->>'status' is distinct from 'acquired' then
    raise exception 'CVHASH-02: la primera transacción no adquirió la reserva: %', v_res1;
  end if;

  -- La segunda transacción se envía mientras la primera sigue abierta con la
  -- fila insertada sin confirmar; debe quedar bloqueada en PostgreSQL.
  perform dblink_send_query(
    'cvhash_c2',
    format(
      'select public.acquire_cv_hash_reservation(%L::uuid, %L::uuid, %L)',
      v_d2::text, v_a2::text, v_hash
    )
  );

  for i in 1..100 loop
    select count(*) into v_waiting
    from pg_stat_activity
    where datname = current_database()
      and pid <> pg_backend_pid()
      and state = 'active'
      and wait_event_type = 'Lock'
      and query ilike '%acquire_cv_hash_reservation%';
    exit when v_waiting >= 1;
    perform pg_sleep(0.05);
  end loop;
  if v_waiting < 1 then
    raise exception 'CVHASH-02: la segunda transacción no quedó bloqueada por la primera';
  end if;

  perform dblink_exec('cvhash_c1', 'commit');
  select payload::jsonb into v_res2
    from dblink_get_result('cvhash_c2') as t(payload jsonb);
  perform dblink_exec('cvhash_c2', 'commit');

  if v_res2->>'status' is distinct from 'duplicate' then
    raise exception 'CVHASH-02: la segunda transacción no recibió duplicate: %', v_res2;
  end if;

  select document_id, attempt_id, state
    into v_owner_doc, v_owner_attempt, v_state
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_owner_doc is distinct from v_d1
     or v_owner_attempt is distinct from v_a1
     or v_state <> 'processing' then
    raise exception 'CVHASH-02: reserva inesperada (% , %, %)', v_owner_doc, v_owner_attempt, v_state;
  end if;

  -- Dos candidatos distintos no se fusionan ni cambian sus ajustes.
  select count(*) into v_n
    from public.hr_candidates
   where id in (
     'd1d1d1d1-0001-4001-8001-000000000001',
     'd1d1d1d1-0002-4002-8002-000000000002'
   );
  if v_n <> 2 then
    raise exception 'CVHASH-02: los candidatos se modificaron o fusionaron';
  end if;
  select profile_overrides->>'summary' into v_overrides
    from public.hr_candidates
   where id = 'd1d1d1d1-0001-4001-8001-000000000001';
  if v_overrides <> 'perfil-1' then
    raise exception 'CVHASH-02: profile_overrides del candidato 1 cambió';
  end if;
  select profile_overrides->>'summary' into v_overrides
    from public.hr_candidates
   where id = 'd1d1d1d1-0002-4002-8002-000000000002';
  if v_overrides <> 'perfil-2' then
    raise exception 'CVHASH-02: profile_overrides del candidato 2 cambió';
  end if;

  perform dblink_disconnect('cvhash_c1');
  perform dblink_disconnect('cvhash_c2');
  raise notice 'CVHASH-02 OK';
exception when others then
  begin perform dblink_disconnect('cvhash_c1'); exception when others then null; end;
  begin perform dblink_disconnect('cvhash_c2'); exception when others then null; end;
  raise;
end $$;

begin;

\echo 'CVHASH-03: duplicado completado, finalización atómica y liberación al salir de completed'
do $$
declare
  v_d3 uuid := 'b1b1b1b1-0003-4003-8003-000000000003';
  v_d4 uuid := 'b1b1b1b1-0004-4004-8004-000000000004';
  v_a3 uuid := 'a1a1a1a1-0003-4003-8003-000000000003';
  v_a4 uuid := 'a1a1a1a1-0004-4004-8004-000000000004';
  v_a4b uuid := 'a1a1a1a1-0044-4044-8044-000000000044';
  v_hash text := repeat('2', 64);
  v_status text;
  v_owner uuid;
  v_attempt uuid;
  v_expires timestamptz;
  v_res jsonb;
begin
  insert into public.cv_documents (
    id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id
  ) values
    (
      v_d3, 'dup-a.pdf',
      'b1b1b1b1-0003-4003-8003-000000000003/b2b2b2b2-0003-4003-8003-000000000003.pdf',
      'application/pdf', 1024, 'processing', 1, v_a3
    ),
    (
      v_d4, 'dup-b.pdf',
      'b1b1b1b1-0004-4004-8004-000000000004/b2b2b2b2-0004-4004-8004-000000000004.pdf',
      'application/pdf', 1024, 'processing', 1, v_a4
    );

  v_res := public.acquire_cv_hash_reservation(v_d3, v_a3, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-03: el primer documento no adquirió: %', v_res;
  end if;
  v_res := public.acquire_cv_hash_reservation(v_d4, v_a4, v_hash);
  if v_res->>'status' <> 'duplicate' then
    raise exception 'CVHASH-03: el duplicado activo no fue rechazado: %', v_res;
  end if;

  update public.cv_documents
     set status = 'completed',
         file_sha256 = v_hash,
         analysis_status = 'ok',
         analysis_result = '{"schema_version":"cv-analysis-v1"}'::jsonb,
         analysis_profile = '{"schema_version":"cv-profile-v2"}'::jsonb,
         summary = 'Resumen ficticio',
         processed_at = now()
   where id = v_d3;

  select state, document_id, attempt_id, expires_at
    into v_status, v_owner, v_attempt, v_expires
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_status <> 'completed'
     or v_owner is distinct from v_d3
     or v_attempt is distinct from v_a3
     or v_expires is not null then
    raise exception 'CVHASH-03: la reserva no quedó completada correctamente';
  end if;

  -- Retry de un error reintentable con el mismo hash: el completado bloquea.
  update public.cv_documents
     set status = 'error', error_code = 'duplicate_file', file_sha256 = v_hash
   where id = v_d4;
  update public.cv_documents
     set status = 'processing', attempts = 2, attempt_id = v_a4b,
         error_code = null, file_sha256 = null,
         analysis_status = null, analysis_result = null, analysis_profile = null
   where id = v_d4;
  v_res := public.acquire_cv_hash_reservation(v_d4, v_a4b, v_hash);
  if v_res->>'status' <> 'duplicate' then
    raise exception 'CVHASH-03: el completado no bloqueó el reintento: %', v_res;
  end if;
  select state, document_id
    into v_status, v_owner
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_status <> 'completed' or v_owner is distinct from v_d3 then
    raise exception 'CVHASH-03: el reintento modificó la reserva completada';
  end if;

  -- Al sacar el completado de completed se libera el hash.
  update public.cv_documents
     set status = 'error', error_code = 'delete_pending'
   where id = v_d3;
  if exists (select 1 from public.cv_hash_reservations where file_sha256 = v_hash) then
    raise exception 'CVHASH-03: la reserva completada no se liberó al salir de completed';
  end if;
  v_res := public.acquire_cv_hash_reservation(v_d4, v_a4b, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-03: el reintento no pudo adquirir tras liberar: %', v_res;
  end if;

  raise notice 'CVHASH-03 OK';
end $$;

\echo 'CVHASH-04: un fallo libera la reserva y permite reintento'
do $$
declare
  v_d5 uuid := 'b1b1b1b1-0005-4005-8005-000000000005';
  v_d6 uuid := 'b1b1b1b1-0006-4006-8006-000000000006';
  v_a5 uuid := 'a1a1a1a1-0005-4005-8005-000000000005';
  v_a6 uuid := 'a1a1a1a1-0006-4006-8006-000000000006';
  v_hash text := repeat('3', 64);
  v_res jsonb;
begin
  insert into public.cv_documents (
    id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id
  ) values
    (
      v_d5, 'error-a.pdf',
      'b1b1b1b1-0005-4005-8005-000000000005/b2b2b2b2-0005-4005-8005-000000000005.pdf',
      'application/pdf', 1024, 'processing', 1, v_a5
    ),
    (
      v_d6, 'error-b.pdf',
      'b1b1b1b1-0006-4006-8006-000000000006/b2b2b2b2-0006-4006-8006-000000000006.pdf',
      'application/pdf', 1024, 'processing', 1, v_a6
    );

  v_res := public.acquire_cv_hash_reservation(v_d5, v_a5, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-04: no adquirió el primero: %', v_res;
  end if;

  update public.cv_documents
     set status = 'error', error_code = 'ai_request_failed', file_sha256 = v_hash
   where id = v_d5;
  if exists (select 1 from public.cv_hash_reservations where file_sha256 = v_hash) then
    raise exception 'CVHASH-04: el error no liberó la reserva';
  end if;

  v_res := public.acquire_cv_hash_reservation(v_d6, v_a6, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-04: el reintento no pudo adquirir: %', v_res;
  end if;

  raise notice 'CVHASH-04 OK';
end $$;

\echo 'CVHASH-05: reserva expirada con propietario vigente, propietario obsoleto y worker antiguo'
do $$
declare
  v_d7 uuid := 'b1b1b1b1-0007-4007-8007-000000000007';
  v_d8 uuid := 'b1b1b1b1-0008-4008-8008-000000000008';
  v_a7 uuid := 'a1a1a1a1-0007-4007-8007-000000000007';
  v_a8 uuid := 'a1a1a1a1-0008-4008-8008-000000000008';
  v_a8b uuid := 'a1a1a1a1-0088-4088-8088-000000000088';
  v_hash text := repeat('4', 64);
  v_res jsonb;
  v_status text;
  v_owner uuid;
  v_attempt uuid;
  v_rows int;
begin
  insert into public.cv_documents (
    id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id
  ) values
    (
      v_d7, 'stale-a.pdf',
      'b1b1b1b1-0007-4007-8007-000000000007/b2b2b2b2-0007-4007-8007-000000000007.pdf',
      'application/pdf', 1024, 'processing', 1, v_a7
    ),
    (
      v_d8, 'stale-b.pdf',
      'b1b1b1b1-0008-4008-8008-000000000008/b2b2b2b2-0008-4008-8008-000000000008.pdf',
      'application/pdf', 1024, 'processing', 1, v_a8
    );

  v_res := public.acquire_cv_hash_reservation(v_d7, v_a7, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-05: no adquirió D7: %', v_res;
  end if;

  -- La reserva expira, pero D7 sigue en processing con el mismo attempt_id y
  -- updated_at reciente (como tras authorizeAi): NO se puede robar.
  update public.cv_hash_reservations
     set expires_at = now() - interval '1 minute'
   where file_sha256 = v_hash;

  v_res := public.acquire_cv_hash_reservation(v_d8, v_a8, v_hash);
  if v_res->>'status' <> 'duplicate' then
    raise exception 'CVHASH-05: se robó la reserva a un propietario vigente: %', v_res;
  end if;
  select document_id, attempt_id
    into v_owner, v_attempt
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_owner is distinct from v_d7 or v_attempt is distinct from v_a7 then
    raise exception 'CVHASH-05: la reserva vigente cambió de propietario';
  end if;

  -- Ahora D7 sí está realmente obsoleto: su procesamiento superó los 15
  -- minutos desde updated_at. La reserva puede recuperarse.
  execute 'alter table public.cv_documents disable trigger cv_documents_updated_at';
  update public.cv_documents
     set updated_at = now() - interval '16 minutes'
   where id = v_d7;
  execute 'alter table public.cv_documents enable trigger cv_documents_updated_at';

  v_res := public.acquire_cv_hash_reservation(v_d8, v_a8, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-05: no sustituyó la reserva de un propietario obsoleto: %', v_res;
  end if;
  select document_id, attempt_id, state
    into v_owner, v_attempt, v_status
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_owner is distinct from v_d8
     or v_attempt is distinct from v_a8
     or v_status <> 'processing' then
    raise exception 'CVHASH-05: la reserva no pasó al propietario nuevo';
  end if;

  -- El worker antiguo de D7 no puede completar con la reserva de D8.
  begin
    update public.cv_documents
       set status = 'completed',
           file_sha256 = v_hash,
           analysis_status = 'ok',
           analysis_result = '{"schema_version":"cv-analysis-v1"}'::jsonb,
           analysis_profile = '{"schema_version":"cv-profile-v2"}'::jsonb
     where id = v_d7;
    raise exception 'CVHASH-05: el worker antiguo completó sin reserva';
  exception when raise_exception then
    if sqlerrm like '%worker antiguo completó%' then
      raise;
    end if;
  end;

  select status into v_status from public.cv_documents where id = v_d7;
  if v_status <> 'processing' then
    raise exception 'CVHASH-05: D7 cambió de estado tras el intento rechazado';
  end if;

  -- El error del worker antiguo no borra la reserva del propietario nuevo.
  update public.cv_documents
     set status = 'error', error_code = 'ai_request_failed', file_sha256 = v_hash
   where id = v_d7 and status = 'processing' and attempt_id = v_a7;

  select document_id, attempt_id
    into v_owner, v_attempt
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_owner is distinct from v_d8 or v_attempt is distinct from v_a8 then
    raise exception 'CVHASH-05: la reserva de D8 fue liberada por el worker antiguo';
  end if;

  -- Reclamo del mismo D8 con un intento nuevo: el trigger libera la reserva
  -- del intento anterior y el nuevo intento adquiere.
  update public.cv_documents
     set attempts = 2, attempt_id = v_a8b
   where id = v_d8;
  if exists (select 1 from public.cv_hash_reservations where file_sha256 = v_hash) then
    raise exception 'CVHASH-05: el nuevo intento no liberó la reserva anterior';
  end if;

  v_res := public.acquire_cv_hash_reservation(v_d8, v_a8b, v_hash);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-05: el nuevo intento no adquirió: %', v_res;
  end if;

  -- Un worker antiguo del mismo documento (intento A8) no puede completar ni
  -- marcar error sobre la reserva del intento posterior A8b.
  update public.cv_documents
     set status = 'completed',
         file_sha256 = v_hash,
         analysis_status = 'ok',
         analysis_result = '{"schema_version":"cv-analysis-v1"}'::jsonb,
         analysis_profile = '{"schema_version":"cv-profile-v2"}'::jsonb
   where id = v_d8 and status = 'processing' and attempt_id = v_a8;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'CVHASH-05: el worker antiguo completó el intento posterior';
  end if;

  update public.cv_documents
     set status = 'error', error_code = 'ai_request_failed', file_sha256 = v_hash
   where id = v_d8 and status = 'processing' and attempt_id = v_a8;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'CVHASH-05: el worker antiguo marcó error sobre el intento posterior';
  end if;

  select document_id, attempt_id, state
    into v_owner, v_attempt, v_status
    from public.cv_hash_reservations
   where file_sha256 = v_hash;
  if v_owner is distinct from v_d8
     or v_attempt is distinct from v_a8b
     or v_status <> 'processing' then
    raise exception 'CVHASH-05: el worker antiguo modificó la reserva nueva';
  end if;
  select status, attempt_id
    into v_status, v_attempt
    from public.cv_documents
   where id = v_d8;
  if v_status <> 'processing' or v_attempt is distinct from v_a8b then
    raise exception 'CVHASH-05: el documento D8 cambió por el worker antiguo';
  end if;

  raise notice 'CVHASH-05 OK';
end $$;

\echo 'CVHASH-06: documentos históricos sin hash y completados históricos'
do $$
declare
  v_d9 uuid := 'b1b1b1b1-0009-4009-8009-000000000009';
  v_d10 uuid := 'b1b1b1b1-0010-4010-8010-000000000010';
  v_d11 uuid := 'b1b1b1b1-0011-4011-8011-000000000011';
  v_d12 uuid := 'b1b1b1b1-0012-4012-8012-000000000012';
  v_a11 uuid := 'a1a1a1a1-0011-4011-8011-000000000011';
  v_a12 uuid := 'a1a1a1a1-0012-4012-8012-000000000012';
  v_hash_legacy text := repeat('6', 64);
  v_hash_new text := repeat('5', 64);
  v_res jsonb;
  v_n int;
begin
  insert into public.cv_documents (
    id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id, file_sha256
  ) values
    (
      v_d9, 'legacy-null.pdf',
      'b1b1b1b1-0009-4009-8009-000000000009/b2b2b2b2-0009-4009-8009-000000000009.pdf',
      'application/pdf', 1024, 'completed', 1, null, null
    ),
    (
      v_d10, 'legacy-hash.pdf',
      'b1b1b1b1-0010-4010-8010-000000000010/b2b2b2b2-0010-4010-8010-000000000010.pdf',
      'application/pdf', 1024, 'completed', 1, null, v_hash_legacy
    ),
    (
      v_d11, 'legacy-dup.pdf',
      'b1b1b1b1-0011-4011-8011-000000000011/b2b2b2b2-0011-4011-8011-000000000011.pdf',
      'application/pdf', 1024, 'processing', 1, v_a11, null
    ),
    (
      v_d12, 'nuevo.pdf',
      'b1b1b1b1-0012-4012-8012-000000000012/b2b2b2b2-0012-4012-8012-000000000012.pdf',
      'application/pdf', 1024, 'processing', 1, v_a12, null
    );

  select count(*) into v_n
    from public.cv_documents
   where id = v_d9 and status = 'completed' and file_sha256 is null;
  if v_n <> 1 then
    raise exception 'CVHASH-06: el documento histórico sin hash no es consultable';
  end if;

  v_res := public.acquire_cv_hash_reservation(v_d11, v_a11, v_hash_legacy);
  if v_res->>'status' <> 'duplicate' then
    raise exception 'CVHASH-06: un completado histórico con hash no bloqueó: %', v_res;
  end if;
  if exists (select 1 from public.cv_hash_reservations where file_sha256 = v_hash_legacy) then
    raise exception 'CVHASH-06: se creó reserva para un completado histórico';
  end if;

  v_res := public.acquire_cv_hash_reservation(v_d12, v_a12, v_hash_new);
  if v_res->>'status' <> 'acquired' then
    raise exception 'CVHASH-06: un hash nuevo no pudo adquirir: %', v_res;
  end if;

  raise notice 'CVHASH-06 OK';
end $$;

rollback;

\echo 'CVHASH-07: la migración es idempotente al reejecutarse'
begin;
\ir ../../supabase/migrations/20261214150000_add_cv_hash_reservations.sql
rollback;

-- Limpieza de los fixtures comprometidos de la prueba concurrente.
delete from public.cv_documents where id::text like 'b1b1b1b1-%';
delete from public.hr_candidates where id::text like 'd1d1d1d1-%';

\echo 'TESTS 79 OK'
