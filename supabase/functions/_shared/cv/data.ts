/* Acceso a Supabase para las Edge Functions. Usa service_role solo después de
   autorizar al usuario; las lecturas visibles se hacen con el JWT del usuario
   para que RLS confirme el acceso. */

import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

import type { FunctionEnv } from '../auth.ts';
import { HttpError } from '../errors.ts';
import { logEvent } from '../log.ts';
import {
  BUCKET,
  NON_TOMBSTONE_FILTER,
  UUID_RE,
  isDeletePendingCode
} from './constants.ts';
import { persistMarkError } from './mark-error.ts';
import type {
  AcquireHashReservationResult,
  ActivateReplacementResult,
  CvDocumentState
} from './process.ts';
import type { AiResult } from './ai/types.ts';
import type { CvAnalysisPersistence } from './analysis/persistence.ts';
import { buildCompletedUpdatePayload } from './analysis/persistence.ts';
import type { CvProfileV2 } from './analysis/profile.ts';
import type { InitialChatDraft } from './unified-analysis.ts';
import { CV_CHAT_INITIAL_PROMPT } from './chat-prompt.ts';
import type { CvDocumentInsert, CvReplacementDraft } from './validation.ts';

interface CvRow {
  id: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  status: string;
  attempts: number;
  attempt_id: string | null;
  created_at: string;
  updated_at: string;
  error_code: string | null;
  candidate_id?: string | null;
  replaces_document_id?: string | null;
}

export function mapCvRow(row: CvRow): CvDocumentState {
  return {
    id: row.id,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes) || 0,
    status: row.status,
    attempts: Number(row.attempts) || 0,
    attemptId: row.attempt_id || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    errorCode: row.error_code || '',
    candidateId: row.candidate_id || null,
    replacesDocumentId: row.replaces_document_id || null
  };
}

function envUrl(env: FunctionEnv): string {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  if (!url) throw new HttpError(500, 'internal');
  return url;
}

export function serviceClient(env: FunctionEnv) {
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!key) throw new HttpError(500, 'internal');
  return createClient(envUrl(env), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

export function userClient(env: FunctionEnv, token: string) {
  const key = String(env.SUPABASE_ANON_KEY || '');
  if (!key) throw new HttpError(500, 'internal');
  return createClient(envUrl(env), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
}

export async function findVisibleDocument(
  env: FunctionEnv,
  token: string,
  documentId: string
): Promise<CvDocumentState | null> {
  const client = userClient(env, token);
  const { data, error } = await client
    .from('cv_documents')
    .select('id,storage_path,mime_type,size_bytes,status,attempts,attempt_id,created_at,updated_at,error_code,candidate_id,replaces_document_id')
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new HttpError(500, 'internal');
  if (!data) return null;
  return mapCvRow(data as CvRow);
}

/** Adquiere en PostgreSQL la reserva atómica del SHA-256 para este documento
 *  e intento. No devuelve ni registra el hash ni el propietario de la reserva:
 *  solo el estado necesario para decidir si puede continuar hacia la IA. */
export async function acquireCvHashReservation(
  env: FunctionEnv,
  documentId: string,
  attemptId: string,
  sha256: string
): Promise<AcquireHashReservationResult> {
  const client = serviceClient(env);
  let data: unknown = null;
  let error: unknown = null;
  try {
    const result = await client.rpc('acquire_cv_hash_reservation', {
      p_document_id: documentId,
      p_attempt_id: attemptId,
      p_file_sha256: sha256
    });
    data = result.data;
    error = result.error;
  } catch (caught) {
    error = caught;
  }

  if (error) {
    logEvent('cv-process', {
      outcome: 'hash_reservation_failed',
      documentId,
      code: safeErrorCode(error)
    });
    return { status: 'error' };
  }

  const status = data && typeof data === 'object'
    ? (data as { status?: unknown }).status
    : null;
  if (status === 'acquired' || status === 'duplicate' || status === 'lease_lost') {
    return { status };
  }
  return { status: 'error' };
}

interface CandidateCleanupResult {
  ok: boolean;
  stage?: 'reference_check' | 'candidate_delete';
  code?: string;
  attempted?: number;
  remaining?: number;
}

function safeErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(code)) return code;
  }
  return error ? 'exception' : 'unknown';
}

