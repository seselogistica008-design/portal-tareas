/* Orquestación pura de cv-process. Las dependencias se inyectan para poder
   probar el flujo completo con Node, sin Deno, sin Supabase y sin red. */

import {
  MAX_ATTEMPTS,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  STALE_PROCESSING_MS,
  MIME_PDF,
  MIME_DOCX,
  isDeletePendingCode
} from './constants.ts';
import { assertKindForMime, normalizeText } from './files.ts';
import { AiError, ExtractError, isAiError, isExtractError } from '../errors.ts';
import type { CvErrorCode } from '../errors.ts';
import type { AiResult } from './ai/types.ts';
import { buildDocument } from './document.ts';
import type { ReconstructedDocument } from './document.ts';
import type { FastPdfPreparation, FastPdfReason } from './fast-pdf.ts';
import type { CvPipelineResult } from './integration.ts';
import type { InitialChatDraft, UnifiedCvPipelineResult, ChatFallbackReason, ChatValidationDetail } from './unified-analysis.ts';
import type { CvAnalysisPersistence } from './analysis/persistence.ts';
import { buildCvProfile } from './analysis/profile.ts';
import type { CvProfileV2 } from './analysis/profile.ts';
import { sha256Hex } from './hash.ts';
import type { NarrativeResult, PreparedInput } from './narrative-analysis.ts';

export interface CvDocumentState {
  id: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  attempts: number;
  attemptId: string;
  createdAt: string;
  updatedAt: string;
  errorCode: string;
  candidateId?: string | null;
  replacesDocumentId?: string | null;
}

export interface ReplacementOutcome {
  replacedDocumentId: string | null;
  cleanup: 'deleted' | 'pending';
}

export type ActivateReplacementResult =
  | { status: 'ok'; replacedDocumentId: string | null; cleanup: 'deleted' | 'pending' }
  | { status: 'conflict' }
  | { status: 'unavailable' }
  | { status: 'error' };

export type AcquireHashReservationResult =
  | { status: 'acquired' }
  | { status: 'duplicate' }
  | { status: 'lease_lost' }
  | { status: 'error' };

export interface ProcessDeps {
  findVisible(id: string): Promise<CvDocumentState | null>;
  claim(id: string, expectedStatus: string, expectedAttempts: number): Promise<string | null>;
  download(path: string): Promise<Uint8Array>;
  extractDocument(
    bytes: Uint8Array,
    mimeType: string,
    storagePath: string
  ): Promise<ReconstructedDocument>;
  authorizeAi(id: string, attemptId: string, sha256: string): Promise<boolean>;
  activateReplacement?(id: string): Promise<ActivateReplacementResult>;
  analyzeDocument(
    document: ReconstructedDocument,
    pdfBytes?: Uint8Array
  ): Promise<CvPipelineResult>;
  /** Optional experimental route: receives the original bytes after the existing authorization. */
  analyzeUnifiedDocument?(
    document: ReconstructedDocument, bytes: Uint8Array, mimeType: string
  ): Promise<UnifiedCvPipelineResult>;
  /** Optional, opt-in local PDF pilot. Inspection does not send data to AI. */
  prepareFastPdf?(bytes: Uint8Array): Promise<FastPdfPreparation>;
  analyzeFastPdf?(document: ReconstructedDocument, bytes: Uint8Array): Promise<UnifiedCvPipelineResult>;
  inspectCompactVisualPdf?(bytes: Uint8Array): Promise<number | null>;
  analyzeCompactVisualPdf?(document: ReconstructedDocument, bytes: Uint8Array, pageCount: number): Promise<UnifiedCvPipelineResult>;
  /** El proveedor lee el PDF original (incluidas imágenes) en la misma
   *  solicitud estructurada que extrae los hechos y redacta el resumen. */
  supportsVisualPdf?: boolean;
  prepareNarrative?(bytes: Uint8Array, mime: string): Promise<PreparedInput>;
  analyzeNarrative?(input: PreparedInput): Promise<NarrativeResult>;
  saveNarrative?(id: string, attemptId: string, hash: string, result: NarrativeResult): Promise<void>;
  sha256?(bytes: Uint8Array): Promise<string>;
  acquireHashReservation(
    documentId: string,
    attemptId: string,
    sha256: string
  ): Promise<AcquireHashReservationResult>;
  saveCompleted(
    id: string,
    result: AiResult,
    attemptId: string,
    promptVersion: string,
    analysis: CvAnalysisPersistence,
    profile: CvProfileV2,
    sha256: string
  ): Promise<void>;
  saveUnifiedCompleted?(
    id: string, result: AiResult, attemptId: string, promptVersion: string,
    analysis: CvAnalysisPersistence, profile: CvProfileV2, sha256: string,
    chatInitial: InitialChatDraft
  ): Promise<void>;
  markError(id: string, code: CvErrorCode, attemptId: string, sha256?: string): Promise<void>;
  now(): number;
}

