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

-- Concurrencia real local con dblink (solo portal_test; nunca Supabase).
create extension if not exists dblink;

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('c2c2c2c2-0001-4001-8001-000000000001', 'merge.rh.admin@example.test', '{"name":"Merge RH Admin"}'::jsonb),
  ('c2c2c2c2-0002-4002-8002-000000000002', 'merge.general@example.test', '{"name":"Merge General"}'::jsonb);

update public.profiles
   set role = 'admin', department = 'hr', active = true, is_super_admin = false
 where id = 'c2c2c2c2-0001-4001-8001-000000000001';
update public.profiles
   set role = 'member', department = 'general', active = true, is_super_admin = false
 where id = 'c2c2c2c2-0002-4002-8002-000000000002';

select set_config(
  'request.jwt.claims',
  '{"sub":"c2c2c2c2-0001-4001-8001-000000000001","role":"authenticated"}',
  true
);

insert into public.hr_candidates (id, created_by, profile_overrides) values
  ('d2d2d2d2-0001-4001-8001-000000000001', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
  ('d2d2d2d2-0002-4002-8002-000000000002', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
  ('d2d2d2d2-0003-4003-8003-000000000003', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
  ('d2d2d2d2-0004-4004-8004-000000000004', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
  ('d2d2d2d2-0005-4005-8005-000000000005', 'c2c2c2c2-0001-4001-8001-000000000001', '{"candidate.email":"source@example.test","summary":"Resumen origen"}'::jsonb),
  ('d2d2d2d2-0006-4006-8006-000000000006', 'c2c2c2c2-0001-4001-8001-000000000001', '{"candidate.email":"target@example.test"}'::jsonb),
  ('d2d2d2d2-0007-4007-8007-000000000007', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
  ('d2d2d2d2-0008-4008-8008-000000000008', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
  ('d2d2d2d2-0009-4009-8009-000000000009', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb);

insert into public.cv_documents (
  id, uploaded_by, candidate_id, original_file_name, storage_path,
  mime_type, size_bytes, status, attempts, attempt_id,
  analysis_status, analysis_profile
) values
  ('e2e2e2e2-0001-4001-8001-000000000001','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0001-4001-8001-000000000001','a.pdf','e2e2e2e2-0001-4001-8001-000000000001/f2f2f2f2-0001-4001-8001-000000000001.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0001-4001-8001-000000000001','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"A","email":"a@example.test"},"summary":"A","experience":[{"company":"A1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0002-4002-8002-000000000002','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0002-4002-8002-000000000002','b.pdf','e2e2e2e2-0002-4002-8002-000000000002/f2f2f2f2-0002-4002-8002-000000000002.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0002-4002-8002-000000000002','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"B","email":"b@example.test"},"summary":"B","experience":[{"company":"B1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0003-4003-8003-000000000003','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0003-4003-8003-000000000003','c.pdf','e2e2e2e2-0003-4003-8003-000000000003/f2f2f2f2-0003-4003-8003-000000000003.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0003-4003-8003-000000000003','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"C"},"summary":"C","experience":[{"company":"C1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0004-4004-8004-000000000004','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0004-4004-8004-000000000004','d.pdf','e2e2e2e2-0004-4004-8004-000000000004/f2f2f2f2-0004-4004-8004-000000000004.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0004-4004-8004-000000000004','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"D"},"summary":"D","experience":[{"company":"D1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0005-4005-8005-000000000005','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0005-4005-8005-000000000005','e.pdf','e2e2e2e2-0005-4005-8005-000000000005/f2f2f2f2-0005-4005-8005-000000000005.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0005-4005-8005-000000000005','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"E","email":"e@example.test"},"summary":"E base","experience":[{"company":"E1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0006-4006-8006-000000000006','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0006-4006-8006-000000000006','f.pdf','e2e2e2e2-0006-4006-8006-000000000006/f2f2f2f2-0006-4006-8006-000000000006.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0006-4006-8006-000000000006','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"F","email":"f@example.test"},"summary":"F base","experience":[{"company":"F1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0007-4007-8007-000000000007','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0007-4007-8007-000000000007','g.pdf','e2e2e2e2-0007-4007-8007-000000000007/f2f2f2f2-0007-4007-8007-000000000007.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0007-4007-8007-000000000007','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"G"},"summary":"G","experience":[{"company":"G1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0008-4008-8008-000000000008','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0008-4008-8008-000000000008','h.pdf','e2e2e2e2-0008-4008-8008-000000000008/f2f2f2f2-0008-4008-8008-000000000008.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0008-4008-8008-000000000008','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"H"},"summary":"H","experience":[{"company":"H1"}],"education":[],"skills":{},"additional":{}}'),
  ('e2e2e2e2-0009-4009-8009-000000000009','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0009-4009-8009-000000000009','i.pdf','e2e2e2e2-0009-4009-8009-000000000009/f2f2f2f2-0009-4009-8009-000000000009.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0009-4009-8009-000000000009','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"I"},"summary":"I","experience":[{"company":"I1"}],"education":[],"skills":{},"additional":{}}');

update public.hr_candidates set current_document_id = 'e2e2e2e2-0001-4001-8001-000000000001' where id = 'd2d2d2d2-0001-4001-8001-000000000001';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0002-4002-8002-000000000002' where id = 'd2d2d2d2-0002-4002-8002-000000000002';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0003-4003-8003-000000000003' where id = 'd2d2d2d2-0003-4003-8003-000000000003';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0004-4004-8004-000000000004' where id = 'd2d2d2d2-0004-4004-8004-000000000004';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0005-4005-8005-000000000005' where id = 'd2d2d2d2-0005-4005-8005-000000000005';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0006-4006-8006-000000000006' where id = 'd2d2d2d2-0006-4006-8006-000000000006';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0007-4007-8007-000000000007' where id = 'd2d2d2d2-0007-4007-8007-000000000007';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0008-4008-8008-000000000008' where id = 'd2d2d2d2-0008-4008-8008-000000000008';
update public.hr_candidates set current_document_id = 'e2e2e2e2-0009-4009-8009-000000000009' where id = 'd2d2d2d2-0009-4009-8009-000000000009';

-- 1. SHA-256 determinista
do $$
declare
  v_a text;
  v_b text;
begin
  v_a := public.cv_merge_sha256('{"b": 2, "a": 1}'::jsonb);
  v_b := public.cv_merge_sha256('{"a": 1, "b": 2}'::jsonb);
  if v_a is distinct from v_b or v_a !~ '^[0-9a-f]{64}$' then
    raise exception 'SHA-256 no determinista o formato inválido: % / %', v_a, v_b;
  end if;
end $$;

-- 2. Fusión simple A -> B (vigente destino)
do $$
declare
  v_preview jsonb;
  v_result jsonb;
  v_source public.hr_candidates%rowtype;
  v_target public.hr_candidates%rowtype;
  v_doc public.cv_documents%rowtype;
  v_event public.cv_candidate_merges%rowtype;
begin
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0001-4001-8001-000000000001',
    'd2d2d2d2-0002-4002-8002-000000000002',
    'e2e2e2e2-0002-4002-8002-000000000002'
  );
  if v_preview->'blockers' <> '[]'::jsonb then
    raise exception 'fusión simple: blockers inesperados %', v_preview->'blockers';
  end if;

  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0001-4001-8001-000000000001',
    'd2d2d2d2-0002-4002-8002-000000000002',
    'e2e2e2e2-0002-4002-8002-000000000002',
    '{}'::jsonb,
    v_preview->'expected'
  );
  if coalesce((v_result->>'ok')::boolean, false) is not true then
    raise exception 'fusión simple: respuesta inválida %', v_result;
  end if;

  select * into v_source from public.hr_candidates where id = 'd2d2d2d2-0001-4001-8001-000000000001';
  select * into v_target from public.hr_candidates where id = 'd2d2d2d2-0002-4002-8002-000000000002';
  if v_source.merged_into_candidate_id is distinct from v_target.id or v_source.current_document_id is not null then
    raise exception 'fusión simple: origen mal marcado';
  end if;
  if v_target.current_document_id is distinct from 'e2e2e2e2-0002-4002-8002-000000000002' then
    raise exception 'fusión simple: vigente destino incorrecto';
  end if;

  select * into v_doc from public.cv_documents where id = 'e2e2e2e2-0001-4001-8001-000000000001';
  if v_doc.candidate_id is distinct from v_target.id then
    raise exception 'fusión simple: documento no reasignado';
  end if;
  if v_doc.analysis_profile is null or v_doc.analysis_status <> 'ok' then
    raise exception 'fusión simple: análisis perdido';
  end if;

  select * into v_event from public.cv_candidate_merges where id = (v_result->>'merge_id')::uuid;
  if v_event.source_candidate_id is distinct from v_source.id
     or v_event.target_candidate_id is distinct from v_target.id
     or v_event.merged_by is distinct from 'c2c2c2c2-0001-4001-8001-000000000001'::uuid
     or v_event.merged_at is distinct from v_source.merged_at
     or v_event.source_current_document_id is distinct from 'e2e2e2e2-0001-4001-8001-000000000001'::uuid
     or v_event.target_current_document_id is distinct from v_target.current_document_id
     or v_event.resulting_current_document_id is distinct from v_target.current_document_id
     or v_event.expected_snapshot->'base'->>'document_id' is distinct from v_target.current_document_id::text
     or jsonb_array_length(v_event.documents) <> 1
     or (v_event.documents->0->>'document_id')::uuid is distinct from v_doc.id
     or (v_event.documents->0->>'was_current')::boolean is not true
     or (v_event.documents->0->>'is_current_after')::boolean is not false
     or v_event.decisions->>'current_document_id' is distinct from v_target.current_document_id::text
     or v_event.decisions->>'base_candidate_id' is distinct from v_target.id::text
     or v_event.source_profile_overrides is distinct from '{}'::jsonb
     or v_event.target_profile_overrides is distinct from '{}'::jsonb
     or v_event.resulting_profile_overrides is distinct from '{}'::jsonb then
    raise exception 'fusión simple: evento/snapshot incompleto %', to_jsonb(v_event);
  end if;
  if v_doc.storage_path is distinct from 'e2e2e2e2-0001-4001-8001-000000000001/f2f2f2f2-0001-4001-8001-000000000001.pdf'
     or v_doc.original_file_name is distinct from 'a.pdf'
     or v_doc.uploaded_by is distinct from 'c2c2c2c2-0001-4001-8001-000000000001'::uuid
     or v_doc.mime_type is distinct from 'application/pdf'
     or v_doc.size_bytes <> 1024
     or v_doc.attempts <> 1
     or v_doc.attempt_id is distinct from 'a2a2a2a2-0001-4001-8001-000000000001'::uuid
     or v_doc.replaces_document_id is not null
     or v_doc.analysis_profile->'candidate'->>'full_name' is distinct from 'A' then
    raise exception 'fusión simple: documento alterado en campos preservados';
  end if;
end $$;

-- 3. Elegir documento vigente de la ficha origen
do $$
declare
  v_preview jsonb;
  v_result jsonb;
  v_target public.hr_candidates%rowtype;
begin
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0003-4003-8003-000000000003',
    'd2d2d2d2-0004-4004-8004-000000000004',
    'e2e2e2e2-0003-4003-8003-000000000003'
  );
  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0003-4003-8003-000000000003',
    'd2d2d2d2-0004-4004-8004-000000000004',
    'e2e2e2e2-0003-4003-8003-000000000003',
    '{}'::jsonb,
    v_preview->'expected'
  );
  select * into v_target from public.hr_candidates where id = 'd2d2d2d2-0004-4004-8004-000000000004';
  if v_target.current_document_id is distinct from 'e2e2e2e2-0003-4003-8003-000000000003' then
    raise exception 'vigente origen no quedó en destino';
  end if;
end $$;

-- 4. Conflictos de overrides, decisión explícita y auditoría
do $$
declare
  v_preview jsonb;
  v_result jsonb;
  v_conflict_count int;
  v_target public.hr_candidates%rowtype;
  v_changes int;
  v_merge_changes int;
begin
  insert into public.hr_candidate_changes (candidate_id, changed_by, field_path, old_value, new_value)
  values ('d2d2d2d2-0005-4005-8005-000000000005', 'c2c2c2c2-0001-4001-8001-000000000001', 'candidate.phone', '"111"'::jsonb, '"222"'::jsonb);

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0005-4005-8005-000000000005',
    'd2d2d2d2-0006-4006-8006-000000000006',
    'e2e2e2e2-0006-4006-8006-000000000006'
  );
  select count(*) into v_conflict_count from jsonb_array_elements(v_preview->'conflicts');
  if v_conflict_count <> 2 then
    raise exception 'overrides: se esperaban 2 conflictos, hay %: %', v_conflict_count, v_preview->'conflicts';
  end if;

  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0005-4005-8005-000000000005',
      'd2d2d2d2-0006-4006-8006-000000000006',
      'e2e2e2e2-0006-4006-8006-000000000006',
      '{}'::jsonb,
      v_preview->'expected'
    );
    raise exception 'overrides: permitió fusionar sin decisiones';
  exception
    when others then
      if sqlerrm not like 'merge_override_decision_missing%' then
        raise;
      end if;
  end;
  if exists (
    select 1 from public.hr_candidates
     where id in ('d2d2d2d2-0005-4005-8005-000000000005','d2d2d2d2-0006-4006-8006-000000000006')
       and merged_into_candidate_id is not null
  ) or exists (
    select 1 from public.cv_documents where id = 'e2e2e2e2-0005-4005-8005-000000000005'
      and candidate_id is distinct from 'd2d2d2d2-0005-4005-8005-000000000005'
  ) or exists (
    select 1 from public.cv_candidate_merges
     where source_candidate_id = 'd2d2d2d2-0005-4005-8005-000000000005'
  ) then
    raise exception 'overrides: el intento fallido dejó estado parcial';
  end if;

  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0005-4005-8005-000000000005',
    'd2d2d2d2-0006-4006-8006-000000000006',
    'e2e2e2e2-0006-4006-8006-000000000006',
    '{"candidate.email":"source","summary":"source"}'::jsonb,
    v_preview->'expected'
  );
  select * into v_target from public.hr_candidates where id = 'd2d2d2d2-0006-4006-8006-000000000006';
  if v_target.profile_overrides->>'candidate.email' is distinct from 'source@example.test'
     or v_target.profile_overrides->>'summary' is distinct from 'Resumen origen' then
    raise exception 'overrides: resolución incorrecta %', v_target.profile_overrides;
  end if;
  select count(*) into v_changes from public.hr_candidate_changes
   where candidate_id = 'd2d2d2d2-0005-4005-8005-000000000005';
  if v_changes <> 1 then
    raise exception 'auditoría: cambios de origen alterados %', v_changes;
  end if;
  select count(*) into v_merge_changes from public.hr_candidate_changes
   where candidate_id = 'd2d2d2d2-0006-4006-8006-000000000006' and merge_id is not null;
  if v_merge_changes <> 2 then
    raise exception 'auditoría: cambios de fusión esperados 2, hay %', v_merge_changes;
  end if;
