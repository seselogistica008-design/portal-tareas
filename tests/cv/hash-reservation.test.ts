import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AiError } from '../../supabase/functions/_shared/errors.ts';
import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import type {
  AcquireHashReservationResult,
  CvDocumentState,
  ProcessDeps
} from '../../supabase/functions/_shared/cv/process.ts';
import { makeDoc, makePipelineDocument, pdfBytes, pipelineResult } from './helpers.ts';

const HASH = 'f'.repeat(64);

interface Reservation {
  documentId: string;
  attemptId: string;
  status: 'processing' | 'completed';
}

/** Simulación en memoria de la semántica atómica de la RPC/trigger SQL. */
class FakeHashReservations {
  reservations = new Map<string, Reservation>();

  acquire = async (
    documentId: string,
    attemptId: string,
    hex: string
  ): Promise<AcquireHashReservationResult> => {
    const current = this.reservations.get(hex);
    if (current) {
      if (current.status === 'completed') return { status: 'duplicate' };
      if (current.status === 'processing') {
        if (current.documentId === documentId && current.attemptId === attemptId) {
          return { status: 'acquired' };
        }
        return { status: 'duplicate' };
      }
    }
    this.reservations.set(hex, { documentId, attemptId, status: 'processing' });
    return { status: 'acquired' };
  };

  complete(documentId: string, attemptId: string, hex: string): void {
    const current = this.reservations.get(hex);
    if (!current || current.documentId !== documentId ||
        current.attemptId !== attemptId || current.status !== 'processing') {
      throw new Error('save_failed');
    }
    this.reservations.set(hex, { documentId, attemptId, status: 'completed' });
  }

  release(documentId: string, attemptId: string, hex: string): void {
    const current = this.reservations.get(hex);
    if (current && current.documentId === documentId &&
        current.attemptId === attemptId && current.status === 'processing') {
      this.reservations.delete(hex);
    }
  }
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function reservationDeps(options: {
  doc: CvDocumentState;
  attemptId: string;
  reservations: FakeHashReservations;
  analyzed: () => void;
  onError?: (code: string, attemptId: string) => void;
  analyzeImpl?: () => Promise<ReturnType<typeof pipelineResult>>;
}): ProcessDeps {
  return {
    findVisible: async () => options.doc,
    claim: async () => options.attemptId,
    download: async () => pdfBytes(),
    extractDocument: async () => makePipelineDocument(),
    authorizeAi: async () => true,
    acquireHashReservation: (id, attemptId) =>
      options.reservations.acquire(id, attemptId, HASH),
    analyzeDocument: async () => {
      options.analyzed();
      if (options.analyzeImpl) return await options.analyzeImpl();
      return pipelineResult();
    },
    saveCompleted: async (id, _result, attemptId, _prompt, _analysis, _profile, sha) => {
      options.reservations.complete(id, attemptId, sha);
    },
    markError: async (id, code, attemptId) => {
      options.reservations.release(id, attemptId, HASH);
      options.onError?.(code, attemptId);
    },
    sha256: async () => HASH,
    now: () => Date.now()
  };
}

test('reserva: dos documentos simultáneos con el mismo hash solo llaman una vez a la IA', async () => {
  const reservations = new FakeHashReservations();
  const firstAnalyzeStarted = deferred();
  const releaseFirstAnalyze = deferred<ReturnType<typeof pipelineResult>>();
  const first = makeDoc({ id: 'doc-first', status: 'pending', attempts: 0 });
  const second = makeDoc({ id: 'doc-second', status: 'pending', attempts: 0 });
  let providerCalls = 0;
  const errors: Array<{ code: string; docId: string }> = [];

  const firstWorker = processCvDocument(first.id, reservationDeps({
    doc: first,
    attemptId: 'attempt-first',
    reservations,
    analyzed: () => { providerCalls += 1; },
    analyzeImpl: async () => {
      firstAnalyzeStarted.resolve();
      return await releaseFirstAnalyze.promise;
    }
  }));

  await firstAnalyzeStarted.promise;

  const secondOutcome = await processCvDocument(second.id, reservationDeps({
    doc: second,
    attemptId: 'attempt-second',
    reservations,
    analyzed: () => { providerCalls += 1; },
    onError: (code) => { errors.push({ code, docId: second.id }); }
  }));

  assert.equal(secondOutcome.status, 'error');
  assert.equal(secondOutcome.status === 'error' ? secondOutcome.code : '', 'duplicate_file');
  assert.equal(providerCalls, 1);
  assert.deepEqual(errors, [{ code: 'duplicate_file', docId: second.id }]);

  releaseFirstAnalyze.resolve(pipelineResult());
  const firstOutcome = await firstWorker;
  assert.equal(firstOutcome.status, 'completed');
  assert.equal(providerCalls, 1);
  assert.equal(reservations.reservations.get(HASH)?.status, 'completed');
  assert.equal(reservations.reservations.get(HASH)?.documentId, first.id);
});

test('reserva: un hash completado rechaza nuevos documentos sin llamar a la IA', async () => {
  const reservations = new FakeHashReservations();
  reservations.reservations.set(HASH, {
    documentId: 'doc-completed',
    attemptId: 'attempt-old',
    status: 'completed'
  });
  const duplicate = makeDoc({ id: 'doc-new', status: 'pending', attempts: 0 });
  let providerCalls = 0;
  let errorCode = '';

  const outcome = await processCvDocument(duplicate.id, reservationDeps({
    doc: duplicate,
    attemptId: 'attempt-new',
    reservations,
    analyzed: () => { providerCalls += 1; },
    onError: (code) => { errorCode = code; }
  }));

  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'duplicate_file');
  assert.equal(providerCalls, 0);
  assert.equal(errorCode, 'duplicate_file');
  assert.equal(reservations.reservations.get(HASH)?.documentId, 'doc-completed');
});

