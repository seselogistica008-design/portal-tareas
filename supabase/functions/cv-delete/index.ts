/* cv-delete: solicita la eliminación. Si el documento pudo tener un worker,
   primero deja una tumba y devuelve 202; la purga física se completa tras el
   plazo de seguridad con otra llamada. La ruta se lee de PostgreSQL. */

import { requireCvHrAdmin } from '../_shared/auth.ts';
import type { FunctionEnv } from '../_shared/auth.ts';
import { HttpError } from '../_shared/errors.ts';
import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  optionsResponse,
  readJson
} from '../_shared/http.ts';
import { checkRateLimit } from '../_shared/limits.ts';
import { logEvent } from '../_shared/log.ts';
import { UUID_RE } from '../_shared/cv/constants.ts';
import {
  deleteDocumentRow,
  deleteCvConversation,
  findVisibleDocument,
  markDeleting,
  removeObject
} from '../_shared/cv/data.ts';
import { deleteCvDocument } from '../_shared/cv/delete.ts';

Deno.serve(async (request) => {
  const env = Deno.env.toObject() as FunctionEnv;
  const cors = corsHeaders(env.PORTAL_URL);
  const started = Date.now();

  if (request.method === 'OPTIONS') return optionsResponse(cors);
  if (request.method !== 'POST') {
    return errorResponse(new HttpError(405, 'invalid_request'), cors);
  }

  let documentId = '';

  try {
    const auth = await requireCvHrAdmin(request, env);
    checkRateLimit(`cv-delete:${auth.userId}`, 30, 60_000);

    const body = await readJson(request);
    if (
      typeof body !== 'object' || body === null ||
      typeof (body as { documentId?: unknown }).documentId !== 'string' ||
      !UUID_RE.test((body as { documentId: string }).documentId)
    ) {
      throw new HttpError(400, 'invalid_request');
    }
    documentId = (body as { documentId: string }).documentId;

    const outcome = await deleteCvDocument(documentId, {
      findVisible: (id) => findVisibleDocument(env, auth.token, id),
      markDeleting: (id, status, attempts, attemptId, code) =>
        markDeleting(env, id, status, attempts, attemptId, code),
      removeObject: (path) => removeObject(env, path),
      deleteRow: (id) => deleteDocumentRow(env, id),
      purgeConversation: (id) => deleteCvConversation(env, id),
      now: () => Date.now()
    });

    if (outcome.status === 'conflict') {
      logEvent('cv-delete', { outcome: 'conflict', documentId, ms: Date.now() - started });
      return errorResponse(new HttpError(409, 'conflict'), cors);
    }

    if (outcome.status === 'pending') {
      logEvent('cv-delete', {
        outcome: 'pending',
        documentId,
        retryAfter: outcome.retryAfter,
        ms: Date.now() - started
      });
      return jsonResponse({
        ok: true,
        pending: true,
        retryAfter: outcome.retryAfter
      }, 202, cors);
    }

    if (outcome.status === 'storage_error') {
      logEvent('cv-delete', { outcome: 'storage_error', documentId, ms: Date.now() - started });
      return errorResponse(new HttpError(502, 'storage_delete_failed'), cors);
    }

    if (outcome.status === 'db_error') {
      logEvent('cv-delete', { outcome: 'db_error', documentId, ms: Date.now() - started });
      return errorResponse(new HttpError(500, 'internal'), cors);
    }

    logEvent('cv-delete', {
      outcome: outcome.status,
      documentId,
      ms: Date.now() - started
    });

    return new Response(null, { status: 204, headers: cors });
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'internal';
    logEvent('cv-delete', {
      outcome: 'error',
      documentId: documentId || undefined,
      code,
      ms: Date.now() - started
    });
    return errorResponse(error, cors);
  }
});
