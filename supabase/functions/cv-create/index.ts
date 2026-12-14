/* cv-create: valida el lote y crea las filas pending + URLs de subida.
   La ruta de Storage la genera el servidor; el navegador solo recibe el token
   y la ruta ya generada, nunca una ruta propia.

   Con `replaceDocumentId` registra un único reemplazo pending en el mismo
   candidato sin crear otra ficha ni mover el documento vigente. El documento
   anterior solo se reemplaza cuando el nuevo archivo se valida en cv-process. */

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
import { SIGNED_UPLOAD_SECONDS } from '../_shared/cv/constants.ts';
import {
  buildReplacementDraft,
  buildRows,
  validateCreateBatch,
  validateReplacementRequest
} from '../_shared/cv/validation.ts';
import {
  createUploadUrl,
  deleteDocumentRows,
  insertDocuments,
  insertReplacementDocument
} from '../_shared/cv/data.ts';

function isReplacementRequest(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.prototype.hasOwnProperty.call(value, 'replaceDocumentId');
}

Deno.serve(async (request) => {
  const env = Deno.env.toObject() as FunctionEnv;
  const cors = corsHeaders(env.PORTAL_URL);
  const started = Date.now();

  if (request.method === 'OPTIONS') return optionsResponse(cors);
  if (request.method !== 'POST') {
    return errorResponse(new HttpError(405, 'invalid_request'), cors);
  }

  try {
    const auth = await requireCvHrAdmin(request, env);
    checkRateLimit(`cv-create:${auth.userId}`, 5, 60_000);

    const body = await readJson(request);

    if (isReplacementRequest(body)) {
      const replacement = validateReplacementRequest(body);
      const draft = buildReplacementDraft(replacement.file, auth.userId);

      // La URL se firma antes de crear la fila: si falla la firma no queda
      // ninguna fila de reemplazo ni se toca el documento vigente.
      const upload = await createUploadUrl(env, draft.storage_path);
      await insertReplacementDocument(env, replacement.oldDocumentId, draft);

      const documents = [{
        id: draft.id,
        path: draft.storage_path,
        token: upload.token,
        expiresIn: SIGNED_UPLOAD_SECONDS
      }];

      logEvent('cv-create', {
        outcome: 'ok',
        replacement: true,
        count: documents.length,
        ms: Date.now() - started
      });

      return jsonResponse({ ok: true, replacement: true, documents }, 200, cors);
    }

    const files = validateCreateBatch(body);
    const rows = buildRows(files, auth.userId);

    await insertDocuments(env, rows);

    const documents: Array<{
      id: string;
      path: string;
      token: string;
      expiresIn: number;
    }> = [];

    try {
      for (const row of rows) {
        const { token } = await createUploadUrl(env, row.storage_path);
        documents.push({
          id: row.id,
          path: row.storage_path,
          token,
          expiresIn: SIGNED_UPLOAD_SECONDS
        });
      }
    } catch (error) {
      // Ningún cliente ha podido subir todavía: se limpian las filas creadas.
      try {
        const cleanup = await deleteDocumentRows(env, rows.map((row) => row.id));
        if (!cleanup.ok) {
          logEvent('cv-create', { outcome: 'rollback_failed', count: rows.length });
        }
      } catch {
        logEvent('cv-create', { outcome: 'rollback_failed', count: rows.length });
      }
      throw error;
    }

    logEvent('cv-create', {
      outcome: 'ok',
      count: documents.length,
      ms: Date.now() - started
    });

    return jsonResponse({ ok: true, documents }, 200, cors);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'internal';
    logEvent('cv-create', { outcome: 'error', code, ms: Date.now() - started });
    return errorResponse(error, cors);
  }
});