export type ProcessConflictReason =
  | 'completed'
  | 'processing'
  | 'attempts'
  | 'claimed'
  | 'deleted'
  | 'lease_lost';

export type ProcessOutcome =
  | {
      status: 'completed';
      candidateName: string | null;
      attempts: number;
      model: string;
      /** `partial` indica que el resumen seguro excluyó hechos; el
       *  procesamiento terminó, pero no todos los hechos eran utilizables. */
      analysisStatus: 'ok' | 'partial';
      warningCount: number;
      warningCodes: string[];
      contradictionCodes: string[];
      counts: CvPipelineResult['counts'];
      chatMode?: 'unified' | 'legacy_fallback' | 'narrative';
      narrativeMode?: 'text' | 'visual';
      chatFallbackReason?: ChatFallbackReason;
      chatFallbackDetail?: ChatValidationDetail;
      fastPdfReason?: FastPdfReason;
      fastPdfMode?: 'local_compact' | 'visual_compact' | 'visual_fallback';
      visualCompactFallbackDetail?: ChatValidationDetail | 'insufficient_facts' | 'compact_response_invalid' | 'inspection_failed';
      visualUnitReferencesRecovered?: number;
      fastPdfFallbackDetail?: ChatValidationDetail | 'insufficient_facts' | 'compact_response_invalid';
      replacement?: ReplacementOutcome;
    }
  | { status: 'error'; code: CvErrorCode; attempts: number; replacement?: ReplacementOutcome }
  | { status: 'conflict'; reason: ProcessConflictReason }
  | { status: 'not_found' };

function isStale(doc: CvDocumentState, now: number): boolean {
  const updated = Date.parse(doc.updatedAt);
  if (!Number.isFinite(updated)) return false;
  return now - updated > STALE_PROCESSING_MS;
}