end $$;

-- 5. Cadena A -> B -> C
do $$
declare
  v_preview jsonb;
  v_target1 jsonb;
  v_result jsonb;
  v_b public.hr_candidates%rowtype;
  v_c public.hr_candidates%rowtype;
  v_root uuid;
begin
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0007-4007-8007-000000000007',
    'd2d2d2d2-0008-4008-8008-000000000008',
    'e2e2e2e2-0008-4008-8008-000000000008'
  );
  perform public.merge_cv_candidates(
    'd2d2d2d2-0007-4007-8007-000000000007',
    'd2d2d2d2-0008-4008-8008-000000000008',
    'e2e2e2e2-0008-4008-8008-000000000008',
    '{}'::jsonb,
    v_preview->'expected'
  );

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0008-4008-8008-000000000008',
    'd2d2d2d2-0009-4009-8009-000000000009',
    'e2e2e2e2-0009-4009-8009-000000000009'
  );
  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0008-4008-8008-000000000008',
    'd2d2d2d2-0009-4009-8009-000000000009',
    'e2e2e2e2-0009-4009-8009-000000000009',
    '{}'::jsonb,
    v_preview->'expected'
  );

  select * into v_b from public.hr_candidates where id = 'd2d2d2d2-0008-4008-8008-000000000008';
  select * into v_c from public.hr_candidates where id = 'd2d2d2d2-0009-4009-8009-000000000009';
  if v_b.merged_into_candidate_id is distinct from v_c.id or v_c.merged_into_candidate_id is not null then
    raise exception 'cadena A->B->C: estados incorrectos';
  end if;

  with recursive chain(id) as (
    select v_b.merged_into_candidate_id
    union all
    select c.merged_into_candidate_id from public.hr_candidates c join chain ch on c.id = ch.id where c.merged_into_candidate_id is not null
  )
  select id into v_root from chain where id is not null order by id limit 1;
end $$;

-- 6. Permisos: anon no ejecuta, no-admin no ejecuta
do $$
declare
  v_count int;
begin
  if has_function_privilege('anon', 'public.preview_cv_candidate_merge(uuid, uuid, uuid)', 'EXECUTE') then
    raise exception 'permisos: anon puede ejecutar preview';
  end if;
  if has_function_privilege('anon', 'public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'permisos: anon puede ejecutar merge';
  end if;
  if not has_function_privilege('authenticated', 'public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'permisos: authenticated no puede ejecutar merge';
  end if;
end $$;

reset role;
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"c2c2c2c2-0002-4002-8002-000000000002","role":"authenticated"}', true);
  begin
    perform public.preview_cv_candidate_merge(
      'd2d2d2d2-0001-4001-8001-000000000001',
      'd2d2d2d2-0004-4004-8004-000000000004',
      'e2e2e2e2-0004-4004-8004-000000000004'
    );
    raise exception 'permisos: no-admin pudo previsualizar';
  exception
    when sqlstate '42501' then
      null;
  end;
end $$;
reset role;
select set_config(
  'request.jwt.claims',
  '{"sub":"c2c2c2c2-0001-4001-8001-000000000001","role":"authenticated"}',
  true
);

-- 7. Protección de borrado y documentos de ficha terminal
do $$
begin
  begin
    delete from public.hr_candidates where id = 'd2d2d2d2-0001-4001-8001-000000000001';
    raise exception 'protección: borró ficha fusionada';
  exception
    when sqlstate 'P0001' then
      null;
  end;

  begin
    update public.cv_documents
       set candidate_id = 'd2d2d2d2-0001-4001-8001-000000000001'
     where id = 'e2e2e2e2-0004-4004-8004-000000000004';
    raise exception 'protección: asignó documento a ficha terminal';
  exception
    when sqlstate 'P0001' then
      null;
  end;
end $$;

-- 8. Consistencia diferida terminal/evento
do $$
declare
  v_failed boolean := false;
begin
  begin
    insert into public.hr_candidates (id, created_by) values
      ('d2d2d2d2-0010-4010-8010-000000000010', 'c2c2c2c2-0001-4001-8001-000000000001');
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0009-4009-8009-000000000009',
           merged_at = now()
     where id = 'd2d2d2d2-0010-4010-8010-000000000010';
    execute 'set constraints all immediate';
    v_failed := false;
  exception
    when sqlstate 'P0001' then
      v_failed := true;
  end;
  if not v_failed then
    raise exception 'consistencia diferida: aceptó ficha terminal sin evento';
  end if;
end $$;

-- 9. Misma ficha y doble fusión
do $$
begin
  begin
    perform public.preview_cv_candidate_merge(
      'd2d2d2d2-0009-4009-8009-000000000009',
      'd2d2d2d2-0009-4009-8009-000000000009',
      null
    );
    raise exception 'misma ficha: permitió preview';
  exception when sqlstate 'P0001' then null;
  end;
  begin
    perform public.preview_cv_candidate_merge(
      'd2d2d2d2-0001-4001-8001-000000000001',
      'd2d2d2d2-0009-4009-8009-000000000009',
      null
    );
    raise exception 'doble fusión: permitió preview de terminal';
  exception when sqlstate 'P0001' then null;
  end;
end $$;

-- 10. Bloqueo por reemplazo activo y documento pendiente
do $$
declare
  v_preview jsonb;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0011-4011-8011-000000000011', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0012-4012-8012-000000000012', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, attempt_id
  ) values
    ('e2e2e2e2-0011-4011-8011-000000000011','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0011-4011-8011-000000000011','j.pdf','e2e2e2e2-0011-4011-8011-000000000011/f2f2f2f2-0011-4011-8011-000000000011.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0011-4011-8011-000000000011'),
    ('e2e2e2e2-0012-4012-8012-000000000012','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0012-4012-8012-000000000012','k.pdf','e2e2e2e2-0012-4012-8012-000000000012/f2f2f2f2-0012-4012-8012-000000000012.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0012-4012-8012-000000000012'),
    ('e2e2e2e2-0013-4013-8013-000000000013','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0012-4012-8012-000000000012','k-new.pdf','e2e2e2e2-0013-4013-8013-000000000013/f2f2f2f2-0013-4013-8013-000000000013.pdf','application/pdf',1024,'pending',0,'a2a2a2a2-0013-4013-8013-000000000013');
  update public.cv_documents
     set replaces_document_id = 'e2e2e2e2-0012-4012-8012-000000000012'
   where id = 'e2e2e2e2-0013-4013-8013-000000000013';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0011-4011-8011-000000000011' where id = 'd2d2d2d2-0011-4011-8011-000000000011';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0012-4012-8012-000000000012' where id = 'd2d2d2d2-0012-4012-8012-000000000012';

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0011-4011-8011-000000000011',
    'd2d2d2d2-0012-4012-8012-000000000012',
    null
  );
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'active_replacement'
  ) then
    raise exception 'reemplazo activo: preview no reportó blocker';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'document_in_progress'
  ) then
    raise exception 'documento pendiente: preview no reportó blocker';
  end if;
  if jsonb_array_length(v_preview->'current_document_options') <> 2 then
    raise exception 'reemplazo activo: opciones de vigente inesperadas';
  end if;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0011-4011-8011-000000000011',
      'd2d2d2d2-0012-4012-8012-000000000012',
      'e2e2e2e2-0012-4012-8012-000000000012',
      '{}'::jsonb,
      v_preview->'expected'
    );
    raise exception 'reemplazo activo: permitió fusionar';
  exception when others then
    if sqlerrm not like '%bloqueada%' then raise; end if;
  end;
  -- Invertir origen y destino mantiene los bloqueos.
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0012-4012-8012-000000000012',
    'd2d2d2d2-0011-4011-8011-000000000011',
    'e2e2e2e2-0011-4011-8011-000000000011'
  );
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'active_replacement'
  ) then
    raise exception 'reemplazo activo invertido: preview no reportó blocker';
  end if;
end $$;

-- 11. Bloqueo por reserva processing con expires_at vencido
do $$
declare
  v_preview jsonb;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0014-4014-8014-000000000014', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0015-4015-8015-000000000015', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, attempt_id, file_sha256
  ) values
    ('e2e2e2e2-0014-4014-8014-000000000014','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0014-4014-8014-000000000014','l.pdf','e2e2e2e2-0014-4014-8014-000000000014/f2f2f2f2-0014-4014-8014-000000000014.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0014-4014-8014-000000000014',repeat('a',64)),
    ('e2e2e2e2-0015-4015-8015-000000000015','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0015-4015-8015-000000000015','m.pdf','e2e2e2e2-0015-4015-8015-000000000015/f2f2f2f2-0015-4015-8015-000000000015.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0015-4015-8015-000000000015',repeat('b',64));
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0014-4014-8014-000000000014' where id = 'd2d2d2d2-0014-4014-8014-000000000014';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0015-4015-8015-000000000015' where id = 'd2d2d2d2-0015-4015-8015-000000000015';
  insert into public.cv_hash_reservations (file_sha256, document_id, attempt_id, state, expires_at)
  values (repeat('a',64), 'e2e2e2e2-0014-4014-8014-000000000014', 'a2a2a2a2-0014-4014-8014-000000000014', 'processing', now() - interval '1 hour');

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0014-4014-8014-000000000014',
    'd2d2d2d2-0015-4015-8015-000000000015',
    null
  );
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'hash_reservation_processing'
  ) then
    raise exception 'reserva processing: preview no reportó blocker';
  end if;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0014-4014-8014-000000000014',
      'd2d2d2d2-0015-4015-8015-000000000015',
      'e2e2e2e2-0015-4015-8015-000000000015',
      '{}'::jsonb,
      v_preview->'expected'
    );
    raise exception 'reserva processing: permitió fusionar';
  exception when others then
    if sqlerrm not like '%bloqueada%' then raise; end if;
  end;
end $$;

-- 12. Bloqueo por tumba de eliminación
do $$
declare
  v_preview jsonb;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0016-4016-8016-000000000016', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0017-4017-8017-000000000017', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, attempt_id, error_code
  ) values
    ('e2e2e2e2-0016-4016-8016-000000000016','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0016-4016-8016-000000000016','n.pdf','e2e2e2e2-0016-4016-8016-000000000016/f2f2f2f2-0016-4016-8016-000000000016.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0016-4016-8016-000000000016',null),
    ('e2e2e2e2-0017-4017-8017-000000000017','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0017-4017-8017-000000000017','o.pdf','e2e2e2e2-0017-4017-8017-000000000017/f2f2f2f2-0017-4017-8017-000000000017.pdf','application/pdf',1024,'error',1,'a2a2a2a2-0017-4017-8017-000000000017','delete_pending');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0016-4016-8016-000000000016' where id = 'd2d2d2d2-0016-4016-8016-000000000016';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0017-4017-8017-000000000017' where id = 'd2d2d2d2-0017-4017-8017-000000000017';
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0016-4016-8016-000000000016',
    'd2d2d2d2-0017-4017-8017-000000000017',
    null
  );
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'document_in_progress'
  ) then
    raise exception 'tumba: preview no reportó blocker';
  end if;
end $$;

-- 13. Borrado seguro de documentos y limpieza protegida
do $$
declare
  v_res jsonb;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0018-4018-8018-000000000018', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, attempt_id
  ) values
    ('e2e2e2e2-0018-4018-8018-000000000018','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0018-4018-8018-000000000018','p.pdf','e2e2e2e2-0018-4018-8018-000000000018/f2f2f2f2-0018-4018-8018-000000000018.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0018-4018-8018-000000000018');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0018-4018-8018-000000000018' where id = 'd2d2d2d2-0018-4018-8018-000000000018';
  v_res := public.delete_cv_documents_safe(array['e2e2e2e2-0018-4018-8018-000000000018'::uuid]);
  if (v_res->>'deleted')::int <> 1 then raise exception 'borrado seguro: no eliminó'; end if;
  if exists (select 1 from public.hr_candidates where id = 'd2d2d2d2-0018-4018-8018-000000000018' and current_document_id is not null) then
    raise exception 'borrado seguro: puntero vigente no se limpió';
  end if;
  v_res := public.cleanup_cv_orphan_candidates(array['d2d2d2d2-0018-4018-8018-000000000018'::uuid]);
  if jsonb_array_length(v_res->'deleted_ids') <> 1 then raise exception 'limpieza: no eliminó huérfana'; end if;
  v_res := public.cleanup_cv_orphan_candidates(array['d2d2d2d2-0001-4001-8001-000000000001'::uuid]);
  if jsonb_array_length(v_res->'deleted_ids') <> 0 then raise exception 'limpieza: eliminó ficha fusionada'; end if;
  if jsonb_array_length(v_res->'skipped') <> 1 then raise exception 'limpieza: no reportó omitida'; end if;
end $$;

-- 14. Consistencia diferida: evento sin ficha terminal
do $$
declare
  v_failed boolean := false;
