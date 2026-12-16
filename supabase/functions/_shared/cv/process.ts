/* Orquestación pura de cv-process. Las dependencias se inyectan para poder
   probar el flujo completo con Node, sin Deno, sin Supabase y sin red. */

import {
  MAX_ATTEMPTS,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  STALE_PROCESSING_MS,
  MIME_PDF,
  isDeletePendingCode
} from './constants.ts';
import { assertKindForMime, normalizeText } from './files.ts';
import { AiError, ExtractError, isAiError, isExtractError } from '../errors.ts';
import type { CvErrorCode } from '../errors.ts';
import type { AiResult } from './ai/types.ts';
import type { ReconstructedDocument } from './document.ts';
import type { CvPipelineResult } from './integration.ts';
import type { CvAnalysisPersistence } from './analysis/persistence.ts';
import { buildCvProfile } from './analysis/profile.ts';
import type { CvProfileV2 } from './analysis/profile.ts';
import { sha256Hex } from './hash.ts';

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
  supportsVisualPdf?: boolean;
  extractVisualPdf?(
    bytes: Uint8Array,
    expectedPageCount: number
  ): Promise<ReconstructedDocument>;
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

    let document: ReconstructedDocument;
    try {
      document = await deps.extractDocument(bytes, doc.mimeType, doc.storagePath);
    } catch (error) {
      if (isExtractError(error)) throw error;
      throw new ExtractError('extract_failed');
    }

    const text = normalizeText(document.text);
    // Si el proveedor admite visión, cada PDF se transcribe visualmente por
    // página. Así no dependemos de que la capa de texto esté completa o bien
    // ordenada. DOCX y proveedores sin visión conservan la extracción textual.
    const useVisualOcr = doc.mimeType === MIME_PDF &&
      Boolean(deps.supportsVisualPdf && deps.extractVisualPdf);
    if (text.length < 40 && !useVisualOcr) {
      throw new ExtractError('extract_failed');
    }
    if (!useVisualOcr && text.length > MAX_TEXT_CHARS) {
      throw new ExtractError('text_too_large');
    }

    // Reemplazo: solo después de validar los bytes reales, el hash y la
    // extracción se activa el nuevo documento como vigente y se deja el
    // anterior en tumba para limpiarlo. Si algo de lo anterior falla, el
    // documento anterior permanece intacto. Después de activarlo, un fallo de
    // análisis conserva el nuevo documento vigente en estado error.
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

    // La transcripción visual de todos los PDFs ocurre solo después de
    // autorizar este intento. Después del OCR se vuelve a comprobar la reserva
    // antes de enviar el contenido reconstruido a la extracción de hechos.
    if (useVisualOcr) {
      try {
        document = await deps.extractVisualPdf!(bytes, document.pageCount);
      } catch (error) {
        if (isAiError(error)) throw error;
        throw new ExtractError('extract_failed');
      }
      const visualText = normalizeText(document.text);
      if (visualText.length < 40) throw new ExtractError('extract_failed');
      if (visualText.length > MAX_TEXT_CHARS) throw new ExtractError('text_too_large');

      let visualAuthorized = false;
      try {
        visualAuthorized = await deps.authorizeAi(doc.id, attemptId, sha256);
      } catch {
        visualAuthorized = false;
      }
      if (!visualAuthorized) return { status: 'conflict', reason: 'lease_lost' };
    }

    let pipeline: CvPipelineResult;
    try {
      pipeline = await deps.analyzeDocument(
        document,
        doc.mimeType === MIME_PDF && deps.supportsVisualPdf ? bytes : undefined
      );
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
      await deps.saveCompleted(
        doc.id,
        pipeline.analysis,
        attemptId,
        pipeline.extraction.promptVersion,
        { status: persistenceStatus, result: pipeline.persistedAnalysis },
        profile,
        sha256
      );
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
