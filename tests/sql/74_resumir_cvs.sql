-- ============================================================
-- 74_resumir_cvs.sql
-- Resumir CVs: acceso exclusivo de RH, RLS, Storage y restricciones.
-- Incluye el contrato JSON de additional corregido por
-- 20261212013000_fix_cv_documents_additional_object.sql.
-- Solo PostgreSQL local. Orden: ... -> 73 -> 74.
-- ============================================================

\set ON_ERROR_STOP on

-- Barrera de seguridad: solo portal_test por TCP local.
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

-- Limpieza de restos de una ejecución anterior (solo ids propios).
delete from public.cv_documents where id::text like 'a0a0a0a0-%';
delete from storage.objects where bucket_id in ('hr-cvs', 'cv-test-other') and name like 'a0a0a0a0-%';
delete from storage.objects where bucket_id = 'cv-test-other';
delete from storage.buckets where id = 'cv-test-other';
delete from public.profiles where id::text like 'c0c0c0c0-%';
delete from auth.users where id::text like 'c0c0c0c0-%';
drop schema if exists evil cascade;

\echo 'CV-01: estructura, trigger, bucket y funcion'
do $$
declare
  v_rls boolean;
  v_cfg text[];
  v_sd boolean;
  n int;
  r record;
begin
  if to_regclass('public.cv_documents') is null then
    raise exception 'CV-01: falta public.cv_documents';
  end if;

  select relrowsecurity into v_rls from pg_class where oid = 'public.cv_documents'::regclass;
  if v_rls is not true then raise exception 'CV-01: RLS desactivada'; end if;

  select count(*) into n
  from pg_indexes
  where schemaname = 'public' and tablename = 'cv_documents'
    and indexname in ('cv_documents_created_idx', 'cv_documents_status_idx');
  if n <> 2 then raise exception 'CV-01: indices %, esperados 2', n; end if;

  select count(*) into n
  from pg_trigger
  where tgrelid = 'public.cv_documents'::regclass
    and tgname = 'cv_documents_updated_at'
    and not tgisinternal
    and tgfoid = 'public.set_updated_at()'::regprocedure;
  if n <> 1 then raise exception 'CV-01: trigger %', n; end if;

  select * into r from storage.buckets where id = 'hr-cvs';
  if not found then raise exception 'CV-01: falta bucket hr-cvs'; end if;
  if r.public then raise exception 'CV-01: bucket publico'; end if;
  if r.file_size_limit <> 10485760 then raise exception 'CV-01: limite %', r.file_size_limit; end if;
  if array_length(r.allowed_mime_types, 1) <> 2 then raise exception 'CV-01: mimes %', r.allowed_mime_types; end if;

  select proconfig, prosecdef into v_cfg, v_sd
  from pg_proc where oid = 'public.is_cv_hr()'::regprocedure;
  if not v_sd then raise exception 'CV-01: is_cv_hr sin security definer'; end if;
  if v_cfg is null or not exists (
    select 1 from unnest(v_cfg) c where c in ('search_path=', 'search_path=""')
  ) then
    raise exception 'CV-01: search_path %', v_cfg;
  end if;

  raise notice 'CV-01 OK';
end $$;