function logCandidateCleanupFailure(result: CandidateCleanupResult): void {
  logEvent('cv-create', {
    outcome: 'candidate_cleanup_failed',
    stage: result.stage || 'unknown',
    count: result.attempted || 0,
    remaining: result.remaining || 0,
    code: result.code || 'unknown'
  });
}

function logDocumentCleanupFailure(stage: string, count: number, error: unknown): void {
  logEvent('cv-create', {
    outcome: 'document_cleanup_failed',
    stage,
    count,
    code: safeErrorCode(error)
  });
}

/** Limpieza protegida de fichas sin documentos. La RPC bloquea las fichas y
 *  nunca elimina fichas fusionadas, referenciadas por eventos o con auditoría. */
async function deleteOrphanCandidates(
  client: ReturnType<typeof serviceClient>,
  candidateIds: string[]
): Promise<CandidateCleanupResult> {
  const uniqueIds = Array.from(new Set(candidateIds));
  if (!uniqueIds.length) return { ok: true };

  try {
    const result = await client.rpc('cleanup_cv_orphan_candidates', {
      p_candidate_ids: uniqueIds
    });
    if (result.error || !result.data || (result.data as { ok?: unknown }).ok !== true) {
      const retryable = !!(result.data && (result.data as { retryable?: unknown }).retryable === true);
      return {
        ok: false,
        stage: 'candidate_delete',
        code: result.error
          ? safeErrorCode(result.error)
          : retryable ? 'retryable' : 'invalid_response',
        attempted: uniqueIds.length,
        remaining: uniqueIds.length
      };
    }
  } catch (caught) {
    return {
      ok: false,
      stage: 'candidate_delete',
      code: safeErrorCode(caught),
      attempted: uniqueIds.length,
      remaining: uniqueIds.length
    };
  }
  return { ok: true };
}

export async function insertDocuments(
  env: FunctionEnv,
  rows: CvDocumentInsert[]
): Promise<void> {
  if (!rows.length) return;
  const client = serviceClient(env);
  const candidateIds = rows.map((row) => row.candidate_id);
  const candidates = rows.map((row) => ({
    id: row.candidate_id,
    created_by: row.uploaded_by
  }));

  const candidatesResult = await client.from('hr_candidates').insert(candidates);
  if (candidatesResult.error) throw new HttpError(500, 'internal');

  const { error } = await client.from('cv_documents').insert(rows);
  if (error) {
    // Rollback de fichas recién creadas: solo se borran las que no tengan
    // ningún documento asociado. Si la limpieza falla se registra y se
    // conserva el error original; nunca se informa éxito.
    const cleanup = await deleteOrphanCandidates(client, candidateIds);
    if (!cleanup.ok) logCandidateCleanupFailure(cleanup);
    throw new HttpError(500, 'internal');
  }

  // La carga inicial ya es el documento vigente del candidato, aunque esté
  // pendiente de subida y procesamiento. Un reemplazo no usa esta función.
  for (const row of rows) {
    const pointerResult = await client
      .from('hr_candidates')
      .update({ current_document_id: row.id })
      .eq('id', row.candidate_id)
      .select('id');
    if (
      pointerResult.error ||
      !Array.isArray(pointerResult.data) ||
      pointerResult.data.length !== 1
    ) {
      const rollback = await deleteDocumentRows(env, rows.map((item) => item.id));
      if (!rollback.ok) {
        logEvent('cv-create', {
          outcome: 'document_cleanup_failed',
          stage: 'candidate_pointer',
          count: rows.length,
          code: pointerResult.error ? safeErrorCode(pointerResult.error) : 'incomplete_update'
        });
      }
      throw new HttpError(500, 'internal');
    }
  }
}

