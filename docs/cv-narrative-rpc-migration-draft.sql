-- REVIEW ONLY: migration candidate, not applied. Generate a versioned migration
-- after reviewing the live RPC and taking an authorized backup. Do not execute
-- schema.sql as a whole. Existing signature, role checks and locks retained.

create or replace function public.complete_cv_with_initial_chat(
  p_document_id uuid,
  p_attempt_id uuid,
  p_actor_id uuid,
  p_file_sha256 text,
  p_completed jsonb,
  p_initial_prompt text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_candidate_id uuid;
  v_doc public.cv_documents%rowtype;
  v_conversation_id uuid;
  v_summary text;
  v_model text;
begin
  if current_user <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_document_id is null or p_attempt_id is null or p_actor_id is null
     or p_file_sha256 is null or p_file_sha256 !~ '^[0-9a-f]{64}$'
     or p_completed is null or jsonb_typeof(p_completed) <> 'object'
     or p_completed->>'status' is distinct from 'completed'
     or p_completed->>'file_sha256' is distinct from p_file_sha256
     or coalesce(p_completed->>'prompt_version', '') not in ('cv-facts-v6-unified-chat', 'cv-narrative-v1')
     or (p_completed->>'prompt_version' = 'cv-narrative-v1' and p_completed->>'analysis_status' is distinct from 'partial')
     or p_initial_prompt is distinct from 'Analiza la información de este CV y genera un resumen ejecutivo profesional para Recursos Humanos de entre 150 y 250 palabras. Utiliza exclusivamente la información proporcionada. No inventes experiencia, habilidades ni logros. Distingue los datos documentados de aquellos que necesitan confirmación. Redacta el resultado de manera natural, objetiva y profesional, evitando repetir innecesariamente los datos.'
  then raise exception 'invalid_completion' using errcode = '22023'; end if;

  v_summary := p_completed->>'summary';
  v_model := p_completed->>'model';
  if v_summary is null or char_length(btrim(v_summary)) not between 1 and 12000
     or v_model is null or char_length(btrim(v_model)) not between 1 and 80
     or p_completed->'analysis_profile'->>'schema_version' is distinct from 'cv-profile-v2'
     or p_completed->'analysis_profile'->>'summary' is distinct from v_summary
     or p_completed->>'analysis_status' is null
     or p_completed->>'analysis_status' not in ('ok','partial')
     or jsonb_typeof(p_completed->'experience') is distinct from 'array'
     or jsonb_typeof(p_completed->'education') is distinct from 'array'
     or jsonb_typeof(p_completed->'skills') is distinct from 'object'
     or jsonb_typeof(p_completed->'additional') is distinct from 'object'
     or jsonb_typeof(p_completed->'analysis_profile') is distinct from 'object'
     or jsonb_typeof(p_completed->'tokens_in') is distinct from 'number'
     or jsonb_typeof(p_completed->'tokens_out') is distinct from 'number'
     or (p_completed->>'tokens_in') !~ '^[0-9]+$'
     or (p_completed->>'tokens_out') !~ '^[0-9]+$'
  then raise exception 'invalid_completion' using errcode = '22023'; end if;

  -- Same candidate -> document -> reservation lock order as merge/delete.
  select d.candidate_id into v_candidate_id
    from public.cv_documents d where d.id = p_document_id;
  if not found or v_candidate_id is null then
    raise exception 'completion_conflict' using errcode = '40001';
  end if;

  perform 1 from public.hr_candidates c
   where c.id = v_candidate_id
     and c.merged_into_candidate_id is null
     and c.current_document_id = p_document_id
   for update;
  if not found then raise exception 'completion_conflict' using errcode = '40001'; end if;

  select * into v_doc from public.cv_documents d
   where d.id = p_document_id for update;
  if not found or v_doc.candidate_id is distinct from v_candidate_id
     or v_doc.status <> 'processing'
     or v_doc.attempt_id is distinct from p_attempt_id
     or v_doc.error_code is not null
     or v_doc.replaces_document_id is not null
     or (p_completed->>'prompt_version' = 'cv-facts-v6-unified-chat' and v_doc.attempts <> 1)
     or (p_completed->>'prompt_version' = 'cv-narrative-v1' and v_doc.attempts < 1)
  then raise exception 'completion_conflict' using errcode = '40001'; end if;

  -- Do not overwrite or append to an existing conversation. Any concurrent
  -- insert is rejected by the existing unique constraint and rolls back.
  if exists (select 1 from public.cv_conversations c
             where c.document_id = p_document_id) then
    raise exception 'completion_conflict' using errcode = '40001';
  end if;

  -- Explicit allowlist. The existing hash-reservation trigger verifies the
  -- current attempt, hash ownership and expiry when status becomes completed.
  update public.cv_documents d set
    status = 'completed',
    candidate_name = p_completed->>'candidate_name',
    summary = v_summary,
    experience = p_completed->'experience',
    education = p_completed->'education',
    skills = p_completed->'skills',
    additional = p_completed->'additional',
    model = v_model,
    prompt_version = p_completed->>'prompt_version',
    tokens_in = (p_completed->>'tokens_in')::integer,
    tokens_out = (p_completed->>'tokens_out')::integer,
    analysis_status = p_completed->>'analysis_status',
    analysis_profile = p_completed->'analysis_profile',
    file_sha256 = p_file_sha256,
    processed_at = now(),
    error_code = null
  where d.id = p_document_id
    and d.status = 'processing'
    and d.attempt_id = p_attempt_id
    and d.error_code is null;
  if not found then raise exception 'completion_conflict' using errcode = '40001'; end if;

  insert into public.cv_conversations
    (document_id, candidate_id, source_document_name, created_by, last_turn)
  values
    (p_document_id, v_candidate_id, v_doc.original_file_name, p_actor_id, 1)
  returning id into v_conversation_id;

  insert into public.cv_chat_turns
    (conversation_id, turn_number, user_message, assistant_message, model, tokens_in, tokens_out)
  values
    (v_conversation_id, 1, p_initial_prompt, v_summary, v_model, 0, 0);

  return v_conversation_id;
end;
$function$;

revoke all on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  to service_role;