test('reserva: un fallo del proveedor libera el hash y permite un reintento válido', async () => {
  const reservations = new FakeHashReservations();
  const first = makeDoc({ id: 'doc-fails', status: 'pending', attempts: 0 });
  const retry = makeDoc({ id: 'doc-retry', status: 'pending', attempts: 0 });
  let providerCalls = 0;

  const failed = await processCvDocument(first.id, reservationDeps({
    doc: first,
    attemptId: 'attempt-fails',
    reservations,
    analyzed: () => { providerCalls += 1; },
    analyzeImpl: async () => { throw new AiError('ai_request_failed'); }
  }));

  assert.equal(failed.status, 'error');
  assert.equal(failed.status === 'error' ? failed.code : '', 'ai_request_failed');
  assert.equal(reservations.reservations.has(HASH), false);

  const recovered = await processCvDocument(retry.id, reservationDeps({
    doc: retry,
    attemptId: 'attempt-retry',
    reservations,
    analyzed: () => { providerCalls += 1; }
  }));

  assert.equal(recovered.status, 'completed');
  assert.equal(providerCalls, 2);
  assert.equal(reservations.reservations.get(HASH)?.documentId, retry.id);
  assert.equal(reservations.reservations.get(HASH)?.status, 'completed');
});

test('reserva: un worker antiguo no puede completar la reserva de un intento posterior', async () => {
  const reservations = new FakeHashReservations();
  const acquired = await reservations.acquire('doc-a', 'attempt-old', HASH);
  assert.deepEqual(acquired, { status: 'acquired' });

  // El documento se reclama de nuevo tras quedar obsoleto: nueva reserva.
  reservations.release('doc-a', 'attempt-old', HASH);
  const newOwner = await reservations.acquire('doc-a', 'attempt-new', HASH);
  assert.deepEqual(newOwner, { status: 'acquired' });

  // El worker antiguo no puede liberar ni finalizar la reserva nueva.
  reservations.release('doc-a', 'attempt-old', HASH);
  assert.equal(reservations.reservations.get(HASH)?.attemptId, 'attempt-new');
  assert.throws(() => reservations.complete('doc-a', 'attempt-old', HASH));
  assert.equal(reservations.reservations.get(HASH)?.status, 'processing');
  reservations.complete('doc-a', 'attempt-new', HASH);
  assert.equal(reservations.reservations.get(HASH)?.status, 'completed');
});