/** Registra un reemplazo pending en el mismo candidato mediante la RPC
 *  atómica prepare_cv_replacement(). No crea otro candidato y no mueve aún
 *  el documento vigente. */
export async function insertReplacementDocument(
  env: FunctionEnv,
  oldDocumentId: string,
  draft: CvReplacementDraft
): Promise<{ candidateId: string }> {
  const client = serviceClient(env);
  let data: unknown = null;
  let error: unknown = null;
  try {
    const result = await client.rpc('prepare_cv_replacement', {
      p_old_document_id: oldDocumentId,
      p_new_document_id: draft.id,
      p_uploaded_by: draft.uploaded_by,
      p_original_file_name: draft.original_file_name,
      p_storage_path: draft.storage_path,
      p_mime_type: draft.mime_type,
      p_size_bytes: draft.size_bytes
    });
    data = result.data;
    error = result.error;
  } catch (caught) {
    error = caught;
  }

  if (error) {
    const code = String((error as { code?: unknown }).code || '');
    logEvent('cv-create', {
      outcome: 'replacement_insert_failed',
      code: safeErrorCode(error)
    });
    if (code === 'PGRST202' || code === '42883') {
      throw new HttpError(503, 'replacement_unavailable');
    }
    if (code === 'P0002') throw new HttpError(404, 'not_found');
    if (
      code === 'P0001' ||
      code === '23505' ||
      code === '23503' ||
      code === '23514' ||
      code === '22P02'
    ) {
      throw new HttpError(409, 'replacement_conflict');
    }
    throw new HttpError(500, 'internal');
  }

  if (
    !data ||
    typeof data !== 'object' ||
    (data as { ok?: unknown }).ok !== true ||
    typeof (data as { candidate_id?: unknown }).candidate_id !== 'string' ||
    !(data as { candidate_id: string }).candidate_id
  ) {
    logEvent('cv-create', { outcome: 'replacement_insert_invalid' });
    throw new HttpError(500, 'internal');
  }

  return { candidateId: (data as { candidate_id: string }).candidate_id };
}

/** Activa un reemplazo ya validado y limpia el documento anterior. La RPC
 *  mueve el puntero y deja el anterior en tumba en la misma transacción; si
 *  la limpieza de Storage o de la fila falla, devuelve cleanup='pending' sin
 *  tocar el nuevo documento. Un reintento vuelve a llamar a la RPC idempotente. */
export async function activateCvReplacement(
  env: FunctionEnv,
  documentId: string
): Promise<ActivateReplacementResult> {
  const client = serviceClient(env);
  let data: unknown = null;
  let error: unknown = null;
  try {
    const result = await client.rpc('promote_cv_replacement', {
      p_document_id: documentId
    });
    data = result.data;
    error = result.error;
  } catch (caught) {
    error = caught;
  }

  if (error) {
    const code = String((error as { code?: unknown }).code || '');
    logEvent('cv-process', {
      outcome: 'replacement_activation_failed',
      documentId,
      code: safeErrorCode(error)
    });
    if (code === 'PGRST202' || code === '42883') {
      return { status: 'unavailable' };
    }
    if (code === 'P0002' || code === 'P0001' || code === '23505' || code === '40001') {
      return { status: 'conflict' };
    }
    return { status: 'error' };
  }

  if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
    return { status: 'error' };
  }

  const oldDocumentId = typeof (data as { old_document_id?: unknown }).old_document_id === 'string'
    ? String((data as { old_document_id: string }).old_document_id)
    : '';
  const storagePath = typeof (data as { storage_path?: unknown }).storage_path === 'string'
    ? String((data as { storage_path: string }).storage_path)
    : '';

  if (!oldDocumentId) {
    return { status: 'ok', replacedDocumentId: null, cleanup: 'deleted' };
  }
  if (!storagePath) {
    return { status: 'ok', replacedDocumentId: oldDocumentId, cleanup: 'pending' };
  }

  let removed = false;
  try {
    const result = await removeObject(env, storagePath);
    removed = result.ok === true;
  } catch {
    removed = false;
  }
  if (!removed) {
    return { status: 'ok', replacedDocumentId: oldDocumentId, cleanup: 'pending' };
  }

  let rowDeleted = false;
  try {
    const result = await deleteDocumentRow(env, oldDocumentId);
    rowDeleted = result.ok === true;
  } catch {
    rowDeleted = false;
  }
  return {
    status: 'ok',
    replacedDocumentId: oldDocumentId,
    cleanup: rowDeleted ? 'deleted' : 'pending'
  };
}