begin
  begin
    insert into public.hr_candidates (id, created_by) values
      ('d2d2d2d2-0019-4019-8019-000000000019', 'c2c2c2c2-0001-4001-8001-000000000001');
    insert into public.cv_candidate_merges (
      source_candidate_id, target_candidate_id, merged_by, merged_at,
      expected_snapshot, documents, decisions
    ) values (
      'd2d2d2d2-0019-4019-8019-000000000019',
      'd2d2d2d2-0009-4009-8009-000000000009',
      'c2c2c2c2-0001-4001-8001-000000000001',
      now(),
      '{}'::jsonb, '[]'::jsonb, '{}'::jsonb
    );
    execute 'set constraints all immediate';
    v_failed := false;
  exception
    when sqlstate 'P0001' then
      v_failed := true;
  end;
  if not v_failed then
    raise exception 'consistencia diferida: aceptó evento sin ficha terminal';
  end if;
end $$;

-- 15. Trigger rechaza destino terminal
do $$
begin
  begin
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0002-4002-8002-000000000002',
           merged_at = now()
     where id = 'd2d2d2d2-0009-4009-8009-000000000009';
    raise exception 'ciclo/destino terminal: aceptó fusión hacia terminal';
  exception
    when sqlstate 'P0001' then null;
  end;
end $$;

-- 16. Determinismo de p_expected, vector SHA-256 y contrato de p_expected
do $sec16$
declare
  v_preview1 jsonb;
  v_preview2 jsonb;
  v_preview3 jsonb;
  v_expected jsonb;
  v_tz text;
  v_ds text;
  v_failed boolean;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0020-4020-8020-000000000020', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0021-4021-8021-000000000021', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id, analysis_status, analysis_profile
  ) values
    ('e2e2e2e2-0020-4020-8020-000000000020','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0020-4020-8020-000000000020','det-s.pdf','e2e2e2e2-0020-4020-8020-000000000020/f2f2f2f2-0020-4020-8020-000000000020.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0020-4020-8020-000000000020','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Det S"},"summary":"S","experience":[],"education":[],"skills":{},"additional":{}}'),
    ('e2e2e2e2-0021-4021-8021-000000000021','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0021-4021-8021-000000000021','det-t.pdf','e2e2e2e2-0021-4021-8021-000000000021/f2f2f2f2-0021-4021-8021-000000000021.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0021-4021-8021-000000000021','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Det T"},"summary":"T","experience":[],"education":[],"skills":{},"additional":{}}');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0020-4020-8020-000000000020' where id = 'd2d2d2d2-0020-4020-8020-000000000020';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0021-4021-8021-000000000021' where id = 'd2d2d2d2-0021-4021-8021-000000000021';

  if public.cv_merge_sha256('{"a": 1}'::jsonb) <> 'f9d86028c6e0d64e225186f96acb69338b2c59764df79162107f5c4bb34d1310' then
    raise exception 'SHA-256: vector conocido incorrecto';
  end if;

  v_preview1 := public.preview_cv_candidate_merge(
    'd2d2d2d2-0020-4020-8020-000000000020',
    'd2d2d2d2-0021-4021-8021-000000000021',
    'e2e2e2e2-0021-4021-8021-000000000021'
  );
  v_preview2 := public.preview_cv_candidate_merge(
    'd2d2d2d2-0020-4020-8020-000000000020',
    'd2d2d2d2-0021-4021-8021-000000000021',
    'e2e2e2e2-0021-4021-8021-000000000021'
  );
  if v_preview1 is distinct from v_preview2 then
    raise exception 'expected determinista: dos previews difieren';
  end if;
  v_expected := v_preview1->'expected';
  if v_expected->>'version' is distinct from '1'
     or jsonb_typeof(v_expected->'documents') <> 'array'
     or jsonb_array_length(v_expected->'documents') <> 2
     or jsonb_typeof(v_expected->'reservations') <> 'array'
     or jsonb_typeof(v_expected->'active_replacements') <> 'array'
     or v_expected->'base'->>'document_id' is distinct from 'e2e2e2e2-0021-4021-8021-000000000021' then
    raise exception 'expected: forma inesperada %', v_expected;
  end if;

  v_tz := current_setting('TimeZone');
  v_ds := current_setting('DateStyle');
  perform set_config('TimeZone', 'Asia/Tokyo', true);
  perform set_config('DateStyle', 'SQL, DMY', true);
  v_preview3 := public.preview_cv_candidate_merge(
    'd2d2d2d2-0020-4020-8020-000000000020',
    'd2d2d2d2-0021-4021-8021-000000000021',
    'e2e2e2e2-0021-4021-8021-000000000021'
  );
  perform set_config('TimeZone', v_tz, true);
  perform set_config('DateStyle', v_ds, true);
  if v_preview3->'expected' is distinct from v_expected then
    raise exception 'expected: TimeZone/DateStyle alteraron el snapshot';
  end if;

  -- p_expected nulo o inválido.
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      null
    );
  exception when others then
    if sqlerrm like 'merge_expected_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: aceptó p_expected nulo'; end if;

  -- p_expected parcial, con clave desconocida o arreglos reordenados.
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      '{"version":1}'::jsonb
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: aceptó snapshot parcial'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      v_expected || '{"extra":true}'::jsonb
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: aceptó clave desconocida'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      jsonb_set(v_expected, '{documents}', jsonb_build_array(v_expected->'documents'->1, v_expected->'documents'->0))
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: aceptó documentos reordenados'; end if;

  -- Cambio de overrides de ficha, documento y estado invalidan la vista previa.
  update public.hr_candidates
     set profile_overrides = '{"summary":"cambio que invalida"}'::jsonb
   where id = 'd2d2d2d2-0020-4020-8020-000000000020';
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      v_expected
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: no detectó cambio de overrides'; end if;
  update public.hr_candidates
     set profile_overrides = '{}'::jsonb
   where id = 'd2d2d2d2-0020-4020-8020-000000000020';

  update public.cv_documents
     set processed_at = now()
   where id = 'e2e2e2e2-0020-4020-8020-000000000020';
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      v_expected
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: no detectó cambio de documento'; end if;

  update public.cv_documents
     set status = 'pending'
   where id = 'e2e2e2e2-0020-4020-8020-000000000020';
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      v_expected
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: no detectó cambio de estado'; end if;
  update public.cv_documents
     set status = 'completed', processed_at = null
   where id = 'e2e2e2e2-0020-4020-8020-000000000020';

  insert into public.cv_hash_reservations (file_sha256, document_id, attempt_id, state, expires_at)
  values (repeat('c', 64), 'e2e2e2e2-0020-4020-8020-000000000020', 'a2a2a2a2-0020-4020-8020-000000000020', 'completed', null);
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0020-4020-8020-000000000020',
      'd2d2d2d2-0021-4021-8021-000000000021',
      'e2e2e2e2-0021-4021-8021-000000000021',
      '{}'::jsonb,
      v_expected
    );
  exception when others then
    if sqlerrm like 'merge_preview_stale%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'expected: no detectó cambio de reserva'; end if;
  delete from public.cv_hash_reservations where file_sha256 = repeat('c', 64);

  if exists (
    select 1 from public.hr_candidates
     where id in ('d2d2d2d2-0020-4020-8020-000000000020','d2d2d2d2-0021-4021-8021-000000000021')
       and merged_into_candidate_id is not null
  ) or exists (
    select 1 from public.cv_documents
     where id = 'e2e2e2e2-0020-4020-8020-000000000020'
       and candidate_id is distinct from 'd2d2d2d2-0020-4020-8020-000000000020'
  ) or exists (
    select 1 from public.cv_candidate_merges
     where source_candidate_id = 'd2d2d2d2-0020-4020-8020-000000000020'
  ) then
    raise exception 'expected: intentos inválidos dejaron estado parcial';
  end if;
end $sec16$;

-- 17. Decisiones de override tipadas, completas y auditoría con merge_id
do $sec17$
declare
  v_preview jsonb;
  v_result jsonb;
  v_valid_decisions jsonb := '{
    "candidate.email":"source",
    "candidate.location":"source",
    "experience.0.company":"target",
    "experience.0.type":"source",
    "experience.5.company":"source",
    "candidate.age":{"value":31},
    "summary":"target",
    "skills.technical":"source",
    "candidate.phone":"source"
  }'::jsonb;
  v_final_decisions jsonb := '{
    "candidate.email":"source",
    "candidate.location":"source",
    "experience.0.company":"target",
    "experience.0.type":"source",
    "experience.5.company":"remove",
    "candidate.age":{"value":32},
    "summary":"remove",
    "skills.technical":{"value":["SQL","Bash"]},
    "candidate.phone":{"value":"555-0000"}
  }'::jsonb;
  v_source_overrides jsonb := '{
    "candidate.email":"source@example.test",
    "candidate.location":null,
    "experience.0.company":"SourceCo",
    "experience.0.type":"formal",
    "experience.5.company":"Fuera de rango",
    "candidate.age":30,
    "summary":"Resumen origen",
    "skills.technical":["SQL"],
    "candidate.phone":"555"
  }'::jsonb;
  v_target_overrides jsonb := '{
    "candidate.email":"target@example.test",
    "candidate.location":"CDMX",
    "experience.0.company":"TargetCo",
    "experience.0.type":"freelance",
    "candidate.age":31,
    "summary":"Resumen destino",
    "skills.technical":["JS"]
  }'::jsonb;
  v_expected_final jsonb := '{
    "candidate.email":"source@example.test",
    "candidate.location":null,
    "experience.0.company":"TargetCo",
    "experience.0.type":"formal",
    "candidate.age":32,
    "skills.technical":["SQL","Bash"],
    "candidate.phone":"555-0000"
  }'::jsonb;
  v_event public.cv_candidate_merges%rowtype;
  v_target public.hr_candidates%rowtype;
  v_source public.hr_candidates%rowtype;
  v_changes int;
  v_origin_changes int;
  v_failed boolean;
  v_conflict_keys text[];
begin
  insert into public.hr_candidates (id, created_by, profile_overrides) values
    ('d2d2d2d2-0022-4022-8022-000000000022', 'c2c2c2c2-0001-4001-8001-000000000001', v_source_overrides),
    ('d2d2d2d2-0023-4023-8023-000000000023', 'c2c2c2c2-0001-4001-8001-000000000001', v_target_overrides);
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id, analysis_status, analysis_profile
  ) values
    ('e2e2e2e2-0022-4022-8022-000000000022','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0022-4022-8022-000000000022','dec-s.pdf','e2e2e2e2-0022-4022-8022-000000000022/f2f2f2f2-0022-4022-8022-000000000022.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0022-4022-8022-000000000022','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Dec S"},"summary":"S","experience":[{"company":"SBase"}],"education":[],"skills":{"technical":[]},"additional":{}}'),
    ('e2e2e2e2-0023-4023-8023-000000000023','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0023-4023-8023-000000000023','dec-t.pdf','e2e2e2e2-0023-4023-8023-000000000023/f2f2f2f2-0023-4023-8023-000000000023.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0023-4023-8023-000000000023','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Target","email":"target@example.test","phone":null,"location":"CDMX","age":31},"summary":"Resumen destino","experience":[{"company":"TargetCo","position":"Dev","type":"freelance","period":"2020","responsibilities":["A"],"activities":[],"tools":[]}],"education":[],"skills":{"technical":["JS"],"professional":[],"tools":[]},"additional":{}}');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0022-4022-8022-000000000022' where id = 'd2d2d2d2-0022-4022-8022-000000000022';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0023-4023-8023-000000000023' where id = 'd2d2d2d2-0023-4023-8023-000000000023';

  insert into public.hr_candidate_changes (candidate_id, changed_by, field_path, old_value, new_value)
  values ('d2d2d2d2-0022-4022-8022-000000000022', 'c2c2c2c2-0001-4001-8001-000000000001', 'candidate.phone', null, '"000"'::jsonb);

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0022-4022-8022-000000000022',
    'd2d2d2d2-0023-4023-8023-000000000023',
    'e2e2e2e2-0023-4023-8023-000000000023'
  );
  select array_agg(x->>'field_path' order by x->>'field_path')
    into v_conflict_keys
    from jsonb_array_elements(v_preview->'conflicts') x;
  if v_conflict_keys is distinct from array[
    'candidate.age','candidate.email','candidate.location','candidate.phone',
    'experience.0.company','experience.0.type','experience.5.company','skills.technical','summary'
  ] then
    raise exception 'overrides: conflictos inesperados %', v_conflict_keys;
  end if;

  -- Decisión ausente.
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023','{}'::jsonb,v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_override_decision_missing%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó decisión ausente'; end if;

  -- Clave no presente en ninguna ficha (decisión inesperada).
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.full_name":{"value":"X"}}'::jsonb,
      v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_override_decision_unexpected%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó clave inesperada'; end if;

  -- Formas de decisión inválidas.
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.email":123}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_override_decision_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó decisión numérica'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.email":"bogus"}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_override_decision_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó opción desconocida'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.email":{"value":"x","other":1}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_override_decision_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó objeto con claves extra'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.email":true}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_override_decision_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó booleano como decisión'; end if;

  -- Valores finales inválidos o claves indexadas fuera de rango.
  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.age":{"value":"treinta"}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó edad texto'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.age":{"value":-1}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó edad negativa'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.age":{"value":30.5}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó edad fraccionaria'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.email":{"value":42}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó email numérico'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"skills.technical":{"value":null}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó lista nula'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"skills.technical":{"value":["","x"]}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó lista con elemento vacío'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó índice fuera de rango'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"experience.0.type":{"value":"bogus"}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó tipo de experiencia inválido'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0022-4022-8022-000000000022','d2d2d2d2-0023-4023-8023-000000000023',
      'e2e2e2e2-0023-4023-8023-000000000023',
      v_valid_decisions || '{"candidate.phone":{"value":["x"]}}'::jsonb, v_preview->'expected');
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'decisiones: aceptó teléfono inválido'; end if;

  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0022-4022-8022-000000000022',
    'd2d2d2d2-0023-4023-8023-000000000023',
    'e2e2e2e2-0023-4023-8023-000000000023',
    v_final_decisions,
    v_preview->'expected'
  );
  if coalesce((v_result->>'ok')::boolean, false) is not true
     or (v_result->>'changed_fields')::int <> 7 then
    raise exception 'decisiones: resultado inesperado %', v_result;
  end if;

  select * into v_target from public.hr_candidates where id = 'd2d2d2d2-0023-4023-8023-000000000023';
  select * into v_source from public.hr_candidates where id = 'd2d2d2d2-0022-4022-8022-000000000022';
  if v_target.profile_overrides is distinct from v_expected_final then
    raise exception 'decisiones: overrides finales incorrectos %', v_target.profile_overrides;
  end if;
  if v_source.profile_overrides is distinct from v_source_overrides
     or v_source.merged_into_candidate_id is distinct from v_target.id
     or v_source.current_document_id is not null then
    raise exception 'decisiones: ficha origen alterada';
  end if;

  select * into v_event from public.cv_candidate_merges where id = (v_result->>'merge_id')::uuid;
  if v_event.source_profile_overrides is distinct from v_source_overrides
     or v_event.target_profile_overrides is distinct from v_target_overrides
     or v_event.resulting_profile_overrides is distinct from v_expected_final
     or v_event.decisions->'override_decisions' is distinct from v_final_decisions
     or v_event.decisions->>'current_document_id' is distinct from 'e2e2e2e2-0023-4023-8023-000000000023'
     or v_event.decisions->>'base_candidate_id' is distinct from 'd2d2d2d2-0023-4023-8023-000000000023' then
    raise exception 'decisiones: evento no conserva snapshots/decisiones %', to_jsonb(v_event);
  end if;

  select count(*) into v_changes from public.hr_candidate_changes where merge_id = v_event.id;
  if v_changes <> 7 then
    raise exception 'auditoría fusión: se esperaban 7 cambios, hay %', v_changes;
  end if;
  if exists (
    select 1 from public.hr_candidate_changes
     where merge_id = v_event.id and field_path = 'experience.0.company'
  ) then
    raise exception 'auditoría fusión: registró un campo sin cambio efectivo';
  end if;
  if not exists (
    select 1 from public.hr_candidate_changes
     where merge_id = v_event.id and field_path = 'candidate.email'
       and old_value = '"target@example.test"'::jsonb and new_value = '"source@example.test"'::jsonb
  ) then
    raise exception 'auditoría fusión: valores efectivos de email incorrectos';
  end if;
  if not exists (
    select 1 from public.hr_candidate_changes
     where merge_id = v_event.id and field_path = 'summary'
       and old_value = '"Resumen destino"'::jsonb and new_value = '"Resumen destino"'::jsonb
  ) then
    raise exception 'auditoría fusión: no registró retiro del override summary';
  end if;
  if exists (
    select 1 from public.hr_candidate_changes
     where merge_id = v_event.id
       and (candidate_id is distinct from v_target.id
            or changed_by is distinct from 'c2c2c2c2-0001-4001-8001-000000000001'::uuid)
  ) then
    raise exception 'auditoría fusión: fila con ficha o autor incorrectos';
  end if;
  select count(*) into v_origin_changes from public.hr_candidate_changes
   where candidate_id = 'd2d2d2d2-0022-4022-8022-000000000022';
  if v_origin_changes <> 1 or exists (
    select 1 from public.hr_candidate_changes
     where candidate_id = 'd2d2d2d2-0022-4022-8022-000000000022' and merge_id is not null
  ) then
    raise exception 'auditoría origen: fue alterada por la fusión';
  end if;
