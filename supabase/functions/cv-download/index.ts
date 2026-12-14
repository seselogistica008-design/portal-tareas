/* cv-download: URL firmada de lectura de 60 segundos. No se registra. */

import { requireCvHrViewer } from '../_shared/auth.ts';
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
import { findVisibleDocument, signReadUrl } from '../_shared/cv/data.ts';
import { createCvDownload } from '../_shared/cv/download.ts';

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
    const auth = await requireCvHrViewer(request, env);
    checkRateLimit(`cv-download:${auth.userId}`, 30, 60_000);

    const body = await readJson(request);
    if (
      typeof body !== 'object' || body === null ||
      typeof (body as { documentId?: unknown }).documentId !== 'string' ||
      !UUID_RE.test((body as { documentId: string }).documentId)
    ) {
      throw new HttpError(400, 'invalid_request');
    }
    documentId = (body as { documentId: string }).documentId;

    const outcome = await createCvDownload(documentId, {
      findVisible: (id) => findVisibleDocument(env, auth.token, id),
      sign: (path, expiresIn) => signReadUrl(env, path, expiresIn)
    });

    if (outcome.status === 'not_found') {
      return errorResponse(new HttpError(404, 'not_found'), cors);
    }

    if (outcome.status === 'sign_error') {
      logEvent('cv-download', { outcome: 'sign_error', documentId, ms: Date.now() - started });
      return errorResponse(new HttpError(500, 'internal'), cors);
    }

    logEvent('cv-download', { outcome: 'ok', documentId, ms: Date.now() - started });

    // jsonResponse añade Cache-Control: no-store. La URL no se registra.
    return jsonResponse({
      ok: true,
      url: outcome.url,
      expiresIn: outcome.expiresIn
    }, 200, cors);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'internal';
    logEvent('cv-download', {
      outcome: 'error',
      documentId: documentId || undefined,
      code,
      ms: Date.now() - started
    });
    return errorResponse(error, cors);
  }
});
