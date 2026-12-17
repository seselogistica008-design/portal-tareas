/* cv-process: procesa un único documento. Un fallo no afecta al resto del
   lote; la fila guarda un código de error breve y sanitizado. */

import { requireCvHrAdmin } from '../_shared/auth.ts';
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
import { MIME_DOCX, MIME_PDF, UUID_RE } from '../_shared/cv/constants.ts';
import { requireAuthorizedProcessing } from '../_shared/cv/guard.ts';
import { createStructuredProvider } from '../_shared/cv/ai/registry.ts';
import type { StructuredProvider } from '../_shared/cv/ai/types.ts';
import { extractCvDocument, inspectPdfPageCount } from '../_shared/cv/extract.ts';
import { prepareFastPdf } from '../_shared/cv/fast-pdf.ts';
import { runCvPipeline } from '../_shared/cv/integration.ts';
import { runUnifiedCvPipeline } from '../_shared/cv/unified-analysis.ts';
import { prepareNarrativeInput, runNarrativeCv, CV_NARRATIVE_PROMPT_VERSION } from '../_shared/cv/narrative-analysis.ts';
import {
  acquireCvHashReservation,
  activateCvReplacement,
  authorizeAi,
  claimDocument,
  downloadDocument,
  findVisibleDocument,
  markError,
  saveCompleted,
  saveUnifiedCompleted
} from '../_shared/cv/data.ts';
import { processCvDocument } from '../_shared/cv/process.ts';
import { sha256Hex } from '../_shared/cv/hash.ts';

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
    case 'duplicate_file':
    case 'replacement_conflict':
      return 409;
    case 'replacement_unavailable':
      return 503;
    default:
      return 500;
  }
}