end $sec17$;

-- 18. Documentos históricos, cadena de reemplazo y origen no reutilizable
do $sec18$
declare
  v_preview jsonb;
  v_result jsonb;
  v_event public.cv_candidate_merges%rowtype;
  v_doc public.cv_documents%rowtype;
  v_source public.hr_candidates%rowtype;
  v_target public.hr_candidates%rowtype;
  v_failed boolean;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0024-4024-8024-000000000024', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0025-4025-8025-000000000025', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id, analysis_status, analysis_profile, file_sha256
  ) values
    ('e2e2e2e2-0024-4024-8024-000000000024','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0024-4024-8024-000000000024','hist-old.pdf','e2e2e2e2-0024-4024-8024-000000000024/f2f2f2f2-0024-4024-8024-000000000024.pdf','application/pdf',2048,'completed',1,'a2a2a2a2-0024-4024-8024-000000000024','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Hist Old"},"summary":"Old","experience":[{"company":"OldCo"}],"education":[],"skills":{},"additional":{}}',repeat('1',64)),
    ('e2e2e2e2-0025-4025-8025-000000000025','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0024-4024-8024-000000000024','hist-new.pdf','e2e2e2e2-0025-4025-8025-000000000025/f2f2f2f2-0025-4025-8025-000000000025.pdf','application/pdf',3072,'completed',1,'a2a2a2a2-0025-4025-8025-000000000025','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Hist New"},"summary":"New","experience":[{"company":"NewCo"}],"education":[],"skills":{},"additional":{}}',repeat('2',64)),
    ('e2e2e2e2-0026-4026-8026-000000000026','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0025-4025-8025-000000000025','hist-target.pdf','e2e2e2e2-0026-4026-8026-000000000026/f2f2f2f2-0026-4026-8026-000000000026.pdf','application/pdf',4096,'completed',1,'a2a2a2a2-0026-4026-8026-000000000026','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Hist Target"},"summary":"Target","experience":[{"company":"TargetCo"}],"education":[],"skills":{},"additional":{}}',repeat('3',64));
  update public.cv_documents
     set replaces_document_id = 'e2e2e2e2-0024-4024-8024-000000000024'
   where id = 'e2e2e2e2-0025-4025-8025-000000000025';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0025-4025-8025-000000000025' where id = 'd2d2d2d2-0024-4024-8024-000000000024';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0026-4026-8026-000000000026' where id = 'd2d2d2d2-0025-4025-8025-000000000025';

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0024-4024-8024-000000000024',
    'd2d2d2d2-0025-4025-8025-000000000025',
    'e2e2e2e2-0026-4026-8026-000000000026'
  );
  if v_preview->'blockers' <> '[]'::jsonb
     or jsonb_array_length(v_preview->'current_document_options') <> 2
     or jsonb_array_length(v_preview->'documents') <> 3 then
    raise exception 'históricos: preview inesperada %', v_preview;
  end if;
  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0024-4024-8024-000000000024',
    'd2d2d2d2-0025-4025-8025-000000000025',
    'e2e2e2e2-0026-4026-8026-000000000026',
    '{}'::jsonb,
    v_preview->'expected'
  );
  select * into v_source from public.hr_candidates where id = 'd2d2d2d2-0024-4024-8024-000000000024';
  select * into v_target from public.hr_candidates where id = 'd2d2d2d2-0025-4025-8025-000000000025';
  if v_source.merged_into_candidate_id is distinct from v_target.id
     or v_source.current_document_id is not null
     or v_target.current_document_id is distinct from 'e2e2e2e2-0026-4026-8026-000000000026' then
    raise exception 'históricos: estado de fichas incorrecto';
  end if;

  select * into v_doc from public.cv_documents where id = 'e2e2e2e2-0024-4024-8024-000000000024';
  if v_doc.candidate_id is distinct from v_target.id
     or v_doc.replaces_document_id is not null
     or v_doc.storage_path is distinct from 'e2e2e2e2-0024-4024-8024-000000000024/f2f2f2f2-0024-4024-8024-000000000024.pdf'
     or v_doc.file_sha256 is distinct from repeat('1', 64)
     or v_doc.analysis_profile->'candidate'->>'full_name' is distinct from 'Hist Old' then
    raise exception 'históricos: documento antiguo alterado';
  end if;
  select * into v_doc from public.cv_documents where id = 'e2e2e2e2-0025-4025-8025-000000000025';
  if v_doc.candidate_id is distinct from v_target.id
     or v_doc.replaces_document_id is distinct from 'e2e2e2e2-0024-4024-8024-000000000024'
     or v_doc.storage_path is distinct from 'e2e2e2e2-0025-4025-8025-000000000025/f2f2f2f2-0025-4025-8025-000000000025.pdf'
     or v_doc.file_sha256 is distinct from repeat('2', 64)
     or v_doc.analysis_profile->'candidate'->>'full_name' is distinct from 'Hist New' then
    raise exception 'históricos: cadena de reemplazo o análisis no preservados';
  end if;
  select * into v_doc from public.cv_documents where id = 'e2e2e2e2-0026-4026-8026-000000000026';
  if v_doc.candidate_id is distinct from v_target.id
     or v_doc.replaces_document_id is not null
     or v_doc.file_sha256 is distinct from repeat('3', 64) then
    raise exception 'históricos: documento destino alterado';
  end if;

  select * into v_event from public.cv_candidate_merges where id = (v_result->>'merge_id')::uuid;
  if jsonb_array_length(v_event.documents) <> 2
     or not exists (
       select 1 from jsonb_array_elements(v_event.documents) d
        where (d->>'document_id') = 'e2e2e2e2-0024-4024-8024-000000000024'
          and (d->>'was_current')::boolean is false
          and (d->>'replaces_document_id') is null
     )
     or not exists (
       select 1 from jsonb_array_elements(v_event.documents) d
        where (d->>'document_id') = 'e2e2e2e2-0025-4025-8025-000000000025'
          and (d->>'was_current')::boolean is true
          and (d->>'replaces_document_id') = 'e2e2e2e2-0024-4024-8024-000000000024'
          and (d->>'is_current_after')::boolean is false
     ) then
    raise exception 'históricos: snapshot de documentos incorrecto %', v_event.documents;
  end if;

  -- Origen terminal no reutilizable: nueva fusión, perfil o documentos.
  v_failed := false;
  begin
    perform public.preview_cv_candidate_merge(
      'd2d2d2d2-0024-4024-8024-000000000024',
      'd2d2d2d2-0009-4009-8009-000000000009',
      null
    );
  exception when others then
    if sqlerrm like '%fusionada%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'terminal: permitió nueva vista previa como origen'; end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0024-4024-8024-000000000024',
      'd2d2d2d2-0009-4009-8009-000000000009',
      null,
      '{}'::jsonb,
      '{}'::jsonb
    );
  exception when others then
    if sqlerrm like '%fusionada%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'terminal: permitió nueva fusión como origen'; end if;

  v_failed := false;
  begin
    perform public.update_cv_candidate_profile(
      'd2d2d2d2-0024-4024-8024-000000000024',
      '{"summary":"intento"}'::jsonb
    );
  exception when others then
    if sqlerrm like '%fusionada%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'terminal: permitió editar perfil'; end if;

  v_failed := false;
  begin
    insert into public.cv_documents (
      id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status
    ) values (
      'e2e2e2e2-0099-4099-8099-000000000099',
      'c2c2c2c2-0001-4001-8001-000000000001',
      'd2d2d2d2-0024-4024-8024-000000000024',
      'bad.pdf','e2e2e2e2-0099-4099-8099-000000000099/f2f2f2f2-0099-4099-8099-000000000099.pdf','application/pdf',1024,'pending'
    );
  exception when others then
    if sqlerrm like '%fusionada%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'terminal: permitió asignar documento'; end if;
end $sec18$;

-- 19. Bloqueos por documentos processing, tumba delete_pending_upload y reserva completed
do $sec19$
declare
  v_preview jsonb;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0026-4026-8026-000000000026', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0027-4027-8027-000000000027', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, attempt_id
  ) values
    ('e2e2e2e2-0027-4027-8027-000000000027','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0026-4026-8026-000000000026','proc.pdf','e2e2e2e2-0027-4027-8027-000000000027/f2f2f2f2-0027-4027-8027-000000000027.pdf','application/pdf',1024,'processing',1,'a2a2a2a2-0027-4027-8027-000000000027'),
    ('e2e2e2e2-0028-4028-8028-000000000028','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0027-4027-8027-000000000027','ok-t.pdf','e2e2e2e2-0028-4028-8028-000000000028/f2f2f2f2-0028-4028-8028-000000000028.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0028-4028-8028-000000000028');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0027-4027-8027-000000000027' where id = 'd2d2d2d2-0026-4026-8026-000000000026';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0028-4028-8028-000000000028' where id = 'd2d2d2d2-0027-4027-8027-000000000027';
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0026-4026-8026-000000000026',
    'd2d2d2d2-0027-4027-8027-000000000027',
    'e2e2e2e2-0028-4028-8028-000000000028'
  );
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'document_in_progress'
  ) then
    raise exception 'processing: preview no reportó blocker';
  end if;

  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0028-4028-8028-000000000028', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0029-4029-8029-000000000029', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id, error_code
  ) values
    ('e2e2e2e2-0029-4029-8029-000000000029','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0028-4028-8028-000000000028','tomb.pdf','e2e2e2e2-0029-4029-8029-000000000029/f2f2f2f2-0029-4029-8029-000000000029.pdf','application/pdf',1024,'error',1,'a2a2a2a2-0029-4029-8029-000000000029','delete_pending_upload'),
    ('e2e2e2e2-0030-4030-8030-000000000030','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0028-4028-8028-000000000028','tomb-cur.pdf','e2e2e2e2-0030-4030-8030-000000000030/f2f2f2f2-0030-4030-8030-000000000030.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0030-4030-8030-000000000030',null),
    ('e2e2e2e2-0031-4031-8031-000000000031','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0029-4029-8029-000000000029','tomb-t.pdf','e2e2e2e2-0031-4031-8031-000000000031/f2f2f2f2-0031-4031-8031-000000000031.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0031-4031-8031-000000000031',null);
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0030-4030-8030-000000000030' where id = 'd2d2d2d2-0028-4028-8028-000000000028';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0031-4031-8031-000000000031' where id = 'd2d2d2d2-0029-4029-8029-000000000029';
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0028-4028-8028-000000000028',
    'd2d2d2d2-0029-4029-8029-000000000029',
    'e2e2e2e2-0030-4030-8030-000000000030'
  );
  if not exists (
    select 1 from jsonb_array_elements(v_preview->'blockers') b where b->>'code' = 'document_in_progress'
  ) then
    raise exception 'tumba delete_pending_upload: preview no reportó blocker';
  end if;

  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0030-4030-8030-000000000030', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0031-4031-8031-000000000031', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes, status, attempts, attempt_id, file_sha256
  ) values
    ('e2e2e2e2-0032-4032-8032-000000000032','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0030-4030-8030-000000000030','res-a.pdf','e2e2e2e2-0032-4032-8032-000000000032/f2f2f2f2-0032-4032-8032-000000000032.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0032-4032-8032-000000000032',repeat('d',64)),
    ('e2e2e2e2-0033-4033-8033-000000000033','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0031-4031-8031-000000000031','res-b.pdf','e2e2e2e2-0033-4033-8033-000000000033/f2f2f2f2-0033-4033-8033-000000000033.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0033-4033-8033-000000000033',repeat('e',64));
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0032-4032-8032-000000000032' where id = 'd2d2d2d2-0030-4030-8030-000000000030';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0033-4033-8033-000000000033' where id = 'd2d2d2d2-0031-4031-8031-000000000031';
  insert into public.cv_hash_reservations (file_sha256, document_id, attempt_id, state, expires_at)
  values (repeat('d', 64), 'e2e2e2e2-0032-4032-8032-000000000032', 'a2a2a2a2-0032-4032-8032-000000000032', 'completed', null);
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0030-4030-8030-000000000030',
    'd2d2d2d2-0031-4031-8031-000000000031',
    'e2e2e2e2-0033-4033-8033-000000000033'
  );
  if v_preview->'blockers' <> '[]'::jsonb then
    raise exception 'reserva completed: bloqueó de forma inesperada %', v_preview->'blockers';
  end if;
