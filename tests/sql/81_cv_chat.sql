-- ============================================================
-- 81_cv_chat.sql
-- Persistencia, aislamiento RLS y conservación del historial al reemplazar CV.
-- Solo PostgreSQL local. Ejecutar después de schema.sql y 80_cv_candidate_merge.sql.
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
  ('c3c3c3c3-0001-4001-8001-000000000001', 'chat.rh.admin@example.test', '{"name":"Chat RH Admin"}'::jsonb),
  ('c3c3c3c3-0002-4002-8002-000000000002', 'chat.rh.member@example.test', '{"name":"Chat RH Member"}'::jsonb),
  ('c3c3c3c3-0003-4003-8003-000000000003', 'chat.it@example.test', '{"name":"Chat IT"}'::jsonb);

update public.profiles
   set role = 'admin', department = 'hr', active = true, is_super_admin = false
 where id = 'c3c3c3c3-0001-4001-8001-000000000001';
update public.profiles
   set role = 'member', department = 'hr', active = true, is_super_admin = false
 where id = 'c3c3c3c3-0002-4002-8002-000000000002';
update public.profiles
   set role = 'member', department = 'it', active = true, is_super_admin = false
 where id = 'c3c3c3c3-0003-4003-8003-000000000003';

insert into public.hr_candidates (id, created_by, profile_overrides)
values (
  'd3d3d3d3-0001-4001-8001-000000000001',
  'c3c3c3c3-0001-4001-8001-000000000001',
  '{}'::jsonb
);

insert into public.cv_documents (
  id, uploaded_by, candidate_id, original_file_name, storage_path,
  mime_type, size_bytes, status, attempts, summary
) values (
  'e3e3e3e3-0001-4001-8001-000000000001',
  'c3c3c3c3-0001-4001-8001-000000000001',
  'd3d3d3d3-0001-4001-8001-000000000001',
  'chat-candidate.pdf',
  'e3e3e3e3-0001-4001-8001-000000000001/f3f3f3f3-0001-4001-8001-000000000001.pdf',
  'application/pdf',
  1024,
  'completed',
  1,
  'Resumen ficticio de prueba.'
);

insert into public.cv_conversations (
  id, document_id, candidate_id, source_document_name, created_by
) values (
  'a3a3a3a3-0001-4001-8001-000000000001',
  'e3e3e3e3-0001-4001-8001-000000000001',
  'd3d3d3d3-0001-4001-8001-000000000001',
  'chat-candidate.pdf',
  'c3c3c3c3-0001-4001-8001-000000000001'
);

insert into public.cv_chat_turns (
  id, conversation_id, turn_number, user_message, assistant_message, model
) values (
  'b3b3b3b3-0001-4001-8001-000000000001',
  'a3a3a3a3-0001-4001-8001-000000000001',
  1,
  'Prompt inicial ficticio',
  'Respuesta ficticia del asistente.',
  'gpt-test'
);

\echo 'CV-CHAT-01: estructura y privilegios'
do $$
declare
  v_rls boolean;
  n integer;
begin
  select relrowsecurity into v_rls
  from pg_class where oid = 'public.cv_conversations'::regclass;
  if v_rls is not true then raise exception 'CV-CHAT-01: RLS desactivada en cv_conversations'; end if;

  select relrowsecurity into v_rls
  from pg_class where oid = 'public.cv_chat_turns'::regclass;
  if v_rls is not true then raise exception 'CV-CHAT-01: RLS desactivada en cv_chat_turns'; end if;

  if not has_table_privilege('authenticated', 'public.cv_conversations', 'SELECT')
     or not has_table_privilege('authenticated', 'public.cv_chat_turns', 'SELECT') then
    raise exception 'CV-CHAT-01: RH sin SELECT';
  end if;

  if has_table_privilege('authenticated', 'public.cv_conversations', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_conversations', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_conversations', 'DELETE')
     or has_table_privilege('authenticated', 'public.cv_chat_turns', 'INSERT')
     or has_table_privilege('authenticated', 'public.cv_chat_turns', 'UPDATE')
     or has_table_privilege('authenticated', 'public.cv_chat_turns', 'DELETE') then
    raise exception 'CV-CHAT-01: authenticated tiene DML directo';
  end if;

  if has_table_privilege('anon', 'public.cv_conversations', 'SELECT')
     or has_table_privilege('anon', 'public.cv_chat_turns', 'SELECT') then
    raise exception 'CV-CHAT-01: anon tiene SELECT';
  end if;

  select count(*) into n
  from pg_policies
  where schemaname = 'public'
    and tablename in ('cv_conversations', 'cv_chat_turns')
    and cmd = 'SELECT'
    and 'authenticated' = any(roles)
    and qual like '%is_cv_hr_viewer%';
  if n <> 2 then raise exception 'CV-CHAT-01: policies SELECT encontradas %, esperadas 2', n; end if;

  raise notice 'CV-CHAT-01 OK';
end $$;

\echo 'CV-CHAT-02: RH activo puede leer historial'
select set_config(
  'request.jwt.claims',
  '{"sub":"c3c3c3c3-0002-4002-8002-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.cv_conversations
   where id = 'a3a3a3a3-0001-4001-8001-000000000001';
  if n <> 1 then raise exception 'CV-CHAT-02: miembro RH no puede leer conversación'; end if;

  select count(*) into n from public.cv_chat_turns
   where conversation_id = 'a3a3a3a3-0001-4001-8001-000000000001';
  if n <> 1 then raise exception 'CV-CHAT-02: miembro RH no puede leer turnos'; end if;
end $$;
reset role;

\echo 'CV-CHAT-03: usuario fuera de RH no puede leer ni escribir'
select set_config(
  'request.jwt.claims',
  '{"sub":"c3c3c3c3-0003-4003-8003-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.cv_conversations;
  if n <> 0 then raise exception 'CV-CHAT-03: usuario IT leyó conversaciones'; end if;

  begin
    insert into public.cv_chat_turns (
      conversation_id, turn_number, user_message, assistant_message, model
    ) values (
      'a3a3a3a3-0001-4001-8001-000000000001',
      2,
      'mensaje no autorizado',
      'respuesta no autorizada',
      'gpt-test'
    );
    raise exception 'CV-CHAT-03: INSERT directo inesperadamente permitido';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

\echo 'CV-CHAT-04: reemplazo conserva la conversación aunque se elimine el documento anterior'
delete from public.cv_documents
 where id = 'e3e3e3e3-0001-4001-8001-000000000001';

do $$
declare
  v_document_id uuid;
  n integer;
begin
  select document_id into v_document_id
    from public.cv_conversations
   where id = 'a3a3a3a3-0001-4001-8001-000000000001';
  if v_document_id is not null then
    raise exception 'CV-CHAT-04: document_id no se liberó al borrar documento';
  end if;

  select count(*) into n
    from public.cv_chat_turns
   where conversation_id = 'a3a3a3a3-0001-4001-8001-000000000001';
  if n <> 1 then raise exception 'CV-CHAT-04: historial no se conservó'; end if;
end $$;

rollback;

\echo '81_cv_chat.sql: todas las comprobaciones terminaron correctamente.'
