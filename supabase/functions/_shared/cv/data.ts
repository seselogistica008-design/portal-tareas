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
  PROMPT_VERSION,
  isDeletePendingCode
} from './constants.ts';
import { persistMarkError } from './mark-error.ts';
import type { CvDocumentState } from './process.ts';
import type { AiResult } from './ai/types.ts';
import type { CvDocumentInsert } from './validation.ts';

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
    errorCode: row.error_code || ''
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
    .select('id,storage_path,mime_type,size_bytes,status,attempts,attempt_id,created_at,updated_at,error_code')
    .eq('id', documentId)
    .maybeSingle();

  if (error) throw new HttpError(500, 'internal');
  if (!data) return null;
  return mapCvRow(data as CvRow);
}

export async function insertDocuments(
  env: FunctionEnv,
  rows: CvDocumentInsert[]
): Promise<void> {
  const client = serviceClient(env);
  const { error } = await client.from('cv_documents').insert(rows);
  if (error) throw new HttpError(500, 'internal');
}

export async function deleteDocumentRows(
  env: FunctionEnv,
  ids: string[]
): Promise<{ ok: boolean }> {
  if (!ids.length) return { ok: true };
  const client = serviceClient(env);
  const { error } = await client.from('cv_documents').delete().in('id', ids);
  return { ok: !error };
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
      error_code: null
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

/** Renueva el lease justo antes de la llamada externa. Si la tumba de
 *  eliminación o un intento posterior ganaron, devuelve false y no se llama a IA. */
export async function authorizeAi(
  env: FunctionEnv,
  documentId: string,
  attemptId: string
): Promise<boolean> {
  const client = serviceClient(env);
  const { data, error } = await client
    .from('cv_documents')
    .update({ status: 'processing' })
    .eq('id', documentId)
    .eq('status', 'processing')
    .eq('attempt_id', attemptId)
    .is('error_code', null)
    .select('id');

  if (error) return false;
  return Array.isArray(data) && data.length === 1;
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

export async function saveCompleted(
  env: FunctionEnv,
  documentId: string,
  result: AiResult,
  attemptId: string,
  promptVersion: string = PROMPT_VERSION
): Promise<void> {
  const client = serviceClient(env);
  const version = typeof promptVersion === 'string' &&
    promptVersion.trim().length > 0 &&
    promptVersion.length <= 40
    ? promptVersion.trim()
    : PROMPT_VERSION;
  const { data, error } = await client
    .from('cv_documents')
    .update({
      status: 'completed',
      candidate_name: result.analysis.candidateName,
      summary: result.analysis.summary,
      experience: result.analysis.experience,
      education: result.analysis.education,
      skills: result.analysis.skills,
      additional: result.analysis.additional,
      model: result.model,
      prompt_version: version,
      tokens_in: result.usage.inputTokens,
      tokens_out: result.usage.outputTokens,
      processed_at: new Date().toISOString(),
      error_code: null
    })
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
  attemptId: string
): Promise<void> {
  const client = serviceClient(env);

  await persistMarkError(
    documentId,
    code,
    attemptId,
    async (id, errorCode, token) => {
      const { data, error } = await client
        .from('cv_documents')
        .update({ status: 'error', error_code: errorCode, processed_at: null })
        .eq('id', id)
        .eq('status', 'processing')
        .eq('attempt_id', token)
        .is('error_code', null)
        .select('id');

      return { error, data };
    },
    (event) => logEvent('cv-process', event)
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
  const { error } = await client.from('cv_documents').delete().eq('id', documentId);
  return { ok: !error };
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