end $sec19$;

-- 20. Ciclos y destino terminal rechazados por los triggers
do $sec20$
declare
  v_failed boolean;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0032-4032-8032-000000000032', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0033-4033-8033-000000000033', 'c2c2c2c2-0001-4001-8001-000000000001');

  v_failed := false;
  begin
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0033-4033-8033-000000000033', merged_at = now()
     where id = 'd2d2d2d2-0032-4032-8032-000000000032';
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0032-4032-8032-000000000032', merged_at = now()
     where id = 'd2d2d2d2-0033-4033-8033-000000000033';
  exception when others then
    if sqlerrm like '%ciclo%' or sqlerrm like '%destino%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'ciclo: fue aceptado'; end if;
  if exists (
    select 1 from public.hr_candidates
     where id in ('d2d2d2d2-0032-4032-8032-000000000032','d2d2d2d2-0033-4033-8033-000000000033')
       and merged_into_candidate_id is not null
  ) then
    raise exception 'ciclo: dejó estado parcial';
  end if;

  -- Destino terminal rechazado.
  v_failed := false;
  begin
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0008-4008-8008-000000000008', merged_at = now()
     where id = 'd2d2d2d2-0032-4032-8032-000000000032';
  exception when others then
    if sqlerrm like '%destino%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'destino terminal: fue aceptado'; end if;

  -- Ficha terminal inmutable.
  v_failed := false;
  begin
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0032-4032-8032-000000000032'
     where id = 'd2d2d2d2-0008-4008-8008-000000000008';
  exception when others then
    if sqlerrm like '%ya está fusionada%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then raise exception 'terminal: permitió modificar ficha fusionada'; end if;
end $sec20$;

-- 21. Consistencia diferida: merged_at distinto falla y par válido pasa
do $sec21$
declare
  v_failed boolean;
  v_ts timestamptz;
begin
  -- merged_at distinto entre ficha terminal y evento.
  v_failed := false;
  begin
    insert into public.hr_candidates (id, created_by) values
      ('d2d2d2d2-0034-4034-8034-000000000034', 'c2c2c2c2-0001-4001-8001-000000000001'),
      ('d2d2d2d2-0035-4035-8035-000000000035', 'c2c2c2c2-0001-4001-8001-000000000001');
    v_ts := now();
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0035-4035-8035-000000000035', merged_at = v_ts
     where id = 'd2d2d2d2-0034-4034-8034-000000000034';
    insert into public.cv_candidate_merges (
      source_candidate_id, target_candidate_id, merged_by, merged_at,
      expected_snapshot, documents, decisions
    ) values (
      'd2d2d2d2-0034-4034-8034-000000000034', 'd2d2d2d2-0035-4035-8035-000000000035',
      'c2c2c2c2-0001-4001-8001-000000000001', v_ts + interval '1 second',
      '{}'::jsonb, '[]'::jsonb, '{}'::jsonb
    );
    execute 'set constraints all immediate';
    raise exception 'consistencia: aceptó merged_at distinto';
  exception when others then
    if sqlerrm like 'consistencia:%' then raise; end if;
  end;
  execute 'set constraints all deferred';
  if exists (
    select 1 from public.hr_candidates
     where id in ('d2d2d2d2-0034-4034-8034-000000000034','d2d2d2d2-0035-4035-8035-000000000035')
  ) or exists (
    select 1 from public.cv_candidate_merges
     where source_candidate_id = 'd2d2d2d2-0034-4034-8034-000000000034'
  ) then
    raise exception 'consistencia: el fallo de merged_at dejó estado parcial';
  end if;

  -- Par terminal/evento válido pasa la verificación diferida.
  v_failed := false;
  begin
    insert into public.hr_candidates (id, created_by) values
      ('d2d2d2d2-0036-4036-8036-000000000036', 'c2c2c2c2-0001-4001-8001-000000000001'),
      ('d2d2d2d2-0037-4037-8037-000000000037', 'c2c2c2c2-0001-4001-8001-000000000001');
    v_ts := now();
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0037-4037-8037-000000000037', merged_at = v_ts
     where id = 'd2d2d2d2-0036-4036-8036-000000000036';
    insert into public.cv_candidate_merges (
      source_candidate_id, target_candidate_id, merged_by, merged_at,
      expected_snapshot, documents, decisions
    ) values (
      'd2d2d2d2-0036-4036-8036-000000000036', 'd2d2d2d2-0037-4037-8037-000000000037',
      'c2c2c2c2-0001-4001-8001-000000000001', v_ts,
      '{}'::jsonb, '[]'::jsonb, '{}'::jsonb
    );
    execute 'set constraints all immediate';
    raise exception 'rollback-marcador-valido' using errcode = 'P0001';
  exception when others then
    if sqlerrm like 'rollback-marcador-valido%' then v_failed := true; else raise; end if;
  end;
  execute 'set constraints all deferred';
  if not v_failed then raise exception 'consistencia: par válido no pasó verificación'; end if;
  if exists (
    select 1 from public.hr_candidates
     where id in ('d2d2d2d2-0036-4036-8036-000000000036','d2d2d2d2-0037-4037-8037-000000000037')
  ) then
    raise exception 'consistencia: el par válido de prueba no se revirtió';
  end if;
end $sec21$;

-- 22. Error intermedio después de mover documentos: rollback total y reintento
do $sec22$
declare
  v_preview jsonb;
  v_result jsonb;
  v_failed boolean;
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0038-4038-8038-000000000038', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0039-4039-8039-000000000039', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes,
    status, attempts, attempt_id, analysis_status, analysis_profile
  ) values
    ('e2e2e2e2-0038-4038-8038-000000000038','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0038-4038-8038-000000000038','rb-s.pdf','e2e2e2e2-0038-4038-8038-000000000038/f2f2f2f2-0038-4038-8038-000000000038.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0038-4038-8038-000000000038','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"RB S"},"summary":"S","experience":[],"education":[],"skills":{},"additional":{}}'),
    ('e2e2e2e2-0039-4039-8039-000000000039','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0039-4039-8039-000000000039','rb-t.pdf','e2e2e2e2-0039-4039-8039-000000000039/f2f2f2f2-0039-4039-8039-000000000039.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0039-4039-8039-000000000039','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"RB T"},"summary":"T","experience":[],"education":[],"skills":{},"additional":{}}');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0038-4038-8038-000000000038' where id = 'd2d2d2d2-0038-4038-8038-000000000038';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0039-4039-8039-000000000039' where id = 'd2d2d2d2-0039-4039-8039-000000000039';

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0038-4038-8038-000000000038',
    'd2d2d2d2-0039-4039-8039-000000000039',
    'e2e2e2e2-0039-4039-8039-000000000039'
  );

  execute $ddl$
    create or replace function pg_temp.cv_test_fail_merge_event()
    returns trigger
    language plpgsql
    as $fn$
    begin
      raise exception 'fallo simulado merge';
    end;
    $fn$
  $ddl$;
  execute 'drop trigger if exists cv_test_fail_merge_event on public.cv_candidate_merges';
  execute 'create trigger cv_test_fail_merge_event before insert on public.cv_candidate_merges for each row execute function pg_temp.cv_test_fail_merge_event()';

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0038-4038-8038-000000000038',
      'd2d2d2d2-0039-4039-8039-000000000039',
      'e2e2e2e2-0039-4039-8039-000000000039',
      '{}'::jsonb,
      v_preview->'expected'
    );
  exception when others then
    if sqlerrm like '%fallo simulado merge%' then v_failed := true; else raise; end if;
  end;
  execute 'drop trigger if exists cv_test_fail_merge_event on public.cv_candidate_merges';
  if not v_failed then raise exception 'rollback intermedio: no se produjo el error simulado'; end if;
  if exists (
    select 1 from public.hr_candidates
     where id in ('d2d2d2d2-0038-4038-8038-000000000038','d2d2d2d2-0039-4039-8039-000000000039')
       and merged_into_candidate_id is not null
  ) or exists (
    select 1 from public.cv_documents
     where id = 'e2e2e2e2-0038-4038-8038-000000000038'
       and candidate_id is distinct from 'd2d2d2d2-0038-4038-8038-000000000038'
  ) or exists (
    select 1 from public.cv_documents
     where id = 'e2e2e2e2-0039-4039-8039-000000000039'
       and candidate_id is distinct from 'd2d2d2d2-0039-4039-8039-000000000039'
  ) or exists (
    select 1 from public.cv_candidate_merges
     where source_candidate_id = 'd2d2d2d2-0038-4038-8038-000000000038'
  ) or exists (
    select 1 from public.hr_candidate_changes
     where candidate_id = 'd2d2d2d2-0039-4039-8039-000000000039' and merge_id is not null
  ) then
    raise exception 'rollback intermedio: quedó estado parcial tras el fallo';
  end if;

  v_result := public.merge_cv_candidates(
    'd2d2d2d2-0038-4038-8038-000000000038',
    'd2d2d2d2-0039-4039-8039-000000000039',
    'e2e2e2e2-0039-4039-8039-000000000039',
    '{}'::jsonb,
    v_preview->'expected'
  );
  if coalesce((v_result->>'ok')::boolean, false) is not true then
    raise exception 'rollback intermedio: el reintento con el mismo expected falló';
  end if;
  if not exists (
    select 1 from public.hr_candidates
     where id = 'd2d2d2d2-0038-4038-8038-000000000038'
       and merged_into_candidate_id = 'd2d2d2d2-0039-4039-8039-000000000039'
  ) then
    raise exception 'rollback intermedio: el reintento no completó la fusión';
  end if;
end $sec22$;

-- 23. Contratos estáticos: RLS, SECURITY DEFINER, search_path y privilegios
do $sec23$
declare
  v_name text;
  v_proc record;
