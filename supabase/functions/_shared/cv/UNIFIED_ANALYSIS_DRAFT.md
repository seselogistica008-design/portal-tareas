# CV: procesamiento unificado (borrador, no activar)

## Estado y alcance

La rama prepara la unificación de una solicitud IA para nuevas cargas normales de OpenAI. No se ha ejecutado ninguna prueba, migración ni despliegue. No hay cambio de frontend, modelo, secretos, RLS, CV históricos ni conversaciones existentes.

La bandera servidor CV_UNIFIED_ANALYSIS_ENABLED debe estar ausente o false hasta que la migración y las pruebas de equivalencia se aprueben. Si se activa prematuramente, la RPC faltante impide completar la ruta unificada; no se debe activar como prueba en producción. Los reintentos (attempts > 0), reemplazos, filas sin ficha y proveedores no compatibles conservan la ruta anterior.

## Contrato

- El mismo archivo PDF se adjunta con visión; no se omite la lectura de imágenes. Para DOCX se conservan archivo original y texto extraído localmente.
- El esquema original visual_pages, facts y professional_summary conserva todos sus campos. Un campo adicional chat_initial contiene párrafos, pendientes concretos y conclusión con referencias xN. Se remapean las referencias con el validador existente.
- El chat conserva literalmente el prompt inicial y el prompt de sistema. Las reglas de chat solo aplican a chat_initial, las del resumen estructurado no cambian.
- Los párrafos solo afirman hechos explícitos, válidos y no bloqueados según las referencias aceptadas. Los pendientes pueden citar hechos ambiguos o contradictorios. La comprobación de referencias y números es conservadora, **no verifica semánticamente toda afirmación** ni demuestra equivalencia de calidad.
- Si el borrador no supera sus controles, no se guarda como turno. Se conserva el resultado estructurado y el navegador ejecuta initialize como antes. La ruta correcta guarda análisis + turno 1 y initialize devuelve los turnos existentes sin volver a llamar a IA.
- Si la respuesta combinada completa falla (p. ej. ai_incomplete), no se hace un reintento oculto de pago. Se conserva el mecanismo de error y los siguientes intentos usan la ruta anterior. Se mantiene el límite actual de 16384 tokens de salida hasta medirlo: el resultado unificado puede requerir más tokens.
- El resumen visible de cv_documents y analysis_profile.summary debe ser idéntico al turno inicial, como en el flujo actual. El uso de tokens unificado se contabiliza únicamente en cv_documents; el turno tiene 0/0 como indicador de que no hubo una segunda llamada, no de que generar texto sea gratuito.
- No registrar texto, evidencias, nombres ni rutas de archivos. Solo modo de procesamiento y códigos de fallback.

## Borrador de RPC transaccional — NO ejecutar todavía

SQL revisado de la RPC aditiva. La CLI no está disponible; la migración registrada por Supabase deberá archivarse usando su versión real. No activar la ruta unificada sin verificar permisos y completar las pruebas de equivalencia.