Deno.serve(async (request) => {
  const env = Deno.env.toObject() as FunctionEnv;
  const cors = corsHeaders(env.PORTAL_URL);
  const started = Date.now();
  const timing = { downloadMs: 0, extractionMs: 0, pipelineMs: 0, providerMs: 0, persistenceMs: 0, providerCalls: 0, inputTokens: 0, outputTokens: 0 };
  async function measure<T>(key: 'downloadMs' | 'extractionMs' | 'pipelineMs' | 'providerMs' | 'persistenceMs', work: () => Promise<T>): Promise<T> {
    const began = Date.now();
    try { return await work(); } finally { timing[key] += Date.now() - began; }
  }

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
      () => requireCvHrAdmin(request, env),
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

    let aiProvider: StructuredProvider | null = null;
    try {
      aiProvider = createStructuredProvider(env);
    } catch (error) {
      if (isAiError(error) && error.code === 'ai_config') {
        throw new HttpError(500, 'ai_config');
      }
      throw new AiError('ai_config');
    }

    // Sin IA habilitada no se reclama ni se modifica el documento.
    if (!aiProvider) throw new HttpError(503, 'ai_disabled');
    const provider: StructuredProvider = aiProvider;
    // Keep the provider instance as the receiver; this only observes latency and usage.
    const timedProvider: StructuredProvider = {
      id: provider.id,
      model: provider.model,
      supportsPdfVision: provider.supportsPdfVision,
      generate: (request) => measure('providerMs', async () => {
        timing.providerCalls += 1;
        const result = await provider.generate(request);
        timing.inputTokens += result.usage.inputTokens;
        timing.outputTokens += result.usage.outputTokens;
        return result;
      })
    };
    // Disabled unless explicitly configured. Do not enable until the RPC
    // migration and synthetic equivalence checks have been reviewed.
    const unifiedEnabled = String(env.CV_UNIFIED_ANALYSIS_ENABLED || '').trim().toLowerCase() === 'true' &&
      provider.id === 'openai';
    // Independent, explicitly enabled pilot. No default routing change.
    const fastEnabled = unifiedEnabled && provider.supportsPdfVision === true &&
      String(env.CV_FAST_ANALYSIS_ENABLED || '').trim().toLowerCase() === 'true';
    const visualCompactEnabled = unifiedEnabled && provider.supportsPdfVision === true &&
      String(env.CV_VISUAL_COMPACT_ENABLED || '').trim().toLowerCase() === 'true';

    const narrativeEnabled = String(env.CV_NARRATIVE_ENABLED || '').trim().toLowerCase() === 'true';
    // When selected, fail closed instead of silently reverting to another provider.
    if (narrativeEnabled && (provider.id !== 'openai' || !provider.supportsPdfVision)) {
      throw new HttpError(503, 'provider_unsupported');
    }
    const outcome = await processCvDocument(documentId, {
      prepareNarrative: narrativeEnabled ? (bytes, mime) => measure('extractionMs', () => prepareNarrativeInput(bytes, mime)) : undefined,
      analyzeNarrative: narrativeEnabled ? (input) => measure('pipelineMs', () => runNarrativeCv(input, timedProvider)) : undefined,
      saveNarrative: narrativeEnabled ? (id, attemptId, sha256, result) =>
        measure('persistenceMs', () => saveUnifiedCompleted(env, id, result.analysis, attemptId, CV_NARRATIVE_PROMPT_VERSION, 'partial', result.profile, sha256, auth.userId, result.chatInitial)) : undefined,
      findVisible: async (id) => {
        const doc = await findVisibleDocument(env, auth.token, id);
        // Never fall back to the legacy pipeline for an ordinary CV in this release.
        // Pending historical replacements are the only compatibility exception.
        if (doc && doc.status !== 'completed' && !doc.replacesDocumentId) {
          if (!narrativeEnabled) throw new HttpError(503, 'processing_paused');
          if (!doc.candidateId || (doc.mimeType !== MIME_PDF && doc.mimeType !== MIME_DOCX)) {
            throw new HttpError(409, 'conflict');
          }
        }
        return doc;
      },
      claim: (id, status, attempts) => claimDocument(env, id, status, attempts),
      download: (path) => measure('downloadMs', () => downloadDocument(env, path)),
      extractDocument: (bytes, mime) => measure('extractionMs', () => extractCvDocument(bytes, mime)),
      supportsVisualPdf: provider.supportsPdfVision === true,
      authorizeAi: (id, attemptId, hash) => authorizeAi(env, id, attemptId, hash),
      activateReplacement: (id) => activateCvReplacement(env, id),
      analyzeDocument: (document, pdfBytes) => measure('pipelineMs', () => runCvPipeline(document, timedProvider, { pdfBytes })),
      analyzeUnifiedDocument: unifiedEnabled
        ? (document, bytes, mime) => measure('pipelineMs', () => runUnifiedCvPipeline(document, timedProvider, {
            kind: mime === MIME_PDF ? 'pdf' : 'docx', bytes
          }))
        : undefined,
      prepareFastPdf: fastEnabled
        ? (bytes) => measure('extractionMs', () => prepareFastPdf(bytes))
        : undefined,
      analyzeFastPdf: fastEnabled
        ? (document, bytes) => measure('pipelineMs', () => runUnifiedCvPipeline(document, timedProvider, { kind: 'local-pdf', bytes }))
        : undefined,
      inspectCompactVisualPdf: visualCompactEnabled
        ? (bytes) => measure('extractionMs', () => inspectPdfPageCount(bytes))
        : undefined,
      analyzeCompactVisualPdf: visualCompactEnabled
        ? (document, bytes, pageCount) => measure('pipelineMs', () => runUnifiedCvPipeline(document, timedProvider, { kind: 'visual-compact-pdf', bytes, pageCount }))
        : undefined,
      saveUnifiedCompleted: unifiedEnabled
        ? (id, result, attemptId, promptVersion, analysis, profile, sha256, chatInitial) =>
            measure('persistenceMs', () => saveUnifiedCompleted(env, id, result, attemptId, promptVersion, analysis, profile, sha256, auth.userId, chatInitial))
        : undefined,
      sha256: (bytes) => sha256Hex(bytes),
      acquireHashReservation: (id, attemptId, hash) =>
        acquireCvHashReservation(env, id, attemptId, hash),
      saveCompleted: (id, result, attemptId, promptVersion, analysis, profile, sha256) =>
        measure('persistenceMs', () => saveCompleted(env, id, result, attemptId, promptVersion, analysis, profile, sha256)),
      markError: (id, code, attemptId, sha256) =>
        markError(env, id, code, attemptId, sha256),
      now: () => Date.now()
    });

    if (outcome.status === 'completed') {
      logEvent('cv-process', {
        outcome: 'completed',
        documentId,
        attempts: outcome.attempts,
        analysisStatus: outcome.analysisStatus,
        warningCount: outcome.warningCount,
        warningCodes: outcome.warningCodes,
        contradictionCodes: outcome.contradictionCodes,
        chatMode: outcome.chatMode,
        narrativeMode: outcome.narrativeMode,
        chatFallbackReason: outcome.chatFallbackReason,
        chatFallbackDetail: outcome.chatFallbackDetail,
        fastPdfReason: outcome.fastPdfReason,
        fastPdfMode: outcome.fastPdfMode,
        fastPdfFallbackDetail: outcome.fastPdfFallbackDetail,
        visualCompactFallbackDetail: outcome.visualCompactFallbackDetail,
        visualUnitReferencesRecovered: outcome.visualUnitReferencesRecovered,
        timing,
        replacementCleanup: outcome.replacement ? outcome.replacement.cleanup : undefined,
        ms: Date.now() - started
      });
      const response: Record<string, unknown> = {
        ok: true,
        document: {
          id: documentId,
          status: 'completed',
          candidateName: outcome.candidateName,
          analysisStatus: outcome.analysisStatus,
          warningCount: outcome.warningCount
        }
      };
      if (outcome.replacement) response.replacement = outcome.replacement;
      return jsonResponse(response, 200, cors);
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
      timing,
      replacementCleanup: outcome.replacement ? outcome.replacement.cleanup : undefined,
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