export async function processCvDocument(
  documentId: string,
  deps: ProcessDeps
): Promise<ProcessOutcome> {
  const doc = await deps.findVisible(documentId);
  if (!doc) return { status: 'not_found' };

  if (isDeletePendingCode(String(doc.errorCode || ''))) {
    return { status: 'conflict', reason: 'deleted' };
  }

  const attempts = Number.isFinite(doc.attempts) ? doc.attempts : 0;

  // Error determinista de tamaño: no volver a reclamar ni llamar al
  // proveedor. El documento queda visible como error terminal.
  if (doc.status === 'error' && doc.errorCode === 'analysis_too_large') {
    return { status: 'error', code: 'analysis_too_large', attempts };
  }

  if (doc.status === 'completed') {
    return { status: 'conflict', reason: 'completed' };
  }
  if (attempts >= MAX_ATTEMPTS) {
    return { status: 'conflict', reason: 'attempts' };
  }
  if (doc.status === 'processing' && !isStale(doc, deps.now())) {
    return { status: 'conflict', reason: 'processing' };
  }
  if (doc.status !== 'pending' && doc.status !== 'error' && doc.status !== 'processing') {
    return { status: 'conflict', reason: 'processing' };
  }

  const attemptId = await deps.claim(doc.id, doc.status, attempts);
  if (!attemptId) return { status: 'conflict', reason: 'claimed' };

  const nextAttempts = attempts + 1;
  let sha256 = '';
  let replacement: ReplacementOutcome | undefined;

  try {
    let bytes: Uint8Array;
    try {
      bytes = await deps.download(doc.storagePath);
    } catch {
      throw new ExtractError('download_failed');
    }

    if (!bytes || bytes.length < 1) {
      throw new ExtractError('invalid_file');
    }
    if (bytes.length > MAX_FILE_BYTES) {
      throw new ExtractError('file_too_large');
    }

    assertKindForMime(bytes, doc.mimeType);

    // SHA-256 sobre los bytes reales, calculado en el servidor. No se acepta
    // ningún hash enviado por el cliente. El hash se persiste incluso si el
    // documento termina en error.
    try {
      sha256 = await (deps.sha256 || sha256Hex)(bytes);
    } catch {
      throw new AiError('internal');
    }
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new AiError('internal');
    }

    // La reserva de hash se adquiere en PostgreSQL de forma atómica antes de
    // extraer o llamar a la IA. Un archivo completado o en procesamiento activo
    // con el mismo SHA-256 se rechaza sin llamar al proveedor. La reserva queda
    // ligada a este documento y attempt_id; el trigger de cv_documents la
    // finaliza al completar o la libera al pasar a error.
    let reservation: AcquireHashReservationResult;
    try {
      reservation = await deps.acquireHashReservation(doc.id, attemptId, sha256);
    } catch {
      reservation = { status: 'error' };
    }
    if (reservation.status === 'duplicate') throw new AiError('duplicate_file');
    if (reservation.status === 'lease_lost') {
      return { status: 'conflict', reason: 'lease_lost' };
    }
    if (reservation.status !== 'acquired') throw new AiError('internal');

    // Con OpenAI visión no extraemos localmente el texto del PDF: enviamos
    // el archivo original directamente a la IA. La lectura visual, los hechos
    // y el resumen regresan juntos en una sola respuesta.
    const usePdfVision = doc.mimeType === MIME_PDF && deps.supportsVisualPdf === true;
    const narrativeEligible = (usePdfVision || doc.mimeType === MIME_DOCX) && attempts === 0 && Boolean(doc.candidateId) &&
      !doc.replacesDocumentId && Boolean(deps.prepareNarrative && deps.analyzeNarrative && deps.saveNarrative);
    const narrativeInput = narrativeEligible && deps.prepareNarrative ? await deps.prepareNarrative(bytes, doc.mimeType) : null;
    const fastEligible = !narrativeEligible && usePdfVision && attempts === 0 && Boolean(doc.candidateId) &&
      !doc.replacesDocumentId && Boolean(deps.prepareFastPdf && deps.analyzeFastPdf && deps.saveUnifiedCompleted && deps.analyzeUnifiedDocument);
    let fastPreparation: FastPdfPreparation | undefined;
    if (fastEligible && deps.prepareFastPdf) {
      try { fastPreparation = await deps.prepareFastPdf(bytes); }
      catch { fastPreparation = { reason: 'inspection_failed' }; }
    }
    // Inspect before the existing atomic authorization, not between that
    // authorization and the external request. A failed inspection stays on baseline.
    const visualCompactEligible = !narrativeEligible && usePdfVision && attempts === 0 && Boolean(doc.candidateId) &&
      !doc.replacesDocumentId && fastPreparation?.reason !== 'eligible' &&
      Boolean(deps.inspectCompactVisualPdf && deps.analyzeCompactVisualPdf && deps.saveUnifiedCompleted && deps.analyzeUnifiedDocument);
    let compactVisualPageCount: number | null = null;
    if (visualCompactEligible && deps.inspectCompactVisualPdf) {
      try { compactVisualPageCount = await deps.inspectCompactVisualPdf(bytes); } catch { /* baseline */ }
    }
    let document: ReconstructedDocument;
    if (usePdfVision || narrativeInput) {
      document = buildDocument([]);
    } else {
      try {
        document = await deps.extractDocument(bytes, doc.mimeType, doc.storagePath);
      } catch (error) {
        if (isExtractError(error)) throw error;
        throw new ExtractError('extract_failed');
      }
      const text = normalizeText(document.text);
      if (text.length < 40) throw new ExtractError('extract_failed');
      if (text.length > MAX_TEXT_CHARS) throw new ExtractError('text_too_large');
    }

    // Autorización atómica inmediatamente antes de la llamada externa:
    // PostgreSQL valida en una sola transacción que el documento sigue en
    // processing, sin error y con el mismo attempt_id, y que la reserva del
    // SHA-256 sigue en processing y pertenece a este documento e intento. La
    // tumba de eliminación, un intento posterior o la recuperación de la
    // reserva por un propietario realmente obsoleto rechazan la autorización y
    // evitan que este worker envíe el CV a la IA.
    let authorized = false;
    try {
      authorized = await deps.authorizeAi(doc.id, attemptId, sha256);
    } catch {
      authorized = false;
    }
    if (!authorized) return { status: 'conflict', reason: 'lease_lost' };

    // El reemplazo se activa después de validar el documento y autorizar la
    // única solicitud externa. El PDF original se procesa junto con el prompt
    // de análisis; no existe una llamada OCR separada.
    if (doc.replacesDocumentId) {
      let activation: ActivateReplacementResult;
      try {
        activation = deps.activateReplacement
          ? await deps.activateReplacement(doc.id)
          : { status: 'error' };
      } catch {
        activation = { status: 'error' };
      }
      if (activation.status === 'conflict') throw new AiError('replacement_conflict');
      if (activation.status === 'unavailable') throw new AiError('replacement_unavailable');
      if (activation.status === 'error') throw new AiError('replacement_failed');
      replacement = {
        replacedDocumentId: activation.replacedDocumentId,
        cleanup: activation.cleanup
      };
    }

    // This route replaces, rather than precedes, the structured inference.
    // A malformed result fails visibly; it never triggers another AI request.
    if (narrativeInput && deps.analyzeNarrative && deps.saveNarrative) {
      const result = await deps.analyzeNarrative(narrativeInput);
      await deps.saveNarrative(doc.id, attemptId, sha256, result);
      return { status: 'completed', candidateName: result.analysis.analysis.candidateName,
        attempts: nextAttempts, model: result.analysis.model, analysisStatus: 'partial',
        warningCount: 1, warningCodes: ['narrative_review_required'], contradictionCodes: [],
        counts: { valid: 0, ambiguous: 0, rejected: 0, notSummarizable: 0 },
        chatMode: 'narrative', narrativeMode: result.mode, replacement };
    }
    let pipeline: CvPipelineResult;
    let chatInitial: InitialChatDraft | null = null;
    let chatFallbackReason: ChatFallbackReason | undefined;
    let chatFallbackDetail: ChatValidationDetail | undefined;
    let usedUnified = false;
    let fastPdfMode: 'local_compact' | 'visual_compact' | 'visual_fallback' | undefined;
    let visualCompactFallbackDetail: ChatValidationDetail | 'insufficient_facts' | 'compact_response_invalid' | 'inspection_failed' | undefined =
      visualCompactEligible && compactVisualPageCount === null ? 'inspection_failed' : undefined;
    let visualUnitReferencesRecovered: number | undefined;
    let attemptedLocalCompact = false;
    let fastPdfFallbackDetail: ChatValidationDetail | 'insufficient_facts' | 'compact_response_invalid' | undefined;
    try {
      // Only new, ordinary uploads qualify. Retries, replacement documents,
      // historical rows and unsupported providers keep the original route.
      if (deps.analyzeUnifiedDocument && deps.saveUnifiedCompleted && attempts === 0 &&
          doc.candidateId && !doc.replacesDocumentId && (usePdfVision || doc.mimeType === MIME_DOCX)) {
        let unified: UnifiedCvPipelineResult | undefined;
        if (fastPreparation?.reason === 'eligible' && deps.analyzeFastPdf) {
          attemptedLocalCompact = true;
          let compact: UnifiedCvPipelineResult | undefined;
          try {
            compact = await deps.analyzeFastPdf(fastPreparation.document, bytes);
          } catch (error) {
            // A malformed or incomplete compact response may use the original
            // route. Provider refusal, quota, transport and authorization
            // errors are not retried automatically.
            if (!isAiError(error) || !['schema_invalid', 'analysis_invalid', 'ai_invalid_json', 'ai_incomplete', 'summary_length'].includes(error.code)) throw error;
            fastPdfFallbackDetail = 'compact_response_invalid';
          }
          if (compact?.chatInitial) {
            unified = compact;
            fastPdfMode = 'local_compact';
          } else {
            // Never persist the reduced route when its chat/coverage checks
            // fail. Before another inference, re-check the same attempt/hash
            // lease so a deleted or replaced CV cannot be sent again.
            fastPdfMode = 'visual_fallback';
            fastPdfFallbackDetail = fastPdfFallbackDetail || compact?.chatFallbackDetail || 'insufficient_facts';
            let stillAuthorized = false;
            try { stillAuthorized = await deps.authorizeAi(doc.id, attemptId, sha256); } catch { /* fail closed */ }
            if (!stillAuthorized) return { status: 'conflict', reason: 'lease_lost' };
          }
        }
        // Never chain local compact -> visual compact -> original analysis.
        // Only one experimental route per attempt; the baseline is the fallback.
        if (!unified && !attemptedLocalCompact && usePdfVision && compactVisualPageCount !== null && deps.analyzeCompactVisualPdf) {
          let visualCompact: UnifiedCvPipelineResult | undefined;
          try {
            visualCompact = await deps.analyzeCompactVisualPdf(document, bytes, compactVisualPageCount);
          } catch (error) {
            if (!isAiError(error) || !['schema_invalid', 'analysis_invalid', 'ai_invalid_json', 'ai_incomplete', 'summary_length', 'extract_failed'].includes(error.code)) throw error;
            visualCompactFallbackDetail = 'compact_response_invalid';
          }
          visualUnitReferencesRecovered = visualCompact?.visualUnitReferencesRecovered;
          if (visualCompact?.chatInitial) {
            unified = visualCompact;
            fastPdfMode = 'visual_compact';
          } else {
            fastPdfMode = 'visual_fallback';
            visualCompactFallbackDetail = visualCompactFallbackDetail || visualCompact?.chatFallbackDetail || 'insufficient_facts';
            // Recheck ownership and attempt before sending the CV a second time.
            let stillAuthorized = false;
            try { stillAuthorized = await deps.authorizeAi(doc.id, attemptId, sha256); } catch { /* fail closed */ }
            if (!stillAuthorized) return { status: 'conflict', reason: 'lease_lost' };
          }
        }
        if (!unified) {
          unified = await deps.analyzeUnifiedDocument(document, bytes, doc.mimeType);
          if (fastPreparation || visualCompactEligible) fastPdfMode = 'visual_fallback';
        }
        pipeline = unified.pipeline;
        chatInitial = unified.chatInitial;
        chatFallbackReason = unified.chatFallbackReason;
        chatFallbackDetail = unified.chatFallbackDetail;
        usedUnified = true;
      } else {
        pipeline = await deps.analyzeDocument(document, usePdfVision ? bytes : undefined);
      }
    } catch (error) {
      if (isAiError(error)) throw error;
      throw new AiError('ai_request_failed');
    }

    // Un documento sin resumen seguro no se marca como completado. Si la
    // información es insuficiente, se conserva el estado operativo completed
    // con analysis_status=partial y un resumen determinista que declara los
    // datos faltantes, sin inventar experiencia ni formación.
    if (
      !pipeline ||
      !pipeline.analysis ||
      !pipeline.analysis.analysis ||
      !pipeline.result ||
      !pipeline.extraction ||
      !pipeline.persistedAnalysis
    ) {
      throw new AiError('analysis_invalid');
    }
    const insufficientProfessionalSummary = pipeline.status === 'insufficient' &&
      pipeline.professionalSummary?.status === 'insufficient' &&
      pipeline.persistedAnalysis.professionalSummary?.status === 'insufficient' &&
      pipeline.persistedAnalysis.summary.status === 'insufficient';
    if (
      !insufficientProfessionalSummary &&
      (pipeline.status === 'insufficient' || !pipeline.analysis.analysis.summary)
    ) {
      throw new AiError('summary_length');
    }

    const profile = pipeline.profile || buildCvProfile(pipeline.result);
    const persistenceStatus = pipeline.status === 'ok' ? 'ok' : 'partial';

    try {
      if (chatInitial && deps.saveUnifiedCompleted) {
        await deps.saveUnifiedCompleted(
          doc.id, pipeline.analysis, attemptId, pipeline.extraction.promptVersion,
          { status: persistenceStatus, result: pipeline.persistedAnalysis }, profile, sha256, chatInitial
        );
      } else {
        // A rejected/insufficient chat draft never overwrites the original
        // validated result. The browser's existing initialize call may recover
        // the chat via the legacy provider route.
        await deps.saveCompleted(
          doc.id, pipeline.analysis, attemptId, pipeline.extraction.promptVersion,
          { status: persistenceStatus, result: pipeline.persistedAnalysis }, profile, sha256
        );
      }
    } catch (error) {
      if (isAiError(error)) throw error;
      throw new AiError('save_failed');
    }

    return {
      status: 'completed',
      candidateName: pipeline.analysis.analysis.candidateName,
      attempts: nextAttempts,
      model: pipeline.analysis.model,
      analysisStatus: persistenceStatus,
      warningCount: pipeline.warnings.length,
      warningCodes: Array.from(new Set(pipeline.warnings.map((warning) => warning.code))),
      contradictionCodes: Array.from(new Set(
        pipeline.contradictions.map((contradiction) => contradiction.code)
      )),
      counts: pipeline.counts,
      ...(usedUnified ? {
        chatMode: chatInitial ? 'unified' as const : 'legacy_fallback' as const,
        ...(chatFallbackReason ? { chatFallbackReason } : {}),
        ...(chatFallbackDetail ? { chatFallbackDetail } : {})
      } : {}),
      ...(fastPreparation ? { fastPdfReason: fastPreparation.reason } : {}),
      ...(fastPdfMode ? { fastPdfMode } : {}),
      ...(fastPdfFallbackDetail ? { fastPdfFallbackDetail } : {}),
      ...(visualCompactFallbackDetail ? { visualCompactFallbackDetail } : {}),
      ...(visualUnitReferencesRecovered !== undefined ? { visualUnitReferencesRecovered } : {}),
      replacement
    };
  } catch (error) {
    const code: CvErrorCode = isExtractError(error) || isAiError(error)
      ? error.code
      : 'internal';

    try {
      await deps.markError(doc.id, code, attemptId, sha256 || undefined);
    } catch {
      // Si tampoco se puede marcar el error, el documento queda en processing
      // y podrá reclamarse como obsoleto pasados 15 minutos.
    }

    return { status: 'error', code, attempts: nextAttempts, replacement };
  }
}