begin
  if not exists (
    select 1 from pg_class
     where oid = 'public.cv_candidate_merges'::regclass and relrowsecurity
  ) then
    raise exception 'seguridad: cv_candidate_merges sin RLS';
  end if;
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'cv_candidate_merges'
       and cmd = 'SELECT' and 'authenticated' = any(roles)
  ) then
    raise exception 'seguridad: falta política SELECT de cv_candidate_merges';
  end if;
  if has_table_privilege('authenticated', 'public.cv_candidate_merges', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_candidate_merges', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_candidate_merges', 'DELETE')
     or has_table_privilege('authenticated', 'public.hr_candidates', 'INSERT')
     or has_table_privilege('authenticated', 'public.hr_candidates', 'UPDATE')
     or has_table_privilege('authenticated', 'public.hr_candidates', 'DELETE')
     or has_table_privilege('authenticated', 'public.cv_documents', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_documents', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_documents', 'DELETE')
     or has_table_privilege('authenticated', 'public.hr_candidate_changes', 'INSERT')
     or has_table_privilege('authenticated', 'public.hr_candidate_changes', 'UPDATE')
     or has_table_privilege('authenticated', 'public.hr_candidate_changes', 'DELETE') then
    raise exception 'seguridad: authenticated conserva escritura directa';
  end if;
  if has_table_privilege('anon', 'public.cv_candidate_merges', 'SELECT') then
    raise exception 'seguridad: anon puede leer cv_candidate_merges';
  end if;

  if not has_function_privilege('authenticated', 'public.preview_cv_candidate_merge(uuid, uuid, uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'seguridad: authenticated no puede ejecutar preview/merge';
  end if;
  if has_function_privilege('anon', 'public.preview_cv_candidate_merge(uuid, uuid, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.preview_cv_candidate_merge(uuid, uuid, uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'seguridad: rol no autorizado puede ejecutar preview/merge';
  end if;
  if not has_function_privilege('service_role', 'public.delete_cv_documents_safe(uuid[])', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.cleanup_cv_orphan_candidates(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.delete_cv_documents_safe(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.cleanup_cv_orphan_candidates(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.delete_cv_documents_safe(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.cleanup_cv_orphan_candidates(uuid[])', 'EXECUTE') then
    raise exception 'seguridad: privilegios de borrado/limpieza incorrectos';
  end if;

  foreach v_name in array array[
    'preview_cv_candidate_merge','merge_cv_candidates','delete_cv_documents_safe',
    'cleanup_cv_orphan_candidates','cv_candidate_merge_expected','cv_validate_merge_overrides',
    'cv_guard_hr_candidate_merge','cv_guard_document_candidate_state',
    'cv_guard_hr_candidate_delete','cv_guard_merge_event_delete','cv_assert_candidate_merge_consistency'
  ] loop
    select p.prosecdef, p.proconfig into v_proc
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_name
     limit 1;
    if not found then
      raise exception 'seguridad: falta la función public.%', v_name;
    end if;
    if v_proc.prosecdef is not true
       or not exists (select 1 from unnest(coalesce(v_proc.proconfig, array[]::text[])) c where c = 'search_path=""') then
      raise exception 'seguridad: public.% debe ser SECURITY DEFINER con search_path vacío', v_name;
    end if;
  end loop;

  select p.prosecdef, p.proconfig into v_proc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'cv_profile_effective_value'
   limit 1;
  if not found
     or v_proc.prosecdef is not false
     or not exists (select 1 from unnest(coalesce(v_proc.proconfig, array[]::text[])) c where c = 'search_path=""') then
    raise exception 'seguridad: cv_profile_effective_value debe ser invoker con search_path vacío';
  end if;
end $sec23$;

-- 24. cv_candidate_merges append-only real: UPDATE/DELETE rechazados y privilegios efectivos
do $sec24$
declare
  v_event_id uuid;
  v_failed boolean;
  v_fk_profile uuid := 'c2c2c2c2-0099-4099-8099-000000000099';
  v_fk_event_id uuid;
  v_fk_preview jsonb;
  v_fk_result jsonb;
  v_prev_claims text := current_setting('request.jwt.claims');
begin
  select id into v_event_id
    from public.cv_candidate_merges
   order by merged_at
   limit 1;
  if v_event_id is null then
    raise exception 'append-only: no hay evento existente para probar UPDATE';
  end if;

  v_failed := false;
  begin
    update public.cv_candidate_merges
       set documents = '[]'::jsonb,
           decisions = '{}'::jsonb
     where id = v_event_id;
  exception when others then
    if sqlerrm like '%append-only%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'append-only: PostgreSQL aceptó UPDATE de snapshots/decisiones';
  end if;

  v_failed := false;
  begin
    update public.cv_candidate_merges
       set source_candidate_id = target_candidate_id
     where id = v_event_id;
  exception when others then
    if sqlerrm like '%append-only%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'append-only: PostgreSQL aceptó UPDATE de procedencia';
  end if;

  v_failed := false;
  begin
    delete from public.cv_candidate_merges where id = v_event_id;
  exception when others then
    if sqlerrm like '%append-only%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'append-only: PostgreSQL aceptó DELETE de evento';
  end if;

  if not exists (select 1 from public.cv_candidate_merges where id = v_event_id) then
    raise exception 'append-only: el evento desapareció tras intentos rechazados';
  end if;

  -- La FK de merged_by es RESTRICT y coherente con la inmutabilidad: eliminar
  -- el perfil relacionado debe fallar sin modificar el evento.
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.cv_candidate_merges'::regclass
       and conname = 'cv_candidate_merges_merged_by_fkey'
       and contype = 'f'
       and confdeltype = 'r'
  ) then
    raise exception 'FK merged_by: no está configurada como ON DELETE RESTRICT';
  end if;
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_fk_profile, 'merge.fk@example.test', '{"name":"Merge FK"}'::jsonb);
  perform set_config('request.jwt.claims', '', true);
  update public.profiles
     set role = 'admin', department = 'hr', active = true, is_super_admin = false
   where id = v_fk_profile;
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0060-4060-8060-000000000060', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0061-4061-8061-000000000061', 'c2c2c2c2-0001-4001-8001-000000000001');
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type,
    size_bytes, status, attempts, attempt_id, analysis_status, analysis_profile
  ) values
    ('e2e2e2e2-0060-4060-8060-000000000060','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0060-4060-8060-000000000060','fk-s.pdf','e2e2e2e2-0060-4060-8060-000000000060/f2f2f2f2-0060-4060-8060-000000000060.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0060-4060-8060-000000000060','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"FK S"},"summary":"S","experience":[],"education":[],"skills":{},"additional":{}}'),
    ('e2e2e2e2-0061-4061-8061-000000000061','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0061-4061-8061-000000000061','fk-t.pdf','e2e2e2e2-0061-4061-8061-000000000061/f2f2f2f2-0061-4061-8061-000000000061.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0061-4061-8061-000000000061','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"FK T"},"summary":"T","experience":[],"education":[],"skills":{},"additional":{}}');
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0060-4060-8060-000000000060' where id = 'd2d2d2d2-0060-4060-8060-000000000060';
  update public.hr_candidates set current_document_id = 'e2e2e2e2-0061-4061-8061-000000000061' where id = 'd2d2d2d2-0061-4061-8061-000000000061';

  perform set_config(
    'request.jwt.claims',
    '{"sub":"c2c2c2c2-0099-4099-8099-000000000099","role":"authenticated"}',
    true
  );
  v_fk_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0060-4060-8060-000000000060',
    'd2d2d2d2-0061-4061-8061-000000000061',
    'e2e2e2e2-0061-4061-8061-000000000061'
  );
  v_fk_result := public.merge_cv_candidates(
    'd2d2d2d2-0060-4060-8060-000000000060',
    'd2d2d2d2-0061-4061-8061-000000000061',
    'e2e2e2e2-0061-4061-8061-000000000061',
    '{}'::jsonb,
    v_fk_preview->'expected'
  );
  v_fk_event_id := (v_fk_result->>'merge_id')::uuid;
  perform set_config('request.jwt.claims', v_prev_claims, true);

  v_failed := false;
  begin
    delete from public.profiles where id = v_fk_profile;
  exception when foreign_key_violation then
    if sqlerrm like '%cv_candidate_merges_merged_by_fkey%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'FK merged_by: permitió eliminar el perfil referenciado';
  end if;
  if not exists (select 1 from public.profiles where id = v_fk_profile) then
    raise exception 'FK merged_by: el perfil desapareció tras el rechazo';
  end if;
  if not exists (
    select 1 from public.cv_candidate_merges
     where id = v_fk_event_id
       and merged_by = v_fk_profile
  ) then
    raise exception 'FK merged_by: el evento perdió la identidad de merged_by';
  end if;

  -- Edición de perfil: rechaza claves indexadas fuera de rango o no canónicas.
  v_failed := false;
  begin
    perform public.update_cv_candidate_profile(
      'd2d2d2d2-0023-4023-8023-000000000023',
      '{"experience.9.company":"Fuera de rango"}'::jsonb
    );
  exception when others then
    if sqlerrm like 'Campo de perfil fuera de rango%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'perfil: permitió guardar un override indexado fuera de rango';
  end if;

  v_failed := false;
  begin
    perform public.update_cv_candidate_profile(
      'd2d2d2d2-0023-4023-8023-000000000023',
      '{"experience.01.company":"Alias"}'::jsonb
    );
  exception when others then
    if sqlerrm like 'Campo de perfil no permitido%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'perfil: permitió guardar un índice con ceros a la izquierda';
  end if;

  v_failed := false;
  begin
    perform public.cv_validate_merge_overrides(
      '{"experience.01.company":"Alias"}'::jsonb,
      '{"schema_version":"cv-profile-v2","experience":[{"company":"A"}]}'::jsonb
    );
  exception when others then
    if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'merge: cv_validate_merge_overrides aceptó un índice no canónico';
  end if;

  if not has_table_privilege('authenticated', 'public.cv_candidate_merges', 'SELECT') then
    raise exception 'permisos fusión: authenticated no conserva SELECT';
  end if;
  if has_table_privilege('authenticated', 'public.cv_candidate_merges', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_candidate_merges', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_candidate_merges', 'DELETE')
     or has_table_privilege('authenticated', 'public.cv_candidate_merges', 'TRUNCATE') then
    raise exception 'permisos fusión: authenticated conserva escritura directa';
  end if;
  if has_table_privilege('anon', 'public.cv_candidate_merges', 'SELECT')
     or has_table_privilege('anon', 'public.cv_candidate_merges', 'INSERT')
     or has_table_privilege('anon', 'public.cv_candidate_merges', 'UPDATE')
     or has_table_privilege('anon', 'public.cv_candidate_merges', 'DELETE') then
    raise exception 'permisos fusión: anon conserva privilegios';
  end if;
  if has_table_privilege('service_role', 'public.cv_candidate_merges', 'SELECT')
     or has_table_privilege('service_role', 'public.cv_candidate_merges', 'INSERT')
     or has_table_privilege('service_role', 'public.cv_candidate_merges', 'UPDATE')
     or has_table_privilege('service_role', 'public.cv_candidate_merges', 'DELETE')
     or has_table_privilege('service_role', 'public.cv_candidate_merges', 'TRUNCATE') then
    raise exception 'permisos fusión: service_role conserva privilegios directos';
  end if;
  if exists (
    select 1
      from pg_class c,
           lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
     where c.oid = 'public.cv_candidate_merges'::regclass
       and acl.grantee = 0
  ) then
    raise exception 'permisos fusión: PUBLIC conserva privilegios en cv_candidate_merges';
  end if;
end $sec24$;

-- 24b. Claves indexadas: propiedad ausente, JSON null, tipo no-array,
-- índice válido y fuera de rango en las funciones de perfil y fusión.
do $sec24b$
declare
  v_case record;
  v_failed boolean;
  v_result jsonb;
  v_candidate uuid := 'd2d2d2d2-0070-4070-8070-000000000070';
  v_document uuid := 'e2e2e2e2-0070-4070-8070-000000000070';
  v_admin uuid := 'c2c2c2c2-0001-4001-8001-000000000001';
begin
  -- cv_validate_merge_overrides: perfiles sin la sección, con null JSON,
  -- con tipos distintos de array y con índice fuera de rango.
  for v_case in
    select * from (values
      ('experience ausente', '{"schema_version":"cv-profile-v2"}'::jsonb, '{"experience.0.company":"X"}'::jsonb),
      ('experience null', '{"schema_version":"cv-profile-v2","experience":null}'::jsonb, '{"experience.0.company":"X"}'::jsonb),
      ('education ausente', '{"schema_version":"cv-profile-v2"}'::jsonb, '{"education.0.institution":"X"}'::jsonb),
      ('languages objeto', '{"schema_version":"cv-profile-v2","languages":{"0":{"name":"Ingles"}}}'::jsonb, '{"languages.0.name":"Ingles"}'::jsonb),
      ('certifications texto', '{"schema_version":"cv-profile-v2","certifications":"Cert"}'::jsonb, '{"certifications.0.name":"Cert"}'::jsonb),
      ('courses numero', '{"schema_version":"cv-profile-v2","courses":1}'::jsonb, '{"courses.0.name":"Curso"}'::jsonb),
      ('courses null', '{"schema_version":"cv-profile-v2","courses":null}'::jsonb, '{"courses.0.name":"Curso"}'::jsonb),
      ('experience fuera de rango', '{"schema_version":"cv-profile-v2","experience":[{"company":"A"}]}'::jsonb, '{"experience.1.company":"X"}'::jsonb)
    ) as cases(label, profile, overrides)
  loop
    v_failed := false;
    begin
      perform public.cv_validate_merge_overrides(v_case.overrides, v_case.profile);
    exception when others then
      if sqlerrm like 'merge_profile_invalid%' then v_failed := true; else raise; end if;
    end;
    if not v_failed then
      raise exception 'merge: % no fue rechazado', v_case.label;
    end if;
  end loop;

  -- Índice 0 válido en secciones con arreglo real.
  perform public.cv_validate_merge_overrides(
    '{"experience.0.company":"A","education.0.institution":"U"}'::jsonb,
    '{"schema_version":"cv-profile-v2","experience":[{"company":"A"}],"education":[{"institution":"U"}]}'::jsonb
  );

  -- Fixture aislado para update_cv_candidate_profile.
  insert into public.hr_candidates (id, created_by)
  values (v_candidate, v_admin);
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path,
    mime_type, size_bytes, status, attempts, attempt_id, analysis_status, analysis_profile
  ) values (
    v_document, v_admin, v_candidate, 'edge-profile.pdf',
    'e2e2e2e2-0070-4070-8070-000000000070/f2f2f2f2-0070-4070-8070-000000000070.pdf',
    'application/pdf', 1024, 'completed', 1,
    'a2a2a2a2-0070-4070-8070-000000000070', 'ok',
    '{"schema_version":"cv-profile-v2","experience":[]}'::jsonb
  );
  update public.hr_candidates set current_document_id = v_document where id = v_candidate;

  -- Perfiles sin sección, con null JSON y con tipos no-array: rechazo seguro.
  for v_case in
    select * from (values
      ('perfil experience ausente', '{"schema_version":"cv-profile-v2"}'::jsonb, 'experience.0.company'),
      ('perfil experience null', '{"schema_version":"cv-profile-v2","experience":null}'::jsonb, 'experience.0.company'),
      ('perfil education ausente', '{"schema_version":"cv-profile-v2"}'::jsonb, 'education.0.institution'),
      ('perfil languages objeto', '{"schema_version":"cv-profile-v2","languages":{"0":{"name":"Ingles"}}}'::jsonb, 'languages.0.name'),
      ('perfil certifications texto', '{"schema_version":"cv-profile-v2","certifications":"Cert"}'::jsonb, 'certifications.0.name'),
      ('perfil courses null', '{"schema_version":"cv-profile-v2","courses":null}'::jsonb, 'courses.0.name'),
      ('perfil courses numero', '{"schema_version":"cv-profile-v2","courses":1}'::jsonb, 'courses.0.name')
    ) as cases(label, profile, field_path)
  loop
    update public.cv_documents set analysis_profile = v_case.profile where id = v_document;
    v_failed := false;
    begin
      perform public.update_cv_candidate_profile(
        v_candidate,
        jsonb_build_object(v_case.field_path, 'Valor')
      );
    exception when others then
      if sqlerrm like 'Campo de perfil fuera de rango%' then v_failed := true; else raise; end if;
    end;
    if not v_failed then
      raise exception 'perfil: % no fue rechazado', v_case.label;
    end if;
  end loop;

  -- Índices válidos en un perfil con arreglos reales.
  update public.cv_documents
     set analysis_profile = '{"schema_version":"cv-profile-v2","experience":[{"company":"A"}],"education":[{"institution":"U"}],"languages":[],"certifications":[],"courses":[]}'::jsonb
   where id = v_document;
  v_result := public.update_cv_candidate_profile(
    v_candidate,
    '{"experience.0.company":"A","education.0.institution":"U"}'::jsonb
  );
  if coalesce((v_result->>'ok')::boolean, false) is not true
     or v_result->'profile_overrides' is distinct from
        '{"experience.0.company":"A","education.0.institution":"U"}'::jsonb then
    raise exception 'perfil: el índice válido no se guardó correctamente: %', v_result;
  end if;

  -- Índice fuera de rango incluso junto a una clave válida.
  v_failed := false;
  begin
    perform public.update_cv_candidate_profile(
      v_candidate,
      '{"experience.0.company":"A","experience.1.company":"Fuera"}'::jsonb
    );
  exception when others then
    if sqlerrm like 'Campo de perfil fuera de rango%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'perfil: el índice fuera de rango no fue rechazado';
  end if;
end $sec24b$;

-- 25. Vista previa bloquea explícitamente cuando no hay vigente y hay overrides
do $sec25$
declare
  v_preview jsonb;
  v_failed boolean;
begin
  insert into public.hr_candidates (id, created_by, profile_overrides) values
    ('d2d2d2d2-0040-4040-8040-000000000040', 'c2c2c2c2-0001-4001-8001-000000000001', '{"summary":"origen"}'::jsonb),
    ('d2d2d2d2-0041-4041-8041-000000000041', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
    ('d2d2d2d2-0042-4042-8042-000000000042', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb),
    ('d2d2d2d2-0043-4043-8043-000000000043', 'c2c2c2c2-0001-4001-8001-000000000001', '{}'::jsonb);

  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0040-4040-8040-000000000040',
    'd2d2d2d2-0041-4041-8041-000000000041',
    null
  );
  if jsonb_array_length(v_preview->'blockers') <> 1
     or not exists (
       select 1 from jsonb_array_elements(v_preview->'blockers') b
        where b->>'code' = 'merge_no_current_document'
     ) then
    raise exception 'sin vigente: blocker inesperado %', v_preview->'blockers';
  end if;

  v_failed := false;
  begin
    perform public.merge_cv_candidates(
      'd2d2d2d2-0040-4040-8040-000000000040',
      'd2d2d2d2-0041-4041-8041-000000000041',
      null,
      '{}'::jsonb,
      v_preview->'expected'
    );
  exception when others then
    if sqlerrm like 'merge_no_current_document%' then v_failed := true; else raise; end if;
  end;
  if not v_failed then
    raise exception 'sin vigente: la RPC de ejecución no rechazó overrides sin documento';
  end if;

  -- Sin overrides que reconciliar, la ausencia de vigente no bloquea.
  v_preview := public.preview_cv_candidate_merge(
    'd2d2d2d2-0042-4042-8042-000000000042',
    'd2d2d2d2-0043-4043-8043-000000000043',
    null
  );
  if v_preview->'blockers' <> '[]'::jsonb then
    raise exception 'sin vigente: bloqueó una fusión sin overrides %', v_preview->'blockers';
  end if;
  if exists (
    select 1 from public.hr_candidates
     where id in (
       'd2d2d2d2-0040-4040-8040-000000000040','d2d2d2d2-0041-4041-8041-000000000041',
       'd2d2d2d2-0042-4042-8042-000000000042','d2d2d2d2-0043-4043-8043-000000000043'
     )
       and merged_into_candidate_id is not null
  ) then
    raise exception 'sin vigente: el rechazo dejó estado parcial';
  end if;
end $sec25$;

-- 26. Ciclo preexistente en datos inconsistentes: el trigger lo detecta sin recursión infinita
set local statement_timeout = '5000';
do $sec26$
declare
  v_prev_role text := current_setting('session_replication_role');
  v_failed boolean := false;
begin
  begin
    perform set_config('session_replication_role', 'replica', true);
    insert into public.hr_candidates (id, created_by) values
      ('d2d2d2d2-0044-4044-8044-000000000044', 'c2c2c2c2-0001-4001-8001-000000000001'),
      ('d2d2d2d2-0045-4045-8045-000000000045', 'c2c2c2c2-0001-4001-8001-000000000001'),
      ('d2d2d2d2-0046-4046-8046-000000000046', 'c2c2c2c2-0001-4001-8001-000000000001');
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0045-4045-8045-000000000045',
           merged_at = now()
     where id = 'd2d2d2d2-0044-4044-8044-000000000044';
    update public.hr_candidates
       set merged_into_candidate_id = 'd2d2d2d2-0044-4044-8044-000000000044',
           merged_at = now()
     where id = 'd2d2d2d2-0045-4045-8045-000000000045';
    perform set_config('session_replication_role', v_prev_role, true);

    begin
      update public.hr_candidates
         set merged_into_candidate_id = 'd2d2d2d2-0044-4044-8044-000000000044',
             merged_at = now()
       where id = 'd2d2d2d2-0046-4046-8046-000000000046';
    exception when others then
      if sqlerrm like '%ciclo%' then v_failed := true; else raise; end if;
    end;
    if not v_failed then
      raise exception 'ciclo preexistente: el trigger no detectó el ciclo';
    end if;
    if exists (
      select 1 from public.hr_candidates
       where id = 'd2d2d2d2-0046-4046-8046-000000000046'
         and merged_into_candidate_id is not null
    ) then
      raise exception 'ciclo preexistente: el rechazo dejó estado parcial';
    end if;
    raise exception 'rollback-ciclo-preexistente' using errcode = 'P0001';
  exception when others then
    perform set_config('session_replication_role', coalesce(v_prev_role, 'origin'), true);
    if sqlerrm not like 'rollback-ciclo-preexistente%' then
      raise;
    end if;
  end;
end $sec26$;
reset statement_timeout;
do $sec26_check$
begin
  if exists (
    select 1 from public.hr_candidates
     where id in (
       'd2d2d2d2-0044-4044-8044-000000000044',
       'd2d2d2d2-0045-4045-8045-000000000045',
       'd2d2d2d2-0046-4046-8046-000000000046'
     )
  ) then
    raise exception 'ciclo preexistente: los fixtures sintéticos no se revirtieron';
  end if;
end $sec26_check$;

-- 27. Vista previa detecta cadenas de reemplazo inválidas sin escribir
do $sec27$
declare
  v_preview jsonb;
  v_failed boolean;
  v_case record;
  v_candidates_before jsonb;
  v_candidates_after jsonb;
  v_docs_before jsonb;
  v_docs_after jsonb;
  v_events_before int;
  v_events_after int;
  v_prev_role text := current_setting('session_replication_role');
begin
  insert into public.hr_candidates (id, created_by) values
    ('d2d2d2d2-0050-4050-8050-000000000050', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0051-4051-8051-000000000051', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0052-4052-8052-000000000052', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0053-4053-8053-000000000053', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0054-4054-8054-000000000054', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0055-4055-8055-000000000055', 'c2c2c2c2-0001-4001-8001-000000000001'),
    ('d2d2d2d2-0057-4057-8057-000000000057', 'c2c2c2c2-0001-4001-8001-000000000001');

  -- Caso 1: referencia a un documento inexistente (se inserta saltando la FK
  -- solo para simular datos inconsistentes).
  perform set_config('session_replication_role', 'replica', true);
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type,
    size_bytes, status, attempts, attempt_id, replaces_document_id
  ) values (
    'e2e2e2e2-0050-4050-8050-000000000050',
    'c2c2c2c2-0001-4001-8001-000000000001',
    'd2d2d2d2-0050-4050-8050-000000000050',
    'ghost.pdf',
    'e2e2e2e2-0050-4050-8050-000000000050/f2f2f2f2-0050-4050-8050-000000000050.pdf',
    'application/pdf', 1024, 'completed', 1,
    'a2a2a2a2-0050-4050-8050-000000000050',
    'e2e2e2e2-9999-4999-8999-000000000099'
  );
  perform set_config('session_replication_role', v_prev_role, true);

  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type,
    size_bytes, status, attempts, attempt_id
  ) values
    ('e2e2e2e2-0051-4051-8051-000000000051','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0051-4051-8051-000000000051','case1-t.pdf','e2e2e2e2-0051-4051-8051-000000000051/f2f2f2f2-0051-4051-8051-000000000051.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0051-4051-8051-000000000051'),
    ('e2e2e2e2-0054-4054-8054-000000000054','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0054-4054-8054-000000000054','third.pdf','e2e2e2e2-0054-4054-8054-000000000054/f2f2f2f2-0054-4054-8054-000000000054.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0054-4054-8054-000000000054');

  -- Caso 2: referencia a un documento de una tercera ficha fuera de la unión.
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type,
    size_bytes, status, attempts, attempt_id, replaces_document_id
  ) values (
    'e2e2e2e2-0052-4052-8052-000000000052','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0052-4052-8052-000000000052','outside.pdf','e2e2e2e2-0052-4052-8052-000000000052/f2f2f2f2-0052-4052-8052-000000000052.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0052-4052-8052-000000000052','e2e2e2e2-0054-4054-8054-000000000054'
  );
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type,
    size_bytes, status, attempts, attempt_id
  ) values (
    'e2e2e2e2-0053-4053-8053-000000000053','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0053-4053-8053-000000000053','case2-t.pdf','e2e2e2e2-0053-4053-8053-000000000053/f2f2f2f2-0053-4053-8053-000000000053.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0053-4053-8053-000000000053'
  );

  -- Caso 3: ciclo de reemplazos entre dos documentos de la misma ficha.
  insert into public.cv_documents (
    id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type,
    size_bytes, status, attempts, attempt_id
  ) values
    ('e2e2e2e2-0055-4055-8055-000000000055','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0055-4055-8055-000000000055','cycle-a.pdf','e2e2e2e2-0055-4055-8055-000000000055/f2f2f2f2-0055-4055-8055-000000000055.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0055-4055-8055-000000000055'),
    ('e2e2e2e2-0056-4056-8056-000000000056','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0055-4055-8055-000000000055','cycle-b.pdf','e2e2e2e2-0056-4056-8056-000000000056/f2f2f2f2-0056-4056-8056-000000000056.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0056-4056-8056-000000000056'),
    ('e2e2e2e2-0057-4057-8057-000000000057','c2c2c2c2-0001-4001-8001-000000000001','d2d2d2d2-0057-4057-8057-000000000057','case3-t.pdf','e2e2e2e2-0057-4057-8057-000000000057/f2f2f2f2-0057-4057-8057-000000000057.pdf','application/pdf',1024,'completed',1,'a2a2a2a2-0057-4057-8057-000000000057');
  update public.cv_documents
     set replaces_document_id = 'e2e2e2e2-0055-4055-8055-000000000055'
   where id = 'e2e2e2e2-0056-4056-8056-000000000056';
  update public.cv_documents
     set replaces_document_id = 'e2e2e2e2-0056-4056-8056-000000000056'
   where id = 'e2e2e2e2-0055-4055-8055-000000000055';

  for v_case in
    select * from (values
      (1, 'd2d2d2d2-0050-4050-8050-000000000050'::uuid, 'd2d2d2d2-0051-4051-8051-000000000051'::uuid),
      (2, 'd2d2d2d2-0052-4052-8052-000000000052'::uuid, 'd2d2d2d2-0053-4053-8053-000000000053'::uuid),
      (3, 'd2d2d2d2-0055-4055-8055-000000000055'::uuid, 'd2d2d2d2-0057-4057-8057-000000000057'::uuid)
    ) as t(case_no, source_id, target_id)
  loop
    select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]'::jsonb)
      into v_candidates_before
      from public.hr_candidates c
     where c.id in (
       'd2d2d2d2-0050-4050-8050-000000000050','d2d2d2d2-0051-4051-8051-000000000051',
       'd2d2d2d2-0052-4052-8052-000000000052','d2d2d2d2-0053-4053-8053-000000000053',
       'd2d2d2d2-0054-4054-8054-000000000054','d2d2d2d2-0055-4055-8055-000000000055',
       'd2d2d2d2-0057-4057-8057-000000000057'
     );
    select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]'::jsonb)
      into v_docs_before
      from public.cv_documents d
     where d.candidate_id in (
       'd2d2d2d2-0050-4050-8050-000000000050','d2d2d2d2-0051-4051-8051-000000000051',
       'd2d2d2d2-0052-4052-8052-000000000052','d2d2d2d2-0053-4053-8053-000000000053',
       'd2d2d2d2-0054-4054-8054-000000000054','d2d2d2d2-0055-4055-8055-000000000055',
       'd2d2d2d2-0057-4057-8057-000000000057'
     );
    select count(*) into v_events_before
      from public.cv_candidate_merges m
     where m.source_candidate_id in (v_case.source_id, v_case.target_id);

    v_preview := public.preview_cv_candidate_merge(v_case.source_id, v_case.target_id, null);

    select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]'::jsonb)
      into v_candidates_after
      from public.hr_candidates c
     where c.id in (
       'd2d2d2d2-0050-4050-8050-000000000050','d2d2d2d2-0051-4051-8051-000000000051',
       'd2d2d2d2-0052-4052-8052-000000000052','d2d2d2d2-0053-4053-8053-000000000053',
       'd2d2d2d2-0054-4054-8054-000000000054','d2d2d2d2-0055-4055-8055-000000000055',
       'd2d2d2d2-0057-4057-8057-000000000057'
     );
    select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]'::jsonb)
      into v_docs_after
      from public.cv_documents d
     where d.candidate_id in (
       'd2d2d2d2-0050-4050-8050-000000000050','d2d2d2d2-0051-4051-8051-000000000051',
       'd2d2d2d2-0052-4052-8052-000000000052','d2d2d2d2-0053-4053-8053-000000000053',
       'd2d2d2d2-0054-4054-8054-000000000054','d2d2d2d2-0055-4055-8055-000000000055',
       'd2d2d2d2-0057-4057-8057-000000000057'
     );
    select count(*) into v_events_after
      from public.cv_candidate_merges m
     where m.source_candidate_id in (v_case.source_id, v_case.target_id);

    if v_candidates_before is distinct from v_candidates_after
       or v_docs_before is distinct from v_docs_after
       or v_events_before <> v_events_after then
      raise exception 'cadena inválida caso %: la vista previa realizó escrituras', v_case.case_no;
    end if;
    if jsonb_array_length(v_preview->'blockers') <> 1
       or not exists (
         select 1 from jsonb_array_elements(v_preview->'blockers') b
          where b->>'code' = 'invalid_replacement_chain'
       ) then
      raise exception 'cadena inválida caso %: blocker inesperado %', v_case.case_no, v_preview->'blockers';
    end if;

    v_failed := false;
    begin
      perform public.merge_cv_candidates(
        v_case.source_id,
        v_case.target_id,
        null,
        '{}'::jsonb,
        v_preview->'expected'
      );
    exception when others then
      if sqlerrm like 'merge_invalid_replacement_chain%' then v_failed := true; else raise; end if;
    end;
    if not v_failed then
      raise exception 'cadena inválida caso %: merge no revalidó la cadena', v_case.case_no;
    end if;
  end loop;

  if exists (
    select 1 from public.cv_candidate_merges
     where source_candidate_id in (
       'd2d2d2d2-0050-4050-8050-000000000050',
       'd2d2d2d2-0052-4052-8052-000000000052',
       'd2d2d2d2-0055-4055-8055-000000000055'
     )
  ) or exists (
    select 1 from public.hr_candidates
     where id in (
       'd2d2d2d2-0050-4050-8050-000000000050','d2d2d2d2-0051-4051-8051-000000000051',
       'd2d2d2d2-0052-4052-8052-000000000052','d2d2d2d2-0053-4053-8053-000000000053',
       'd2d2d2d2-0055-4055-8055-000000000055','d2d2d2d2-0057-4057-8057-000000000057'
     )
       and merged_into_candidate_id is not null
  ) then
    raise exception 'cadena inválida: los rechazos dejaron estado parcial';
  end if;