export async function deleteDocumentRows(
  env: FunctionEnv,
  ids: string[]
): Promise<{ ok: boolean }> {
  if (!ids.length) return { ok: true };
  const client = serviceClient(env);
  let candidateIds: string[] = [];
  try {
    const result = await client.rpc('delete_cv_documents_safe', { p_ids: ids });
    if (result.error || !result.data || (result.data as { ok?: unknown }).ok !== true) {
      logDocumentCleanupFailure('delete_documents', ids.length, result.error);
      return { ok: false };
    }
    const rawCandidates = (result.data as { candidate_ids?: unknown }).candidate_ids;
    if (Array.isArray(rawCandidates)) {
      candidateIds = rawCandidates.filter((id): id is string => typeof id === 'string' && id.length > 0);
    }
  } catch (error) {
    logDocumentCleanupFailure('delete_documents', ids.length, error);
    return { ok: false };
  }

  if (candidateIds.length) {
    const cleanup = await deleteOrphanCandidates(client, candidateIds);
    if (!cleanup.ok) {
      logCandidateCleanupFailure(cleanup);
      return { ok: false };
    }
  }
  return { ok: true };
}

export async function createUploadUrl(
  env: FunctionEnv,
  path: string
): Promise<{ token: string }> {
  const client = serviceClient(env);
  const { data, error } = await client
    .storage
    .from(BUCKET)
    .createSignedUploadUrl(path, { upsert: false });

  if (error || !data || typeof data.token !== 'string' || !data.token) {
    throw new HttpError(502, 'storage_sign_failed');
  }

  return { token: data.token };
}

export async function claimDocument(
  env: FunctionEnv,
  documentId: string,
  expectedStatus: string,
  expectedAttempts: number
): Promise<string | null> {
  const client = serviceClient(env);
  const attemptId = crypto.randomUUID();
  const { data, error } = await client
    .from('cv_documents')
    // Un reintento empieza limpio: el error anterior no debe bloquear la
    // autorización atómica ni el guardado del nuevo intento. El token
    // identifica de forma única este intento, aunque attempts se reutilice.
    .update({
      status: 'processing',
      attempts: expectedAttempts + 1,
      attempt_id: attemptId,
      error_code: null,
      // Un intento nuevo no hereda la traza de un intento fallido o incompleto.
      analysis_status: null,
      analysis_result: null,
      analysis_profile: null,
      file_sha256: null
    })
    .eq('id', documentId)
    .eq('status', expectedStatus)
    .eq('attempts', expectedAttempts)
    // Un error normal se puede reintentar; una tumba de eliminación no.
    .or(NON_TOMBSTONE_FILTER)
    .select('id');

  if (error) return null;
  return Array.isArray(data) && data.length === 1 ? attemptId : null;
}

/** Autoriza la llamada a IA en una sola transacción de PostgreSQL: valida el
 *  documento (processing, sin error y con el mismo attempt_id) y que la reserva
 *  SHA-256 siga existiendo en processing y pertenezca a ese documento e intento.
 *  Renueva ambos leases; cualquier rechazo o error devuelve false (falla
 *  cerrado) para que el worker no llame al proveedor. */
