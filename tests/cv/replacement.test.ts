import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildReplacementDraft,
  validateReplacementRequest
} from '../../supabase/functions/_shared/cv/validation.ts';
import {
  MAX_FILE_BYTES,
  STALE_PROCESSING_MS,
  STORAGE_PATH_RE
} from '../../supabase/functions/_shared/cv/constants.ts';
import { AiError, ExtractError, HttpError } from '../../supabase/functions/_shared/errors.ts';
import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import type { ActivateReplacementResult, ProcessDeps } from '../../supabase/functions/_shared/cv/process.ts';
import { makeDoc, makePipelineDocument, pdfBytes, pipelineResult } from './helpers.ts';

const OLD_ID = 'a0a0a0a0-0002-4002-8002-000000000002';
const NEW_ID = 'a0a0a0a0-0001-4001-8001-000000000001';

function file(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'cv-nuevo.pdf',
    mimeType: 'application/pdf',
    size: 2048,
    ...overrides
  };
}

function replacementBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    replaceDocumentId: OLD_ID,
    files: [file()],
    ...overrides
  };
}

function isBadRequest(error: unknown): boolean {
  return error instanceof HttpError && error.status === 400 && error.code === 'invalid_request';
}

function makeDeps(overrides: Partial<ProcessDeps> = {}): {
  deps: ProcessDeps;
  calls: { errors: Array<{ code: string; attemptId: string }> };
} {
  const calls = { errors: [] as Array<{ code: string; attemptId: string }> };
  const deps: ProcessDeps = {
    findVisible: async () => makeDoc({ id: NEW_ID, replacesDocumentId: OLD_ID }),
    claim: async () => 'attempt-replacement-1',
    download: async () => pdfBytes(),
    extractDocument: async () => makePipelineDocument(),
    authorizeAi: async () => true,
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: async () => pipelineResult(),
    saveCompleted: async () => {},
    markError: async (_id, code, attemptId) => {
      calls.errors.push({ code, attemptId });
    },
    now: () => Date.now(),
    ...overrides
  };
  return { deps, calls };
}

test('reemplazo: valida un único archivo y un documento vigente UUID', () => {
  const valid = validateReplacementRequest(replacementBody());
  assert.equal(valid.oldDocumentId, OLD_ID);
  assert.equal(valid.file.name, 'cv-nuevo.pdf');
  assert.equal(valid.file.sizeBytes, 2048);

  assert.throws(
    () => validateReplacementRequest(replacementBody({ replaceDocumentId: 'no-es-uuid' })),
    isBadRequest
  );
  assert.throws(
    () => validateReplacementRequest(replacementBody({ files: [file(), file({ name: 'otro.pdf' })] })),
    isBadRequest
  );
  assert.throws(
    () => validateReplacementRequest(replacementBody({ files: [] })),
    isBadRequest
  );
  assert.throws(
    () => validateReplacementRequest(replacementBody({ files: [file({ size: MAX_FILE_BYTES + 1 })] })),
    isBadRequest
  );
  assert.throws(
    () => validateReplacementRequest({ files: [file()] }),
    isBadRequest
  );
});

test('reemplazo: la fila nueva usa id y ruta generados por el servidor', () => {
  let counter = 0;
  const uuid = () => {
    counter += 1;
    return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
  };
  const request = validateReplacementRequest(replacementBody());
  const draft = buildReplacementDraft(request.file, 'user-rh-1', uuid);

  assert.equal(draft.uploaded_by, 'user-rh-1');
  assert.equal(draft.status, 'pending');
  assert.match(draft.id, /^00000000-0000-4000-8000-\d{12}$/);
  assert.match(draft.storage_path, STORAGE_PATH_RE);
  assert.ok(draft.storage_path.startsWith(draft.id + '/'));
  assert.ok(draft.storage_path.endsWith('.pdf'));
});