end $sec27$;

rollback;

-- 28. Concurrencia con dblink sobre fixtures commiteados y limpiados al final.
do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: concurrencia solo sobre portal_test (actual: %).', current_database();
  end if;
  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: concurrencia exige conexión TCP local 127.0.0.1.';
  end if;
end $$;

delete from public.cv_documents
 where candidate_id in ('d3d3d3d3-0001-4001-8001-000000000001','d3d3d3d3-0002-4002-8002-000000000002');
delete from public.hr_candidates
 where id in ('d3d3d3d3-0001-4001-8001-000000000001','d3d3d3d3-0002-4002-8002-000000000002');
delete from auth.users where id = 'c3c3c3c3-0001-4001-8001-000000000001';

insert into auth.users (id, email, raw_user_meta_data)
values ('c3c3c3c3-0001-4001-8001-000000000001', 'merge.conc@example.test', '{"name":"Merge Conc"}'::jsonb);
update public.profiles
   set role = 'admin', department = 'hr', active = true, is_super_admin = false
 where id = 'c3c3c3c3-0001-4001-8001-000000000001';
insert into public.hr_candidates (id, created_by) values
  ('d3d3d3d3-0001-4001-8001-000000000001', 'c3c3c3c3-0001-4001-8001-000000000001'),
  ('d3d3d3d3-0002-4002-8002-000000000002', 'c3c3c3c3-0001-4001-8001-000000000001');