\echo 'CV-02: permisos de tabla, funcion y policies'
do $$
declare n int;
begin
  if not has_function_privilege('authenticated', 'public.is_cv_hr()', 'EXECUTE') then
    raise exception 'CV-02: authenticated sin EXECUTE';
  end if;
  if has_function_privilege('anon', 'public.is_cv_hr()', 'EXECUTE') then
    raise exception 'CV-02: anon con EXECUTE';
  end if;
  if has_function_privilege('service_role', 'public.is_cv_hr()', 'EXECUTE') then
    raise exception 'CV-02: service_role con EXECUTE';
  end if;
  if exists (
    select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.is_cv_hr()'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ) then
    raise exception 'CV-02: PUBLIC conserva EXECUTE';
  end if;

  if not has_table_privilege('authenticated', 'public.cv_documents', 'SELECT') then
    raise exception 'CV-02: authenticated sin SELECT';
  end if;
  if has_table_privilege('authenticated', 'public.cv_documents', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_documents', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_documents', 'DELETE') then
    raise exception 'CV-02: authenticated con DML';
  end if;
  if has_table_privilege('anon', 'public.cv_documents', 'SELECT') then
    raise exception 'CV-02: anon con SELECT';
  end if;
  if exists (
    select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where c.oid = 'public.cv_documents'::regclass and a.grantee = 0
  ) then
    raise exception 'CV-02: PUBLIC con privilegios en la tabla';
  end if;

  select count(*) into n from pg_policies
  where schemaname = 'public' and tablename = 'cv_documents'
    and cmd = 'SELECT' and 'authenticated' = any(roles) and qual like '%is_cv_hr%';
  if n <> 1 then raise exception 'CV-02: policy tabla %', n; end if;

  select count(*) into n from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'hr_cvs_storage_read'
    and cmd = 'SELECT' and 'authenticated' = any(roles) and qual like '%hr-cvs%';
  if n <> 1 then raise exception 'CV-02: policy storage %', n; end if;

  select count(*) into n from pg_policies
  where schemaname = 'public' and tablename = 'cv_documents' and cmd <> 'SELECT';
  if n <> 0 then raise exception 'CV-02: policies de escritura %', n; end if;

  raise notice 'CV-02 OK';
end $$;

\echo 'CV-03: usuarios ficticios'
insert into auth.users (id, email, raw_user_meta_data) values
  ('c0c0c0c0-0001-4001-8001-000000000001', 'cv.rh.admin@example.test',   '{"name":"CV RH Admin"}'::jsonb),
  ('c0c0c0c0-0002-4002-8002-000000000002', 'cv.rh.member@example.test',  '{"name":"CV RH Miembro"}'::jsonb),
  ('c0c0c0c0-0003-4003-8003-000000000003', 'cv.superadmin@example.test', '{"name":"CV Superadmin"}'::jsonb),
  ('c0c0c0c0-0004-4004-8004-000000000004', 'cv.it@example.test',         '{"name":"CV IT"}'::jsonb),
  ('c0c0c0c0-0005-4005-8005-000000000005', 'cv.general@example.test',    '{"name":"CV General"}'::jsonb),
  ('c0c0c0c0-0006-4006-8006-000000000006', 'cv.rh.inactive@example.test','{"name":"CV RH Inactivo"}'::jsonb);

update public.profiles p
   set role = v.v_role,
       department = v.v_department,
       active = v.v_active,
       is_super_admin = v.v_super
  from (values
    ('c0c0c0c0-0001-4001-8001-000000000001'::uuid, 'admin',  'hr',      true,  false),
    ('c0c0c0c0-0002-4002-8002-000000000002'::uuid, 'member', 'hr',      true,  false),
    ('c0c0c0c0-0003-4003-8003-000000000003'::uuid, 'admin',  'hr',      true,  true),
    ('c0c0c0c0-0004-4004-8004-000000000004'::uuid, 'member', 'it',      true,  false),
    ('c0c0c0c0-0005-4005-8005-000000000005'::uuid, 'member', 'general', true,  false),
    ('c0c0c0c0-0006-4006-8006-000000000006'::uuid, 'member', 'hr',      false, false)
  ) as v(id, v_role, v_department, v_active, v_super)
 where p.id = v.id;

\echo 'CV-04: fila y objeto validos + trigger'
insert into public.cv_documents (
  id, uploaded_by, original_file_name, storage_path, mime_type, size_bytes,
  status, candidate_name, summary, experience, education, skills, additional,
  created_at, updated_at
) values (
  'a0a0a0a0-0001-4001-8001-000000000001',
  'c0c0c0c0-0002-4002-8002-000000000002',
  'cv-ficticio.pdf',
  'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-0001-4001-8001-000000000001.pdf',
  'application/pdf',
  2048,
  'completed',
  'Candidata Ficticia',
  'Resumen ficticio de prueba. No contiene datos reales.',
  '[{"empresa":"ACME","puesto":"Analista"}]'::jsonb,
  '[{"institucion":"Universidad Ficticia"}]'::jsonb,
  '{"tecnicos":["SQL"]}'::jsonb,
  '{"languages":["Español"],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb,
  timestamptz '2000-01-01 00:00:00+00',
  timestamptz '2000-01-01 00:00:00+00'
);

insert into storage.objects (bucket_id, name, owner)
values ('hr-cvs', 'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-0001-4001-8001-000000000001.pdf',
        'c0c0c0c0-0002-4002-8002-000000000002');

update public.cv_documents
   set candidate_name = 'Candidata Ficticia (actualizada)'
 where id = 'a0a0a0a0-0001-4001-8001-000000000001';

do $$
declare v_updated timestamptz;
declare v_created timestamptz;
begin
  select updated_at, created_at into v_updated, v_created
  from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if v_updated <= v_created then
    raise exception 'CV-04: trigger no actualizo updated_at';
  end if;
  raise notice 'CV-04 OK';
end $$;

\echo 'CV-04b: defaults JSON y contrato de additional'
do $$
declare
  v_additional jsonb;
  v_experience jsonb;
  v_education jsonb;
  v_skills jsonb;
begin
  insert into public.cv_documents (
    id, uploaded_by, original_file_name, storage_path, mime_type, size_bytes
  ) values (
    'a0a0a0a0-0004-4004-8004-000000000004',
    'c0c0c0c0-0002-4002-8002-000000000002',
    'cv-default.pdf',
    'a0a0a0a0-0004-4004-8004-000000000004/b0b0b0b0-0004-4004-8004-000000000004.pdf',
    'application/pdf',
    1024
  )
  returning additional, experience, education, skills
  into v_additional, v_experience, v_education, v_skills;

  if v_additional is distinct from '{}'::jsonb then
    raise exception 'CV-04b: default additional %, esperado {}', v_additional;
  end if;
  if v_experience is distinct from '[]'::jsonb then
    raise exception 'CV-04b: default experience %, esperado []', v_experience;
  end if;
  if v_education is distinct from '[]'::jsonb then
    raise exception 'CV-04b: default education %, esperado []', v_education;
  end if;
  if v_skills is distinct from '{}'::jsonb then
    raise exception 'CV-04b: default skills %, esperado {}', v_skills;
  end if;

  raise notice 'CV-04b OK';
end $$;

\echo 'CV-04c: normalizacion segura de additional'
create temporary table cv_additional_normalization_test (
  id int primary key,
  additional jsonb
);

insert into cv_additional_normalization_test (id, additional) values
  (1, '{"languages":["Español"],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb),
  (2, '[]'::jsonb),
  (3, '"texto"'::jsonb),
  (4, null);

update cv_additional_normalization_test
   set additional = '{}'::jsonb
 where additional is null
    or jsonb_typeof(additional) <> 'object';

do $$
declare
  v_kept jsonb;
  v_normalized int;
begin
  select additional into v_kept
  from cv_additional_normalization_test where id = 1;
  if v_kept is distinct from '{"languages":["Español"],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}'::jsonb then
    raise exception 'CV-04c: objeto valido no conservado: %', v_kept;
  end if;

  select count(*) into v_normalized
  from cv_additional_normalization_test
  where id in (2, 3, 4) and additional = '{}'::jsonb;
  if v_normalized <> 3 then
    raise exception 'CV-04c: normalizados %, esperados 3', v_normalized;
  end if;

  raise notice 'CV-04c OK';
end $$;

drop table cv_additional_normalization_test;

\echo 'CV-05: matriz de autorizacion'
set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0001-4001-8001-000000000001';
do $$
declare n int;
begin
  if not public.is_cv_hr() then raise exception 'CV-05.1 RH admin: false'; end if;
  select count(*) into n from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if n <> 1 then raise exception 'CV-05.1 RH admin: % filas', n; end if;
  select count(*) into n from storage.objects
   where bucket_id = 'hr-cvs' and name = 'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-0001-4001-8001-000000000001.pdf';
  if n <> 1 then raise exception 'CV-05.1 RH admin: % objetos', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0002-4002-8002-000000000002';
do $$
declare n int;
begin
  if not public.is_cv_hr() then raise exception 'CV-05.2 RH miembro: false'; end if;
  select count(*) into n from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if n <> 1 then raise exception 'CV-05.2 RH miembro: % filas', n; end if;
  select count(*) into n from storage.objects
   where bucket_id = 'hr-cvs' and name = 'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-0001-4001-8001-000000000001.pdf';
  if n <> 1 then raise exception 'CV-05.2 RH miembro: % objetos', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0003-4003-8003-000000000003';
do $$
declare n int;
begin
  if public.is_cv_hr() then raise exception 'CV-05.3 superadmin: true'; end if;
  select count(*) into n from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if n <> 0 then raise exception 'CV-05.3 superadmin: % filas', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-cvs';
  if n <> 0 then raise exception 'CV-05.3 superadmin: % objetos', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0004-4004-8004-000000000004';
do $$
declare n int;
begin
  if public.is_cv_hr() then raise exception 'CV-05.4 IT: true'; end if;
  select count(*) into n from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if n <> 0 then raise exception 'CV-05.4 IT: % filas', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-cvs';
  if n <> 0 then raise exception 'CV-05.4 IT: % objetos', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0005-4005-8005-000000000005';
do $$
declare n int;
begin
  if public.is_cv_hr() then raise exception 'CV-05.5 General: true'; end if;
  select count(*) into n from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if n <> 0 then raise exception 'CV-05.5 General: % filas', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-cvs';
  if n <> 0 then raise exception 'CV-05.5 General: % objetos', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0006-4006-8006-000000000006';
do $$
declare n int;
begin
  if public.is_cv_hr() then raise exception 'CV-05.6 RH inactivo: true'; end if;
  select count(*) into n from public.cv_documents where id = 'a0a0a0a0-0001-4001-8001-000000000001';
  if n <> 0 then raise exception 'CV-05.6 RH inactivo: % filas', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-cvs';
  if n <> 0 then raise exception 'CV-05.6 RH inactivo: % objetos', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;

\echo 'CV-06: cambios de perfil revocan acceso'
update public.profiles set department = 'it' where id = 'c0c0c0c0-0002-4002-8002-000000000002';
set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0002-4002-8002-000000000002';
do $$
begin
  if public.is_cv_hr() then raise exception 'CV-06.1 cambio de area no revoco'; end if;
end $$;
reset role;
reset request.jwt.claim.sub;
update public.profiles set department = 'hr' where id = 'c0c0c0c0-0002-4002-8002-000000000002';

update public.profiles set active = false where id = 'c0c0c0c0-0002-4002-8002-000000000002';
set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0002-4002-8002-000000000002';
do $$
begin
  if public.is_cv_hr() then raise exception 'CV-06.2 desactivacion no revoco'; end if;
end $$;
reset role;
reset request.jwt.claim.sub;
update public.profiles set active = true where id = 'c0c0c0c0-0002-4002-8002-000000000002';

update public.profiles set is_super_admin = true where id = 'c0c0c0c0-0001-4001-8001-000000000001';
set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0001-4001-8001-000000000001';
do $$
begin
  if public.is_cv_hr() then raise exception 'CV-06.3 superadmin no revoco'; end if;
end $$;
reset role;
reset request.jwt.claim.sub;
update public.profiles set is_super_admin = false where id = 'c0c0c0c0-0001-4001-8001-000000000001';

\echo 'CV-06 OK'

\echo 'CV-07: authenticated no escribe tabla ni Storage'
set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0002-4002-8002-000000000002';
do $$
declare n int;
begin
  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'x.pdf',
            'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-ffff-4fff-8fff-ffffffffffff.pdf',
            'application/pdf', 10);
    raise exception 'CV-07.1 INSERT tabla permitido';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.cv_documents set candidate_name = 'x';
    raise exception 'CV-07.2 UPDATE tabla permitido';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.cv_documents;
    raise exception 'CV-07.3 DELETE tabla permitido';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into storage.objects (bucket_id, name)
    values ('hr-cvs', 'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-ffff-4fff-8fff-ffffffffffff.pdf');
    raise exception 'CV-07.4 INSERT Storage permitido';
  exception when insufficient_privilege then null;
  end;

  update storage.objects set name = name where bucket_id = 'hr-cvs';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'CV-07.5 UPDATE Storage afecto %', n; end if;

  delete from storage.objects where bucket_id = 'hr-cvs';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'CV-07.6 DELETE Storage afecto %', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;
\echo 'CV-07 OK'

\echo 'CV-08: aislamiento entre buckets'
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cv-test-other', 'cv-test-other', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;
insert into storage.objects (bucket_id, name)
values ('cv-test-other', 'a0a0a0a0-0001-4001-8001-000000000001/otro.pdf');

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0002-4002-8002-000000000002';
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'hr-cvs';
  if n <> 1 then raise exception 'CV-08.1 HR ve % objetos de hr-cvs', n; end if;

  select count(*) into n from storage.objects where bucket_id = 'cv-test-other';
  if n <> 0 then raise exception 'CV-08.2 HR ve % objetos de otro bucket', n; end if;
end $$;
reset role;
reset request.jwt.claim.sub;
\echo 'CV-08 OK'

\echo 'CV-09: search_path no secuestra is_cv_hr'
create schema evil;
create table evil.profiles (
  id uuid primary key,
  active boolean,
  department text,
  role text,
  is_super_admin boolean
);
insert into evil.profiles values ('c0c0c0c0-0004-4004-8004-000000000004', true, 'hr', 'member', false);

set role authenticated;
set request.jwt.claim.sub = 'c0c0c0c0-0004-4004-8004-000000000004';
set search_path = evil, public;
do $$
begin
  if public.is_cv_hr() then
    raise exception 'CV-09: search_path secuestro is_cv_hr';
  end if;
end $$;
reset search_path;
reset role;
reset request.jwt.claim.sub;
\echo 'CV-09 OK'

\echo 'CV-10: limites validos'
set role service_role;
do $$
begin
  insert into public.cv_documents (
    id, uploaded_by, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, error_code, candidate_name, summary
  ) values (
    'a0a0a0a0-0002-4002-8002-000000000002',
    'c0c0c0c0-0002-4002-8002-000000000002',
    repeat('a', 251) || '.pdf',
    'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0002-4002-8002-000000000002.pdf',
    'application/pdf',
    10485760,
    'pending',
    10,
    repeat('e', 60),
    repeat('n', 160),
    repeat('s', 12000)
  );
  raise notice 'CV-10 OK limites aceptados';
end $$;
reset role;

\echo 'CV-11: validaciones negativas'
set role service_role;
do $$
begin
  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0001-4001-8001-00000000000/b0b0b0b0-0001-4001-8001-000000000001.pdf',
            'application/pdf', 10);
    raise exception 'CV-11.1 UUID corto aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.doc',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000003.doc',
            'application/pdf', 10);
    raise exception 'CV-11.2 .doc aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf.exe',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000003.pdf.exe',
            'application/pdf', 10);
    raise exception 'CV-11.3 .pdf.exe aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.doc',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000004.pdf',
            'application/msword', 10);
    raise exception 'CV-11.4 MIME .doc aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000005.pdf',
            'application/pdf', 10485761);
    raise exception 'CV-11.5 mas de 10 MiB aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000006.pdf',
            'application/pdf', 0);
    raise exception 'CV-11.6 tamano cero aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000007.pdf',
            'application/pdf', -1);
    raise exception 'CV-11.7 tamano negativo aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, status)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000008.pdf',
            'application/pdf', 10, 'archivado');
    raise exception 'CV-11.8 estado invalido aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, experience)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000009.pdf',
            'application/pdf', 10, '{}'::jsonb);
    raise exception 'CV-11.9 experience objeto aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, skills)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000010.pdf',
            'application/pdf', 10, '[]'::jsonb);
    raise exception 'CV-11.10 skills array aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, attempts)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000011.pdf',
            'application/pdf', 10, 11);
    raise exception 'CV-11.11 intentos 11 aceptados';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, candidate_name, summary, error_code)
    values ('c0c0c0c0-0002-4002-8002-000000000002', repeat('a', 252) || '.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000012.pdf',
            'application/pdf', 10, repeat('n', 161), repeat('s', 12001), repeat('e', 61));
    raise exception 'CV-11.12 nombre/resumen/error largos aceptados';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, additional)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000014.pdf',
            'application/pdf', 10, '[]'::jsonb);
    raise exception 'CV-11.13 additional array aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, additional)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000015.pdf',
            'application/pdf', 10, '"texto"'::jsonb);
    raise exception 'CV-11.14 additional escalar aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, additional)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000016.pdf',
            'application/pdf', 10, 'null'::jsonb);
    raise exception 'CV-11.15 additional null aceptado';
  exception when check_violation then null;
  end;

  begin
    insert into public.cv_documents (uploaded_by, original_file_name, storage_path, mime_type, size_bytes, education)
    values ('c0c0c0c0-0002-4002-8002-000000000002', 'neg.pdf',
            'a0a0a0a0-0002-4002-8002-000000000002/b0b0b0b0-0003-4003-8003-000000000017.pdf',
            'application/pdf', 10, '{}'::jsonb);
    raise exception 'CV-11.16 education objeto aceptado';
  exception when check_violation then null;
  end;

  raise notice 'CV-11 OK 16 validaciones negativas';