```sql
-- Additive, server-only RPC. No existing rows or processing flags are modified.
create function public.complete_cv_with_initial_chat(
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
     or p_file_sha256 is null or p_file_sha256 !~ '^[0-9a-f]{64}

Security review: use SECURITY INVOKER with service_role-only EXECUTE, never grant browser users; confirm service_role table grants and API exposure in staging. The Edge Function already authenticates the HR administrator and checks visible access before claiming and authorizing the AI call. The caller-supplied actor is the server-verified auth.userId, never browser input. A failure during conversation/turn insert must undo document and hash-reservation changes. The transaction must not hold locks during AI calls.

## Acceptance criteria before enabling

1. Synthetic PDF digital, scanned, mixed, multicolumn, and DOCX: compare all accepted structured fields and complete factual coverage against current baseline; compare the narrative, name/area if supported, headings, concrete pending items, conclusion, 150–250 words when sufficient; verify no extra ungrounded claims. Mock tests alone do not establish actual provider quality.
2. Exactly one provider invocation for a valid new unified CV; original PDF bytes or DOCX bytes plus text; preserve old schemas, prompts, provider and output limits. Validate incomplete, refusal, malformed payload and invalid references; don't persist an invalid chat draft.
3. SQL tests on disposable DB: correct attempt/hash, expired reservation, tombstone, missing/merged candidate, duplicate turn/conversation, rollback after injected insert failure, concurrent processing/delete/merge; direct anon/authenticated RPC denied. Confirm no orphan conversation and no change to existing turns. Test explicit legacy fallback and disabled flag.
4. Test network interruption after commit: reload completed document and existing conversation, no second inference. Each candidate has its own turn 1. Confirm chat opens in read-only UI, with no frontend change. No real CV reprocessing.
5. Measure end-to-end median/p95 and combined token usage on synthetic documents. Compare against baseline separately; one request does not imply half cost or latency. Reconcile diagnostic PR #77 before merging if both touch cv-process/index.ts.
6. After review and explicit authorization: create migration, apply only to approved environment, deploy exact reviewed code with flag false, validate, enable only after acceptance and approval. Roll back by setting flag false; existing unified conversations remain readable. Do not change the AI enable/pause gates.

     or p_completed is null or jsonb_typeof(p_completed) <> 'object'
     or p_completed->>'status' is distinct from 'completed'
     or p_completed->>'file_sha256' is distinct from p_file_sha256
     or p_completed->>'prompt_version' is distinct from 'cv-facts-v6-unified-chat'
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
     or (p_completed->>'tokens_in') !~ '^[0-9]+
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
     or v_doc.attempts <> 1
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
     or (p_completed->>'tokens_out') !~ '^[0-9]+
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
     or v_doc.attempts <> 1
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
$;

revoke all on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  to service_role;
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
     or v_doc.attempts <> 1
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
$;

revoke all on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  to service_role;
```

Security review: use SECURITY INVOKER with service_role-only EXECUTE, never grant browser users; confirm service_role table grants and API exposure in staging. The Edge Function already authenticates the HR administrator and checks visible access before claiming and authorizing the AI call. The caller-supplied actor is the server-verified auth.userId, never browser input. A failure during conversation/turn insert must undo document and hash-reservation changes. The transaction must not hold locks during AI calls.

## Acceptance criteria before enabling

1. Synthetic PDF digital, scanned, mixed, multicolumn, and DOCX: compare all accepted structured fields and complete factual coverage against current baseline; compare the narrative, name/area if supported, headings, concrete pending items, conclusion, 150–250 words when sufficient; verify no extra ungrounded claims. Mock tests alone do not establish actual provider quality.
2. Exactly one provider invocation for a valid new unified CV; original PDF bytes or DOCX bytes plus text; preserve old schemas, prompts, provider and output limits. Validate incomplete, refusal, malformed payload and invalid references; don't persist an invalid chat draft.
3. SQL tests on disposable DB: correct attempt/hash, expired reservation, tombstone, missing/merged candidate, duplicate turn/conversation, rollback after injected insert failure, concurrent processing/delete/merge; direct anon/authenticated RPC denied. Confirm no orphan conversation and no change to existing turns. Test explicit legacy fallback and disabled flag.
4. Test network interruption after commit: reload completed document and existing conversation, no second inference. Each candidate has its own turn 1. Confirm chat opens in read-only UI, with no frontend change. No real CV reprocessing.
5. Measure end-to-end median/p95 and combined token usage on synthetic documents. Compare against baseline separately; one request does not imply half cost or latency. Reconcile diagnostic PR #77 before merging if both touch cv-process/index.ts.
6. After review and explicit authorization: create migration, apply only to approved environment, deploy exact reviewed code with flag false, validate, enable only after acceptance and approval. Roll back by setting flag false; existing unified conversations remain readable. Do not change the AI enable/pause gates.