insert into public.cv_documents (
  id, uploaded_by, candidate_id, original_file_name, storage_path, mime_type, size_bytes,
  status, attempts, attempt_id, analysis_status, analysis_profile
) values
  ('e3e3e3e3-0001-4001-8001-000000000001','c3c3c3c3-0001-4001-8001-000000000001','d3d3d3d3-0001-4001-8001-000000000001','conc-s.pdf','e3e3e3e3-0001-4001-8001-000000000001/f3f3f3f3-0001-4001-8001-000000000001.pdf','application/pdf',1024,'completed',1,'a3a3a3a3-0001-4001-8001-000000000001','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Conc S"},"summary":"S","experience":[],"education":[],"skills":{},"additional":{}}'),
  ('e3e3e3e3-0002-4002-8002-000000000002','c3c3c3c3-0001-4001-8001-000000000001','d3d3d3d3-0002-4002-8002-000000000002','conc-t.pdf','e3e3e3e3-0002-4002-8002-000000000002/f3f3f3f3-0002-4002-8002-000000000002.pdf','application/pdf',1024,'completed',1,'a3a3a3a3-0002-4002-8002-000000000002','ok','{"schema_version":"cv-profile-v2","candidate":{"full_name":"Conc T"},"summary":"T","experience":[],"education":[],"skills":{},"additional":{}}');
update public.hr_candidates set current_document_id = 'e3e3e3e3-0001-4001-8001-000000000001' where id = 'd3d3d3d3-0001-4001-8001-000000000001';
update public.hr_candidates set current_document_id = 'e3e3e3e3-0002-4002-8002-000000000002' where id = 'd3d3d3d3-0002-4002-8002-000000000002';

create temp table if not exists merge_conc_result (ok boolean, msg text);
truncate merge_conc_result;

do $conc$
declare
  v_admin uuid := 'c3c3c3c3-0001-4001-8001-000000000001';
  v_s uuid := 'd3d3d3d3-0001-4001-8001-000000000001';
  v_t uuid := 'd3d3d3d3-0002-4002-8002-000000000002';
  v_ds uuid := 'e3e3e3e3-0001-4001-8001-000000000001';
  v_dt uuid := 'e3e3e3e3-0002-4002-8002-000000000002';
  v_conninfo text;
  v_claims text := '{"sub":"c3c3c3c3-0001-4001-8001-000000000001","role":"authenticated"}';
  v_preview jsonb;
  v_preview_rev jsonb;
  v_expected jsonb;
  v_expected_rev jsonb;
  v_reply jsonb;
  v_ok boolean := true;
  v_error text := null;
  v_connected1 boolean := false;
  v_connected2 boolean := false;
begin
  begin
    v_conninfo := format(
      'host=127.0.0.1 port=%s dbname=%s user=%s',
      inet_server_port(), current_database(), current_user
    );
    perform dblink_connect('cv_conc_1', v_conninfo);
    v_connected1 := true;
    perform dblink_connect('cv_conc_2', v_conninfo);
    v_connected2 := true;

    perform * from dblink(
      'cv_conc_1',
      format('select set_config(''request.jwt.claims'', %L, false)', v_claims)
    ) as t(x text);
    perform * from dblink(
      'cv_conc_2',
      format('select set_config(''request.jwt.claims'', %L, false)', v_claims)
    ) as t(x text);

    perform set_config('request.jwt.claims', v_claims, true);
    v_preview := public.preview_cv_candidate_merge(v_s, v_t, v_dt);
    v_preview_rev := public.preview_cv_candidate_merge(v_t, v_s, v_dt);
    v_expected := v_preview->'expected';
    v_expected_rev := v_preview_rev->'expected';

    -- A) Dos fusiones concurrentes con la misma fuente: la segunda espera y
    --    recibe merge_retryable_conflict; ninguna confirma.
    perform dblink_exec('cv_conc_1', 'BEGIN');
    perform * from dblink(
      'cv_conc_1',
      format(
        'select public.merge_cv_candidates(%L,%L,%L,%L::jsonb,%L::jsonb)',
        v_s, v_t, v_dt, '{}', v_expected
      )
    ) as t(x jsonb);
    perform dblink_exec('cv_conc_2', 'BEGIN');
    begin
      perform * from dblink(
        'cv_conc_2',
        format(
          'select public.merge_cv_candidates(%L,%L,%L,%L::jsonb,%L::jsonb)',
          v_s, v_t, v_dt, '{}', v_expected
        )
      ) as t(x jsonb);
      raise exception 'concurrencia misma fuente: la segunda fusión no falló';
    exception when others then
      if sqlerrm not like '%merge_retryable_conflict%' then raise; end if;
    end;
    perform dblink_exec('cv_conc_2', 'ROLLBACK');
    perform dblink_exec('cv_conc_1', 'ROLLBACK');

    -- B) Direcciones cruzadas: el orden global de bloqueo evita el deadlock y
    --    la segunda operación también recibe el error retryable.
    perform dblink_exec('cv_conc_1', 'BEGIN');
    perform * from dblink(
      'cv_conc_1',
      format(
        'select public.merge_cv_candidates(%L,%L,%L,%L::jsonb,%L::jsonb)',
        v_s, v_t, v_dt, '{}', v_expected
      )
    ) as t(x jsonb);
    perform dblink_exec('cv_conc_2', 'BEGIN');
    begin
      perform * from dblink(
        'cv_conc_2',
        format(
          'select public.merge_cv_candidates(%L,%L,%L,%L::jsonb,%L::jsonb)',
          v_t, v_s, v_dt, '{}', v_expected_rev
        )
      ) as t(x jsonb);
      raise exception 'concurrencia cruzada: la segunda fusión no falló';
    exception when others then
      if sqlerrm not like '%merge_retryable_conflict%' then raise; end if;
    end;
    perform dblink_exec('cv_conc_2', 'ROLLBACK');
    perform dblink_exec('cv_conc_1', 'ROLLBACK');

    -- C) Fusión vs delete_cv_documents_safe: bloquea ficha antes del documento.
    perform dblink_exec('cv_conc_1', 'BEGIN');
    perform * from dblink(
      'cv_conc_1',
      format(
        'select public.merge_cv_candidates(%L,%L,%L,%L::jsonb,%L::jsonb)',
        v_s, v_t, v_dt, '{}', v_expected
      )
    ) as t(x jsonb);
    perform dblink_exec('cv_conc_2', 'BEGIN');
    perform dblink_exec('cv_conc_2', 'SET LOCAL lock_timeout = ''500ms''');
    begin
      perform * from dblink(
        'cv_conc_2',
        format('select public.delete_cv_documents_safe(array[%L]::uuid[])', v_dt)
      ) as t(x jsonb);
      raise exception 'concurrencia delete: no respetó el bloqueo de ficha';
    exception when others then
      if sqlerrm not like '%delete_retryable_conflict%' then raise; end if;
    end;
    perform dblink_exec('cv_conc_2', 'ROLLBACK');
    perform dblink_exec('cv_conc_1', 'ROLLBACK');

    -- D) Fusión vs limpieza de huérfanas: la RPC devuelve retryable sin borrar.
    perform dblink_exec('cv_conc_1', 'BEGIN');
    perform * from dblink(
      'cv_conc_1',
      format(
        'select public.merge_cv_candidates(%L,%L,%L,%L::jsonb,%L::jsonb)',
        v_s, v_t, v_dt, '{}', v_expected
      )
    ) as t(x jsonb);
    perform dblink_exec('cv_conc_2', 'BEGIN');
    perform dblink_exec('cv_conc_2', 'SET LOCAL lock_timeout = ''500ms''');
    select x::jsonb into v_reply
      from dblink(
        'cv_conc_2',
        format('select public.cleanup_cv_orphan_candidates(array[%L]::uuid[])::text', v_s)
      ) as t(x text);
    if coalesce((v_reply->>'ok')::boolean, false) is not false
       or coalesce((v_reply->>'retryable')::boolean, false) is not true
       or jsonb_array_length(v_reply->'deleted_ids') <> 0 then
      raise exception 'concurrencia limpieza: respuesta inesperada %', v_reply;
    end if;
    perform dblink_exec('cv_conc_2', 'ROLLBACK');
    perform dblink_exec('cv_conc_1', 'ROLLBACK');

    -- Tras los rollbacks nada cambió.
    if exists (
      select 1 from public.hr_candidates
       where id in (v_s, v_t) and merged_into_candidate_id is not null
    ) or exists (
      select 1 from public.cv_documents where id = v_ds
        and candidate_id is distinct from v_s
    ) or exists (
      select 1 from public.cv_documents where id = v_dt
        and candidate_id is distinct from v_t
    ) or exists (
      select 1 from public.cv_candidate_merges
       where source_candidate_id in (v_s, v_t)
    ) then
      raise exception 'concurrencia: los rollbacks dejaron estado parcial';
    end if;
  exception when others then
    v_ok := false;
    v_error := sqlerrm;
  end;

  begin
    if v_connected1 then perform dblink_exec('cv_conc_1', 'ROLLBACK'); end if;
  exception when others then null;
  end;
  begin
    if v_connected2 then perform dblink_exec('cv_conc_2', 'ROLLBACK'); end if;
  exception when others then null;
  end;
  begin
    if v_connected1 then perform dblink_disconnect('cv_conc_1'); end if;
  exception when others then null;
  end;
  begin
    if v_connected2 then perform dblink_disconnect('cv_conc_2'); end if;
  exception when others then null;
  end;

  delete from public.cv_documents where candidate_id in (v_s, v_t);
  delete from public.hr_candidates where id in (v_s, v_t);
  delete from auth.users where id = v_admin;

  insert into merge_conc_result (ok, msg) values (v_ok, v_error);
end $conc$;

do $$
declare
  v_result record;
begin
  select * into v_result from merge_conc_result;
  if not found or v_result.ok is not true then
    raise exception 'concurrencia dblink falló: %', coalesce(v_result.msg, 'sin resultado');
  end if;
end $$;
drop table merge_conc_result;

\echo 'TESTS 80 CV CANDIDATE MERGE OK'