export async function authorizeAi(
  env: FunctionEnv,
  documentId: string,
  attemptId: string,
  fileSha256: string
): Promise<boolean> {
  if (
    !documentId ||
    !attemptId ||
    !/^[0-9a-f]{64}$/.test(fileSha256 || '')
  ) {
    return false;
  }

  const client = serviceClient(env);
  let data: unknown = null;
  let error: unknown = null;
  try {
    const result = await client.rpc('authorize_cv_ai_processing', {
      p_document_id: documentId,
      p_attempt_id: attemptId,
      p_file_sha256: fileSha256
    });
    data = result.data;
    error = result.error;
  } catch (caught) {
    error = caught;
  }

  if (error) {
    logEvent('cv-process', {
      outcome: 'ai_authorization_failed',
      documentId,
      code: safeErrorCode(error)
    });
    return false;
  }
  return data === true;
}

/** Marca la tumba de eliminación sin borrar aún la fila ni el objeto. */
export async function markDeleting(
  env: FunctionEnv,
  documentId: string,
  expectedStatus: string,
  expectedAttempts: number,
  expectedAttemptId: string,
  tombstoneCode: string
): Promise<boolean> {
  if (!isDeletePendingCode(tombstoneCode)) return false;

  const client = serviceClient(env);
  const base = client
    .from('cv_documents')
    .update({
      status: 'error',
      error_code: tombstoneCode,
      processed_at: null
    })
    .eq('id', documentId)
    .eq('status', expectedStatus)
    .eq('attempts', expectedAttempts)
    // No se vuelve a marcar una tumba ya existente.
    .or(NON_TOMBSTONE_FILTER);

  // Las filas anteriores a attempt_id tienen NULL: se comparan con IS NULL.
  const scoped = expectedAttemptId
    ? base.eq('attempt_id', expectedAttemptId)
    : base.is('attempt_id', null);

  const { data, error } = await scoped.select('id');

  if (error) return false;
  return Array.isArray(data) && data.length === 1;
}

export async function downloadDocument(
  env: FunctionEnv,
  storagePath: string
): Promise<Uint8Array> {
  const client = serviceClient(env);
  const { data, error } = await client.storage.from(BUCKET).download(storagePath);
  if (error || !data) throw new HttpError(502, 'download_failed');

  const buffer = await data.arrayBuffer();
  return new Uint8Array(buffer);
}

/** Finalizes the existing analysis and initial chat in one database transaction.
 * The RPC is server-only and must be migrated and verified before opt-in. */
export async function saveUnifiedCompleted(
  env: FunctionEnv,
  documentId: string,
  result: AiResult,
  attemptId: string,
  promptVersion: string,
  analysis: CvAnalysisPersistence | 'partial',
  profile: CvProfileV2,
  fileSha256: string,
  actorId: string,
  chatInitial: InitialChatDraft
): Promise<void> {
  if (!profile || !UUID_RE.test(documentId) || !UUID_RE.test(attemptId) || !UUID_RE.test(actorId) ||
      !/^[0-9a-f]{64}$/.test(fileSha256) || !chatInitial.text.trim() || chatInitial.text.length > 12000) {
    throw new HttpError(500, 'save_failed');
  }
  // Preserve the same final visible summary as the legacy chat, without
  // changing any other field of the validated analysis/profile.
  const payload = buildCompletedUpdatePayload(
    { ...result, analysis: { ...result.analysis, summary: chatInitial.text } },
    promptVersion, analysis, { ...profile, summary: chatInitial.text }, fileSha256
  );
  const client = serviceClient(env);
  const { data, error } = await client.rpc('complete_cv_with_initial_chat', {
    p_document_id: documentId,
    p_attempt_id: attemptId,
    p_actor_id: actorId,
    p_file_sha256: fileSha256,
    p_completed: payload,
    p_initial_prompt: CV_CHAT_INITIAL_PROMPT
  });
  if (error || typeof data !== 'string' || !UUID_RE.test(data)) {
    throw new HttpError(500, 'save_failed');
  }
}