test('reemplazo: activa después de validar bytes y antes de llamar a la IA', async () => {
  const order: string[] = [];
  const { deps } = makeDeps({
    activateReplacement: async () => {
      order.push('activate');
      return { status: 'ok', replacedDocumentId: OLD_ID, cleanup: 'deleted' };
    },
    authorizeAi: async () => {
      order.push('authorize');
      return true;
    },
    analyzeDocument: async () => {
      order.push('analyze');
      return pipelineResult();
    }
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'completed');
  assert.deepEqual(order, ['activate', 'authorize', 'analyze']);
  assert.deepEqual(outcome.replacement, {
    replacedDocumentId: OLD_ID,
    cleanup: 'deleted'
  });
});

test('reemplazo: si falla la validación no activa ni toca el anterior', async () => {
  let activations = 0;
  const { deps, calls } = makeDeps({
    extractDocument: async () => {
      throw new ExtractError('extract_failed');
    },
    activateReplacement: async () => {
      activations += 1;
      return { status: 'ok', replacedDocumentId: OLD_ID, cleanup: 'deleted' };
    }
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'extract_failed');
  assert.equal(outcome.status === 'error' ? outcome.replacement : undefined, undefined);
  assert.equal(activations, 0);
  assert.equal(calls.errors[0].code, 'extract_failed');
});

test('reemplazo: un conflicto de activación deja error y no llama a la IA', async () => {
  let analyzed = 0;
  const { deps, calls } = makeDeps({
    activateReplacement: async (): Promise<ActivateReplacementResult> => ({ status: 'conflict' }),
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'replacement_conflict');
  assert.equal(analyzed, 0);
  assert.equal(calls.errors[0].code, 'replacement_conflict');
});

test('reemplazo: un fallo de activación se registra como replacement_failed', async () => {
  const { deps, calls } = makeDeps({
    activateReplacement: async (): Promise<ActivateReplacementResult> => ({ status: 'error' })
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'replacement_failed');
  assert.equal(calls.errors[0].code, 'replacement_failed');
});

test('reemplazo: un duplicado por hash no activa ni elimina el CV vigente', async () => {
  let activations = 0;
  let analyzed = 0;
  const { deps } = makeDeps({
    acquireHashReservation: async () => ({ status: 'duplicate' }),
    activateReplacement: async () => {
      activations += 1;
      return { status: 'ok', replacedDocumentId: OLD_ID, cleanup: 'deleted' };
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'duplicate_file');
  assert.equal(activations, 0);
  assert.equal(analyzed, 0);
});

test('reemplazo: si falla el análisis tras activar conserva el nuevo en error y la limpieza pendiente', async () => {
  const { deps, calls } = makeDeps({
    activateReplacement: async () => ({
      status: 'ok',
      replacedDocumentId: OLD_ID,
      cleanup: 'pending'
    }),
    analyzeDocument: async () => {
      throw new AiError('ai_request_failed');
    }
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'ai_request_failed');
  assert.deepEqual(outcome.status === 'error' ? outcome.replacement : undefined, {
    replacedDocumentId: OLD_ID,
    cleanup: 'pending'
  });
  assert.equal(calls.errors[0].code, 'ai_request_failed');
});

test('reemplazo: un processing reciente no se reclama ni se procesa dos veces', async () => {
  const now = Date.parse('2026-01-01T12:00:00.000Z');
  let claims = 0;
  const { deps } = makeDeps({
    findVisible: async () => makeDoc({
      id: NEW_ID,
      status: 'processing',
      attempts: 1,
      updatedAt: new Date(now - 60 * 1000).toISOString(),
      replacesDocumentId: OLD_ID
    }),
    claim: async () => {
      claims += 1;
      return 'attempt-no-debe-usarse';
    },
    now: () => now
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'processing');
  assert.equal(claims, 0);
});

test('reemplazo: un processing justo en el umbral tampoco se reclama', async () => {
  const now = Date.parse('2026-01-01T12:00:00.000Z');
  let claims = 0;
  const { deps } = makeDeps({
    findVisible: async () => makeDoc({
      id: NEW_ID,
      status: 'processing',
      attempts: 1,
      updatedAt: new Date(now - STALE_PROCESSING_MS).toISOString(),
      replacesDocumentId: OLD_ID
    }),
    claim: async () => {
      claims += 1;
      return 'attempt-no-debe-usarse';
    },
    now: () => now
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'processing');
  assert.equal(claims, 0);
});

test('reemplazo: recupera un processing obsoleto tras activación interrumpida', async () => {
  const now = Date.parse('2026-01-01T12:00:00.000Z');
  const claimed: Array<{ status: string; attempts: number }> = [];
  let activations = 0;
  const { deps } = makeDeps({
    findVisible: async () => makeDoc({
      id: NEW_ID,
      status: 'processing',
      attempts: 1,
      updatedAt: new Date(now - STALE_PROCESSING_MS - 1).toISOString(),
      replacesDocumentId: OLD_ID
    }),
    claim: async (_id, status, attempts) => {
      claimed.push({ status, attempts });
      return 'attempt-recovery-1';
    },
    activateReplacement: async () => {
      activations += 1;
      return { status: 'ok', replacedDocumentId: OLD_ID, cleanup: 'deleted' };
    },
    now: () => now
  });

  const outcome = await processCvDocument(NEW_ID, deps);
  assert.equal(outcome.status, 'completed');
  assert.deepEqual(claimed, [{ status: 'processing', attempts: 1 }]);
  assert.equal(activations, 1);
  assert.deepEqual(outcome.replacement, {
    replacedDocumentId: OLD_ID,
    cleanup: 'deleted'
  });
});