end $$;
reset role;

\echo 'CV-12: borrar perfil conserva el CV'
insert into auth.users (id, email, raw_user_meta_data)
values ('c0c0c0c0-0007-4007-8007-000000000007', 'cv.uploader@example.test', '{"name":"CV Uploader"}'::jsonb);
update public.profiles
   set department = 'hr', active = true
 where id = 'c0c0c0c0-0007-4007-8007-000000000007';

insert into public.cv_documents (
  id, uploaded_by, original_file_name, storage_path, mime_type, size_bytes
) values (
  'a0a0a0a0-0003-4003-8003-000000000003',
  'c0c0c0c0-0007-4007-8007-000000000007',
  'cv-uploader.pdf',
  'a0a0a0a0-0003-4003-8003-000000000003/b0b0b0b0-0003-4003-8003-000000000013.pdf',
  'application/pdf',
  1024
);

delete from auth.users where id = 'c0c0c0c0-0007-4007-8007-000000000007';

do $$
declare v_uploaded uuid;
begin
  select uploaded_by into v_uploaded
  from public.cv_documents where id = 'a0a0a0a0-0003-4003-8003-000000000003';
  if not found then raise exception 'CV-12: el CV desaparecio al borrar el perfil'; end if;
  if v_uploaded is not null then raise exception 'CV-12: uploaded_by no quedo NULL'; end if;
  raise notice 'CV-12 OK';
end $$;

\echo 'CV-13: conteo final'
do $$
declare n int;
begin
  select count(*) into n
  from public.cv_documents
  where id in (
    'a0a0a0a0-0001-4001-8001-000000000001',
    'a0a0a0a0-0002-4002-8002-000000000002',
    'a0a0a0a0-0003-4003-8003-000000000003'
  );
  if n <> 3 then raise exception 'CV-13: filas %, esperadas 3', n; end if;
  raise notice 'CV-13 OK';
end $$;

rollback;

\echo 'TESTS 74 OK'
