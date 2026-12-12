/* cv-process: procesa un único documento. Un fallo no afecta al resto del
   lote; la fila guarda un código de error breve y sanitizado. */

import { requireCvHr } from '../_shared/auth.ts';
import type { FunctionEnv } from '../_shared/auth.ts';
import { AiError, HttpError, isAiError } from '../_shared/errors.ts';
import type { CvErrorCode } from '../_shared/errors.ts';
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
import { requireAuthorizedProcessing } from '../_shared/cv/guard.ts';
import { createAiProvider } from '../_shared/cv/ai/registry.ts';
import type { AiProvider } from '../_shared/cv/ai/types.ts';
import { extractCvText } from '../_shared/cv/extract.ts';
import {
  authorizeAi,
  claimDocument,
  downloadDocument,
  findVisibleDocument,
  markError,
  saveCompleted
} from '../_shared/cv/data.ts';
import { processCvDocument } from '../_shared/cv/process.ts';

function statusFor(code: CvErrorCode): number {
  switch (code) {
    case 'ai_disabled':
      return 503;
    case 'file_too_large':
    case 'text_too_large':
      return 413;
    case 'invalid_file':
    case 'extract_failed':
    case 'pdf_too_many_pages':
    case 'ai_refusal':
      return 422;
    case 'download_failed':
    case 'storage_sign_failed':
    case 'storage_delete_failed':
    case 'ai_request_failed':
    case 'ai_incomplete':
    case 'ai_invalid_json':
    case 'schema_invalid':
    case 'summary_length':
      return 502;
    default:
      return 500;
  }
}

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
    // Primero autenticación/autorización; después la pausa. Un usuario sin
    // sesión o sin permiso recibe 401/403 y no puede inferir el estado de la
    // compuerta.
    const auth = await requireAuthorizedProcessing(
      () => requireCvHr(request, env),
      env.CV_PROCESSING_PAUSED
    );
    checkRateLimit(`cv-process:${auth.userId}`, 30, 60_000);

    const body = await readJson(request);
    if (
      typeof body !== 'object' || body === null ||
      typeof (body as { documentId?: unknown }).documentId !== 'string' ||
      !UUID_RE.test((body as { documentId: string }).documentId)
    ) {
      throw new HttpError(400, 'invalid_request');
    }
    documentId = (body as { documentId: string }).documentId;

    let aiProvider: AiProvider | null = null;
    try {
      aiProvider = createAiProvider(env);
    } catch (error) {
      if (isAiError(error) && error.code === 'ai_config') {
        throw new HttpError(500, 'ai_config');
      }
      throw new AiError('ai_config');
    }

    // Sin IA habilitada no se reclama ni se modifica el documento.
    if (!aiProvider) throw new HttpError(503, 'ai_disabled');
    const provider: AiProvider = aiProvider;

    const outcome = await processCvDocument(documentId, {
      findVisible: (id) => findVisibleDocument(env, auth.token, id),
      claim: (id, status, attempts) => claimDocument(env, id, status, attempts),
      download: (path) => downloadDocument(env, path),
      extract: (bytes, mime) => extractCvText(bytes, mime),
      authorizeAi: (id, attemptId) => authorizeAi(env, id, attemptId),
      analyze: (text) => provider.analyze(text),
      saveCompleted: (id, result, attemptId) => saveCompleted(env, id, result, attemptId),
      markError: (id, code, attemptId) => markError(env, id, code, attemptId),
      now: () => Date.now()
    });

    if (outcome.status === 'completed') {
      logEvent('cv-process', {
        outcome: 'completed',
        documentId,
        attempts: outcome.attempts,
        ms: Date.now() - started
      });
      return jsonResponse({
        ok: true,
        document: {
          id: documentId,
          status: 'completed',
          candidateName: outcome.candidateName
        }
      }, 200, cors);
    }

    if (outcome.status === 'not_found') {
      return errorResponse(new HttpError(404, 'not_found'), cors);
    }

    if (outcome.status === 'conflict') {
      logEvent('cv-process', {
        outcome: 'conflict',
        documentId,
        reason: outcome.reason,
        ms: Date.now() - started
      });
      return errorResponse(new HttpError(409, 'conflict'), cors);
    }

    logEvent('cv-process', {
      outcome: 'error',
      documentId,
      code: outcome.code,
      attempts: outcome.attempts,
      ms: Date.now() - started
    });
    return errorResponse(new HttpError(statusFor(outcome.code), outcome.code), cors);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'internal';
    logEvent('cv-process', {
      outcome: 'error',
      documentId: documentId || undefined,
      code,
      ms: Date.now() - started
    });
    return errorResponse(error, cors);
  }
});
