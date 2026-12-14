/* Orquestación pura de cv-process. Las dependencias se inyectan para poder
   probar el flujo completo con Node, sin Deno, sin Supabase y sin red. */

import {
  MAX_ATTEMPTS,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  STALE_PROCESSING_MS,
  isDeletePendingCode
} from './constants.ts';
import { assertKindForMime, normalizeText } from './files.ts';
import { AiError, ExtractError, isAiError, isExtractError } from '../errors.ts';
import type { CvErrorCode } from '../errors.ts';
import type { AiResult } from './ai/types.ts';
import type { ReconstructedDocument } from './document.ts';
import type { CvPipelineResult } from './integration.ts';
import type { CvAnalysisPersistence } from './analysis/persistence.ts';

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
}

export interface ProcessDeps {
  findVisible(id: string): Promise<CvDocumentState | null>;
  claim(id: string, expectedStatus: string, expectedAttempts: number): Promise<string | null>;
  download(path: string): Promise<Uint8Array>;
  extractDocument(
    bytes: Uint8Array,
    mimeType: string,
    storagePath: string
  ): Promise<ReconstructedDocument>;
  authorizeAi(id: string, attemptId: string): Promise<boolean>;
  analyzeDocument(document: ReconstructedDocument): Promise<CvPipelineResult>;
  saveCompleted(
    id: string,
    result: AiResult,
    attemptId: string,
    promptVersion: string,
    analysis: CvAnalysisPersistence
  ): Promise<void>;
  markError(id: string, code: CvErrorCode, attemptId: string): Promise<void>;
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
    }
  | { status: 'error'; code: CvErrorCode; attempts: number }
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

    let document: ReconstructedDocument;
    try {
      document = await deps.extractDocument(bytes, doc.mimeType, doc.storagePath);
    } catch (error) {
      if (isExtractError(error)) throw error;
      throw new ExtractError('extract_failed');
    }

    const text = normalizeText(document.text);
    if (text.length < 40) throw new ExtractError('extract_failed');
    if (text.length > MAX_TEXT_CHARS) throw new ExtractError('text_too_large');

    // Autorización atómica inmediatamente antes de la llamada externa:
    // la tumba de eliminación o un intento posterior invalidan el token y
    // evitan que este worker envíe el CV a la IA.
    let authorized = false;
    try {
      authorized = await deps.authorizeAi(doc.id, attemptId);
    } catch {
      authorized = false;
    }
    if (!authorized) return { status: 'conflict', reason: 'lease_lost' };

    let pipeline: CvPipelineResult;
    try {
      pipeline = await deps.analyzeDocument(document);
    } catch (error) {
      if (isAiError(error)) throw error;
      throw new AiError('ai_request_failed');
    }

    // Un documento sin resumen seguro no se marca como completado: sería un
    // éxito engañoso. Se conserva el código existente de resumen no válido.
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
    if (pipeline.status === 'insufficient' || !pipeline.analysis.analysis.summary) {
      throw new AiError('summary_length');
    }

    try {
      await deps.saveCompleted(
        doc.id,
        pipeline.analysis,
        attemptId,
        pipeline.extraction.promptVersion,
        {
          status: pipeline.status,
          result: pipeline.persistedAnalysis
        }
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
      analysisStatus: pipeline.status,
      warningCount: pipeline.warnings.length,
      warningCodes: Array.from(new Set(pipeline.warnings.map((warning) => warning.code))),
      contradictionCodes: Array.from(new Set(
        pipeline.contradictions.map((contradiction) => contradiction.code)
      )),
      counts: pipeline.counts
    };
  } catch (error) {
    const code: CvErrorCode = isExtractError(error) || isAiError(error)
      ? error.code
      : 'internal';

    try {
      await deps.markError(doc.id, code, attemptId);
    } catch {
      // Si tampoco se puede marcar el error, el documento queda en processing
      // y podrá reclamarse como obsoleto pasados 15 minutos.
    }

    return { status: 'error', code, attempts: nextAttempts };
  }
}