export async function saveCompleted(
  env: FunctionEnv,
  documentId: string,
  result: AiResult,
  attemptId: string,
  promptVersion: string,
  analysis: CvAnalysisPersistence,
  profile: CvProfileV2,
  fileSha256: string
): Promise<void> {
  if (!profile || !/^[0-9a-f]{64}$/.test(fileSha256)) {
    throw new HttpError(500, 'save_failed');
  }
  const payload = buildCompletedUpdatePayload(
    result,
    promptVersion,
    analysis,
    profile,
    fileSha256
  );
  const client = serviceClient(env);
  const { data, error } = await client
    .from('cv_documents')
    .update(payload)
    .eq('id', documentId)
    .eq('status', 'processing')
    .eq('attempt_id', attemptId)
    .is('error_code', null)
    .select('id');

  if (error || !Array.isArray(data) || data.length !== 1) {
    throw new HttpError(500, 'save_failed');
  }
}

export async function markError(
  env: FunctionEnv,
  documentId: string,
  code: string,
  attemptId: string,
  fileSha256?: string
): Promise<void> {
  const client = serviceClient(env);
  const update: Record<string, unknown> = {
    status: 'error',
    error_code: code,
    processed_at: null
  };
  if (fileSha256 && /^[0-9a-f]{64}$/.test(fileSha256)) {
    update.file_sha256 = fileSha256;
  }

  await persistMarkError(
    documentId,
    code,
    attemptId,
    async (id, errorCode, token) => {
      const { data, error } = await client
        .from('cv_documents')
        .update({ ...update, error_code: errorCode })
        .eq('id', id)
        .eq('status', 'processing')
        .eq('attempt_id', token)
        .is('error_code', null)
        .select('id');

      return { error, data };
    },
    (event) => logEvent('cv-process', { ...event })
  );
}

export async function removeObject(
  env: FunctionEnv,
  storagePath: string
): Promise<{ ok: boolean; notFound?: boolean }> {
  const client = serviceClient(env);
  const { error } = await client.storage.from(BUCKET).remove([storagePath]);
  if (!error) return { ok: true };

  const status = Number(
    (error as { statusCode?: number }).statusCode ||
    (error as { status?: number }).status ||
    0
  );
  if (status === 404) return { ok: true, notFound: true };

  // Storage puede responder 400 o 404 con este texto cuando el objeto ya no
  // existe; el reintento debe poder borrar la fila sin quedarse atascado.
  const message = String((error as { message?: string }).message || '').toLowerCase();
  if (/not found|does not exist|no such object|object not found/.test(message)) {
    return { ok: true, notFound: true };
  }
  return { ok: false };
}

export async function deleteDocumentRow(
  env: FunctionEnv,
  documentId: string
): Promise<{ ok: boolean }> {
  const client = serviceClient(env);
  try {
    const result = await client.rpc('delete_cv_documents_safe', { p_ids: [documentId] });
    return { ok: !result.error && !!result.data && (result.data as { ok?: unknown }).ok === true };
  } catch {
    return { ok: false };
  }
}

export async function signReadUrl(
  env: FunctionEnv,
  storagePath: string,
  expiresIn: number
): Promise<string> {
  const client = serviceClient(env);
  const { data, error } = await client
    .storage
    .from(BUCKET)
    .createSignedUrl(storagePath, expiresIn);

  if (error || !data || typeof data.signedUrl !== 'string') {
    throw new HttpError(500, 'internal');
  }

  return data.signedUrl;
}
/** Elimina el historial conversacional al borrar explícitamente un CV.
 *  La sustitución de documentos usa otro flujo y conserva la conversación. */
export async function deleteCvConversation(
  env: FunctionEnv,
  documentId: string
): Promise<{ ok: boolean }> {
  const client = serviceClient(env);
  const conversation = await client
    .from('cv_conversations')
    .select('id')
    .eq('document_id', documentId)
    .maybeSingle();
  if (conversation.error) return { ok: false };
  if (!conversation.data) return { ok: true };

  const turns = await client
    .from('cv_chat_turns')
    .delete()
    .eq('conversation_id', conversation.data.id);
  if (turns.error) return { ok: false };

  const removed = await client
    .from('cv_conversations')
    .delete()
    .eq('id', conversation.data.id);
  return { ok: !removed.error };
}
