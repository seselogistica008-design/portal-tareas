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

interface FakeDocumentRecord {
  status: string;
  attemptId: string;
  errorCode: string | null;
  present: boolean;
}

/** Simulación en memoria de la semántica atómica de las RPC/trigger SQL. */
class FakeHashReservations {
  reservations = new Map<string, Reservation>();
  documents = new Map<string, FakeDocumentRecord>();

  claim(documentId: string, attemptId: string): void {
    this.documents.set(documentId, {
      status: 'processing',
      attemptId,
      errorCode: null,
      present: true
    });
  }

  setDocument(
    documentId: string,
    overrides: Partial<FakeDocumentRecord>
  ): void {
    const current = this.documents.get(documentId);
    this.documents.set(documentId, {
      status: current?.status ?? 'processing',
      attemptId: current?.attemptId ?? '',
      errorCode: current?.errorCode ?? null,
      present: current?.present ?? true,
      ...overrides
    });
  }

  /** Simula que otro worker recupera una reserva cuyo propietario era obsoleto. */
  recoverStale(hex: string, documentId: string, attemptId: string): void {
    this.claim(documentId, attemptId);
    this.reservations.set(hex, { documentId, attemptId, status: 'processing' });
  }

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

  authorize = async (
    documentId: string,
    attemptId: string,
    hex: string
  ): Promise<boolean> => {
    const doc = this.documents.get(documentId);
    if (
      !doc || !doc.present ||
      doc.status !== 'processing' ||
      doc.errorCode !== null ||
      doc.attemptId !== attemptId
    ) {
      return false;
    }
    const current = this.reservations.get(hex);
    if (
      !current ||
      current.status !== 'processing' ||
      current.documentId !== documentId ||
      current.attemptId !== attemptId
    ) {
      return false;
    }
    return true;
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
    claim: async () => {
      options.reservations.claim(options.doc.id, options.attemptId);
      return options.attemptId;
    },
    download: async () => pdfBytes(),
    extractDocument: async () => makePipelineDocument(),
    authorizeAi: (id, attemptId, sha) =>
      options.reservations.authorize(id, attemptId, sha),
    acquireHashReservation: (id, attemptId) =>
      options.reservations.acquire(id, attemptId, HASH),
    analyzeDocument: async () => {
      options.analyzed();
      if (options.analyzeImpl) return await options.analyzeImpl();
      return pipelineResult();
    },
    saveCompleted: async (id, _result, attemptId, _prompt, _analysis, _profile, sha) => {
      options.reservations.complete(id, attemptId, sha);
      options.reservations.setDocument(id, { status: 'completed', errorCode: null });
    },
    markError: async (id, code, attemptId) => {
      options.reservations.release(id, attemptId, HASH);
      options.reservations.setDocument(id, { status: 'error', errorCode: code });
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

test('autorización: propietario legítimo recibe autorización con su SHA-256 y llama a la IA', async () => {
  const reservations = new FakeHashReservations();
  const doc = makeDoc({ id: 'doc-owner', status: 'pending', attempts: 0 });
  let analyzed = 0;
  let authArgs: { id: string; attemptId: string; sha: string } | null = null;

  const outcome = await processCvDocument(doc.id, {
    ...reservationDeps({
      doc,
      attemptId: 'attempt-owner',
      reservations,
      analyzed: () => { analyzed += 1; }
    }),
    authorizeAi: async (id, attemptId, sha) => {
      authArgs = { id, attemptId, sha };
      return await reservations.authorize(id, attemptId, sha);
    }
  });

  assert.equal(outcome.status, 'completed');
  assert.equal(analyzed, 1);
  assert.deepEqual(authArgs, {
    id: doc.id,
    attemptId: 'attempt-owner',
    sha: HASH
  });
});

test('autorización: si otro documento recupera la reserva durante la extracción, el worker anterior no llama a la IA', async () => {
  const reservations = new FakeHashReservations();
  const docA = makeDoc({ id: 'doc-a', status: 'pending', attempts: 0 });
  const docB = makeDoc({ id: 'doc-b', status: 'pending', attempts: 0 });
  const extractStarted = deferred();
  const releaseExtract = deferred();
  let analyzed = 0;
  let errors = 0;

  const workerA = processCvDocument(docA.id, {
    ...reservationDeps({
      doc: docA,
      attemptId: 'attempt-a',
      reservations,
      analyzed: () => { analyzed += 1; }
    }),
    onError: () => { errors += 1; },
    extractDocument: async () => {
      extractStarted.resolve();
      await releaseExtract.promise;
      return makePipelineDocument();
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  await extractStarted.promise;
  // A era obsoleto: B recupera la reserva con otro documento e intento.
  reservations.recoverStale(HASH, docB.id, 'attempt-b');
  releaseExtract.resolve();

  const outcome = await workerA;
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
  assert.equal(errors, 0);
  assert.equal(reservations.reservations.get(HASH)?.documentId, docB.id);
  assert.equal(reservations.reservations.get(HASH)?.attemptId, 'attempt-b');
});

test('autorización: si el documento cambia a un nuevo attempt_id, el intento anterior no llama a la IA', async () => {
  const reservations = new FakeHashReservations();
  const doc = makeDoc({ id: 'doc-c', status: 'pending', attempts: 0 });
  const extractStarted = deferred();
  const releaseExtract = deferred();
  let analyzed = 0;

  const workerOld = processCvDocument(doc.id, {
    ...reservationDeps({
      doc,
      attemptId: 'attempt-old',
      reservations,
      analyzed: () => { analyzed += 1; }
    }),
    extractDocument: async () => {
      extractStarted.resolve();
      await releaseExtract.promise;
      return makePipelineDocument();
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  await extractStarted.promise;
  reservations.release(doc.id, 'attempt-old', HASH);
  reservations.claim(doc.id, 'attempt-new');
  const acquiredNew = await reservations.acquire(doc.id, 'attempt-new', HASH);
  assert.deepEqual(acquiredNew, { status: 'acquired' });
  releaseExtract.resolve();

  const outcome = await workerOld;
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
  assert.equal(reservations.reservations.get(HASH)?.attemptId, 'attempt-new');
});

test('autorización: si el documento se elimina durante la extracción, el worker no llama a la IA', async () => {
  const reservations = new FakeHashReservations();
  const doc = makeDoc({ id: 'doc-deleted', status: 'pending', attempts: 0 });
  const extractStarted = deferred();
  const releaseExtract = deferred();
  let analyzed = 0;

  const worker = processCvDocument(doc.id, {
    ...reservationDeps({
      doc,
      attemptId: 'attempt-delete',
      reservations,
      analyzed: () => { analyzed += 1; }
    }),
    extractDocument: async () => {
      extractStarted.resolve();
      await releaseExtract.promise;
      return makePipelineDocument();
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  await extractStarted.promise;
  reservations.reservations.delete(HASH);
  reservations.setDocument(doc.id, { present: false });
  releaseExtract.resolve();

  const outcome = await worker;
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
});

test('autorización: si el documento deja de ser procesable durante la extracción, el worker no llama a la IA', async () => {
  const reservations = new FakeHashReservations();
  const doc = makeDoc({ id: 'doc-error', status: 'pending', attempts: 0 });
  const extractStarted = deferred();
  const releaseExtract = deferred();
  let analyzed = 0;

  const worker = processCvDocument(doc.id, {
    ...reservationDeps({
      doc,
      attemptId: 'attempt-error',
      reservations,
      analyzed: () => { analyzed += 1; }
    }),
    extractDocument: async () => {
      extractStarted.resolve();
      await releaseExtract.promise;
      return makePipelineDocument();
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  await extractStarted.promise;
  reservations.setDocument(doc.id, {
    status: 'error',
    errorCode: 'ai_request_failed'
  });
  releaseExtract.resolve();

  const outcome = await worker;
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
});
