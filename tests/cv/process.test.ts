import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import type { CvDocumentState, ProcessDeps } from '../../supabase/functions/_shared/cv/process.ts';
import { deleteCvDocument } from '../../supabase/functions/_shared/cv/delete.ts';
import type { DeleteDeps } from '../../supabase/functions/_shared/cv/delete.ts';
import {
  DELETE_GRACE_MS,
  DELETE_PENDING,
  isDeletePendingCode
} from '../../supabase/functions/_shared/cv/constants.ts';
import { AiError, ExtractError } from '../../supabase/functions/_shared/errors.ts';
import type { AiResult } from '../../supabase/functions/_shared/cv/ai/types.ts';
import type { CvPipelineResult } from '../../supabase/functions/_shared/cv/integration.ts';
import { makeDoc, makePipelineDocument, pdfBytes, pipelineResult } from './helpers.ts';

interface Calls {
  claims: Array<{ id: string; status: string; attempts: number }>;
  authorizations: Array<{ id: string; attemptId: string; sha256: string }>;
  saves: Array<{ id: string; model: string; attemptId: string }>;
  errors: Array<{ id: string; code: string; attemptId: string }>;
  downloads: string[];
}

function makeDeps(overrides: Partial<ProcessDeps> = {}): { deps: ProcessDeps; calls: Calls } {
  const calls: Calls = { claims: [], authorizations: [], saves: [], errors: [], downloads: [] };

  const deps: ProcessDeps = {
    findVisible: async () => makeDoc(),
    claim: async (id, status, attempts) => {
      calls.claims.push({ id, status, attempts });
      return 'attempt-test-1';
    },
    download: async (path) => {
      calls.downloads.push(path);
      return pdfBytes();
    },
    extractDocument: async () => makePipelineDocument(),
    authorizeAi: async (id, attemptId, sha256) => {
      calls.authorizations.push({ id, attemptId, sha256 });
      return true;
    },
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: async () => pipelineResult(),
    saveCompleted: async (id, result, attemptId) => {
      calls.saves.push({ id, model: result.model, attemptId });
    },
    markError: async (id, code, attemptId) => {
      calls.errors.push({ id, code, attemptId });
    },
    now: () => Date.now(),
    ...overrides
  };

  return { deps, calls };
}

test('procesa un documento pendiente y guarda el resultado', async () => {
  const { deps, calls } = makeDeps();
  const outcome = await processCvDocument(makeDoc().id, deps);

  assert.equal(outcome.status, 'completed');
  assert.deepEqual(calls.claims, [{
    id: makeDoc().id,
    status: 'pending',
    attempts: 0
  }]);
  assert.equal(calls.authorizations.length, 1);
  assert.equal(calls.authorizations[0].id, makeDoc().id);
  assert.equal(calls.authorizations[0].attemptId, 'attempt-test-1');
  assert.match(calls.authorizations[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(calls.saves.length, 1);
  assert.equal(calls.saves[0].attemptId, 'attempt-test-1');
  assert.equal(calls.errors.length, 0);
  assert.equal(calls.downloads[0], makeDoc().storagePath);
});

test('documento inexistente no se reclama', async () => {
  const { deps, calls } = makeDeps({ findVisible: async () => null });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'not_found');
  assert.equal(calls.claims.length, 0);
});

test('documento completado no se reprocesa', async () => {
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ status: 'completed' })
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(calls.claims.length, 0);
});

test('procesamiento reciente en curso no se duplica', async () => {
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ status: 'processing', attempts: 1, updatedAt: new Date().toISOString() })
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(calls.claims.length, 0);
});

test('procesamiento obsoleto se puede reclamar', async () => {
  const old = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ status: 'processing', attempts: 1, updatedAt: old })
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'completed');
  assert.deepEqual(calls.claims[0], {
    id: makeDoc().id,
    status: 'processing',
    attempts: 1
  });
});

test('límite de 10 intentos se respeta', async () => {
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ status: 'error', attempts: 10 })
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(calls.claims.length, 0);
});

test('reclamo perdido por concurrencia devuelve conflicto', async () => {
  const { deps, calls } = makeDeps({ claim: async () => null });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(calls.saves.length, 0);
});

test('error de descarga se registra como download_failed', async () => {
  const { deps, calls } = makeDeps({
    download: async () => { throw new Error('storage caído'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'download_failed');
  assert.equal(calls.errors[0].attemptId, 'attempt-test-1');
});

test('archivo vacío se rechaza', async () => {
  const { deps, calls } = makeDeps({ download: async () => new Uint8Array() });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'invalid_file');
});

test('archivo mayor de 10 MiB se rechaza', async () => {
  const { deps, calls } = makeDeps({
    download: async () => new Uint8Array(10 * 1024 * 1024 + 1)
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'file_too_large');
});

test('PDF falsificado se rechaza antes de extraer', async () => {
  const { deps, calls } = makeDeps({
    download: async () => new TextEncoder().encode('esto no es un PDF')
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'invalid_file');
});

test('error de extracción conserva su código', async () => {
  const { deps, calls } = makeDeps({
    extractDocument: async () => { throw new ExtractError('extract_failed'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'extract_failed');
});

test('texto extraído demasiado corto se rechaza', async () => {
  const { deps, calls } = makeDeps({ extractDocument: async () => makePipelineDocument('corto') });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'extract_failed');
});

test('texto extraído demasiado largo se rechaza', async () => {
  const { deps, calls } = makeDeps({
    extractDocument: async () => makePipelineDocument('a'.repeat(120001))
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'text_too_large');
});

test('error del proveedor conserva su código', async () => {
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => { throw new AiError('ai_request_failed'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'ai_request_failed');
});

test('error desconocido del proveedor se sanea como ai_request_failed', async () => {
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => { throw new Error('mensaje con datos que no debe guardarse'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'ai_request_failed');
  assert.ok(!JSON.stringify(calls.errors).includes('mensaje con datos'));
});

test('fallo al guardar se marca como save_failed', async () => {
  const { deps, calls } = makeDeps({
    saveCompleted: async () => { throw new Error('db'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'save_failed');
});

test('un resumen insuficiente no se guarda como completado', async () => {
  let saved = 0;
  const base = pipelineResult();
  const insufficient = pipelineResult('Candidata Ficticia', {
    status: 'insufficient',
    analysis: {
      ...base.analysis,
      analysis: { ...base.analysis.analysis, summary: '' }
    },
    result: {
      ...base.result,
      summary: {
        status: 'insufficient',
        sections: [],
        factIds: [],
        excludedFactIds: []
      }
    }
  });
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => insufficient,
    saveCompleted: async () => { saved += 1; }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'summary_length');
  assert.equal(saved, 0);
  assert.equal(calls.errors.length, 1);
});

test('un CV sin hechos profesionales utilizables se completa con resumen determinista insuficiente', async () => {
  const base = pipelineResult();
  const professionalSummary = {
    status: 'insufficient' as const,
    source: 'deterministic' as const,
    promptVersion: 'cv-summary-v1',
    sections: [{
      kind: 'missing_information' as const,
      heading: 'Información faltante o por verificar',
      statements: [{
        text: 'No se identificó información verificable sobre experiencia laboral en el currículum.',
        factIds: []
      }]
    }],
    factIds: [],
    excludedFactIds: []
  };
  const persistedSummary = {
    status: 'insufficient' as const,
    sections: professionalSummary.sections,
    factIds: [],
    excludedFactIds: []
  };
  const insufficient = pipelineResult('Candidata Ficticia', {
    status: 'insufficient',
    analysis: {
      ...base.analysis,
      analysis: { ...base.analysis.analysis, summary: '' }
    },
    result: {
      ...base.result,
      summary: {
        status: 'insufficient',
        sections: [],
        factIds: [],
        excludedFactIds: []
      }
    },
    professionalSummary,
    persistedAnalysis: {
      ...base.persistedAnalysis,
      summary: persistedSummary,
      professionalSummary
    }
  });

  let savedAnalysis: { status: string; result: { summary: { status: string }; professionalSummary?: { status: string; sections: Array<{ kind: string }> } } } | null = null;
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => insufficient,
    saveCompleted: async (_id, _result, _attemptId, _promptVersion, analysis) => {
      savedAnalysis = analysis || null;
      calls.saves.push({ id: _id, model: _result.model, attemptId: _attemptId });
    }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'completed');
  if (outcome.status !== 'completed') return;
  assert.equal(outcome.analysisStatus, 'partial');
  assert.equal(calls.saves.length, 1);
  assert.equal(calls.errors.length, 0);
  assert.equal(savedAnalysis?.status, 'partial');
  assert.equal(savedAnalysis?.result.summary.status, 'insufficient');
  assert.equal(savedAnalysis?.result.professionalSummary?.status, 'insufficient');
  assert.deepEqual(
    savedAnalysis?.result.professionalSummary?.sections.map((section) => section.kind),
    ['missing_information']
  );
});

test('un resultado parcial se guarda y se informa como parcial, no como ok', async () => {
  const base = pipelineResult();
  const partial = pipelineResult('Candidata Ficticia', {
    status: 'partial',
    result: {
      ...base.result,
      warnings: [{
        code: 'unit_not_reliable',
        severity: 'warning',
        message: 'La unidad de evidencia es heurística o no fiable.',
        factIds: ['f2'],
        blockIds: ['b2'],
        unitIds: ['u2']
      }],
      summary: {
        ...base.result.summary,
        status: 'partial'
      }
    },
    warnings: [{
      code: 'unit_not_reliable',
      severity: 'warning',
      message: 'La unidad de evidencia es heurística o no fiable.',
      factIds: ['f2'],
      blockIds: ['b2'],
      unitIds: ['u2']
    }],
    counts: { valid: 1, ambiguous: 1, rejected: 0, notSummarizable: 0 }
  });
  const { deps, calls } = makeDeps({ analyzeDocument: async () => partial });

  let savedAnalysis: { status: string; result: { schema_version: string } } | null = null;
  deps.saveCompleted = async (_id, _result, _attemptId, _promptVersion, analysis) => {
    savedAnalysis = analysis || null;
    calls.saves.push({ id: _id, model: _result.model, attemptId: _attemptId });
  };

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'completed');
  if (outcome.status !== 'completed') return;
  assert.equal(outcome.analysisStatus, 'partial');
  assert.equal(outcome.warningCount, 1);
  assert.deepEqual(outcome.warningCodes, ['unit_not_reliable']);
  assert.deepEqual(outcome.contradictionCodes, []);
  assert.deepEqual(outcome.counts, { valid: 1, ambiguous: 1, rejected: 0, notSummarizable: 0 });
  assert.equal(calls.saves.length, 1);
  assert.equal(savedAnalysis?.status, 'partial');
  assert.equal(savedAnalysis?.result.schema_version, 'cv-analysis-v1');
});

test('analysis_too_large es terminal y no vuelve a llamar al proveedor', async () => {
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ status: 'error', attempts: 1, errorCode: 'analysis_too_large' })
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'analysis_too_large');
  assert.equal(calls.claims.length, 0);
  assert.equal(calls.saves.length, 0);
});

test('un fallo de la etapa de hechos conserva el código de IA', async () => {
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => { throw new AiError('schema_invalid'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'schema_invalid');
});

test('un análisis demasiado grande no se guarda como completado', async () => {
  let saved = 0;
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => { throw new AiError('analysis_too_large'); },
    saveCompleted: async () => { saved += 1; }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'analysis_too_large');
  assert.equal(calls.errors[0].code, 'analysis_too_large');
  assert.equal(saved, 0);
});

test('un pipeline sin trazabilidad no se guarda como completado', async () => {
  let saved = 0;
  const broken = pipelineResult();
  delete (broken as Partial<typeof broken>).persistedAnalysis;
  const { deps, calls } = makeDeps({
    analyzeDocument: async () => broken,
    saveCompleted: async () => { saved += 1; }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'analysis_invalid');
  assert.equal(calls.errors[0].code, 'analysis_invalid');
  assert.equal(saved, 0);
});

test('el prompt de hechos se pasa al guardado', async () => {
  let savedPrompt = '';
  const { deps } = makeDeps({
    saveCompleted: async (_id, _result, _attemptId, promptVersion) => {
      savedPrompt = promptVersion || '';
    }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'completed');
  assert.equal(savedPrompt, 'cv-facts-v2');
});

test('si falla markError no se rompe el flujo', async () => {
  const { deps } = makeDeps({
    download: async () => { throw new Error('storage'); },
    markError: async () => { throw new Error('db'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
});

test('un error reintenta sobre un documento en error', async () => {
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ status: 'error', attempts: 3 })
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'completed');
  assert.deepEqual(calls.claims[0], {
    id: makeDoc().id,
    status: 'error',
    attempts: 3
  });
});

test('si la autorización atómica falla no se llama a la IA ni se marca error', async () => {
  let analyzed = 0;
  let saved = 0;
  let errors = 0;
  const { deps } = makeDeps({
    findVisible: async () => makeDoc({ status: 'pending', attempts: 0 }),
    authorizeAi: async () => false,
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    },
    saveCompleted: async () => { saved += 1; },
    markError: async () => { errors += 1; }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
  assert.equal(saved, 0);
  assert.equal(errors, 0);
});

test('si la autorización atómica lanza un error se falla cerrado', async () => {
  let analyzed = 0;
  const { deps } = makeDeps({
    findVisible: async () => makeDoc({ status: 'pending', attempts: 0 }),
    authorizeAi: async () => { throw new Error('db'); },
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(analyzed, 0);
});

test('un reemplazo conserva el CV anterior hasta completar el OCR visual', async () => {
  const events: string[] = [];
  const { deps } = makeDeps({
    findVisible: async () => makeDoc({ replacesDocumentId: 'documento-anterior' }),
    supportsVisualPdf: true,
    extractVisualPdf: async (_bytes, pageCount) => {
      events.push('ocr');
      assert.equal(pageCount, 1);
      return makePipelineDocument();
    },
    authorizeAi: async () => {
      events.push('authorize');
      return true;
    },
    activateReplacement: async () => {
      events.push('activate');
      return {
        status: 'ok',
        replacedDocumentId: 'documento-anterior',
        cleanup: 'pending'
      };
    },
    analyzeDocument: async () => {
      events.push('analyze');
      return pipelineResult();
    }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'completed');
  assert.deepEqual(events, ['authorize', 'ocr', 'authorize', 'activate', 'analyze']);
});

test('si falla el OCR visual, el reemplazo no activa ni retira el CV anterior', async () => {
  let activations = 0;
  let analyses = 0;
  const { deps, calls } = makeDeps({
    findVisible: async () => makeDoc({ replacesDocumentId: 'documento-anterior' }),
    supportsVisualPdf: true,
    extractVisualPdf: async () => {
      throw new AiError('extract_failed');
    },
    activateReplacement: async () => {
      activations += 1;
      return {
        status: 'ok',
        replacedDocumentId: 'documento-anterior',
        cleanup: 'pending'
      };
    },
    analyzeDocument: async () => {
      analyses += 1;
      return pipelineResult();
    }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'extract_failed');
  assert.equal(activations, 0);
  assert.equal(analyses, 0);
  assert.equal(calls.saves.length, 0);
});

interface FakeDocument extends CvDocumentState {
  candidateName: string | null;
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>(function (res, rej) {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Estado en memoria que aplica las mismas condiciones que las consultas de
 *  Supabase: estado, intento y error_code. Sirve para intercalar dos workers. */
class FakeCvStore {
  doc: FakeDocument;
  nowMs: number;
  markCalls: Array<{ status: string; attempts: number }> = [];
  removedPaths: string[] = [];
  deletedRows: string[] = [];
  deleted = false;

  constructor(doc: CvDocumentState = makeDoc()) {
    this.doc = { ...doc, candidateName: '' };
    const parsed = Date.parse(doc.updatedAt);
    this.nowMs = Number.isFinite(parsed) ? parsed : Date.now();
  }

  touch() {
    this.doc.updatedAt = new Date(this.nowMs).toISOString();
  }

  advance(ms: number) {
    this.nowMs += ms;
  }

  now = () => this.nowMs;

  findVisible = async () => (this.deleted ? null : { ...this.doc });

  claim = async (id: string, status: string, attempts: number): Promise<string | null> => {
    if (
      this.deleted ||
      this.doc.id !== id ||
      this.doc.status !== status ||
      this.doc.attempts !== attempts ||
      isDeletePendingCode(this.doc.errorCode)
    ) return null;

    const attemptId = `attempt-${attempts + 1}`;
    this.doc.status = 'processing';
    this.doc.attempts = attempts + 1;
    this.doc.attemptId = attemptId;
    this.doc.errorCode = '';
    this.touch();
    return attemptId;
  };

  authorizeAi = async (id: string, attemptId: string, _sha256?: string) => {
    if (
      this.deleted ||
      this.doc.id !== id ||
      this.doc.status !== 'processing' ||
      this.doc.attemptId !== attemptId ||
      this.doc.errorCode
    ) return false;

    this.touch();
    return true;
  };

  analyze = async (candidateName: string): Promise<CvPipelineResult> =>
    pipelineResult(candidateName);

  saveCompleted = async (id: string, result: AiResult, attemptId: string) => {
    if (
      this.deleted ||
      this.doc.id !== id ||
      this.doc.status !== 'processing' ||
      this.doc.attemptId !== attemptId ||
      this.doc.errorCode
    ) throw new Error('save_failed');

    this.doc.status = 'completed';
    this.doc.candidateName = result.analysis.candidateName;
    this.doc.errorCode = '';
    this.touch();
  };

  markError = async (id: string, code: string, attemptId: string) => {
    if (
      this.deleted ||
      this.doc.id !== id ||
      this.doc.status !== 'processing' ||
      this.doc.attemptId !== attemptId ||
      this.doc.errorCode
    ) throw new Error('mark_error_failed');

    this.doc.status = 'error';
    this.doc.errorCode = code;
    this.touch();
  };

  markDeleting = async (
    id: string,
    status: string,
    attempts: number,
    attemptId: string,
    code: string
  ) => {
    this.markCalls.push({ status, attempts });
    if (
      this.deleted ||
      this.doc.id !== id ||
      this.doc.status !== status ||
      this.doc.attempts !== attempts ||
      this.doc.attemptId !== attemptId
    ) return false;

    this.doc.status = 'error';
    this.doc.errorCode = code;
    this.touch();
    return true;
  };

  removeObject = async (path: string) => {
    this.removedPaths.push(path);
    return { ok: true };
  };

  deleteRow = async (id: string) => {
    this.deletedRows.push(id);
    this.deleted = true;
    return { ok: true };
  };
}

function storeProcessDeps(
  store: FakeCvStore,
  overrides: Partial<ProcessDeps> = {}
): ProcessDeps {
  return {
    findVisible: store.findVisible,
    claim: store.claim,
    download: async () => pdfBytes(),
    extractDocument: async () => makePipelineDocument(),
    authorizeAi: store.authorizeAi,
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: () => store.analyze('Candidata Ficticia'),
    saveCompleted: store.saveCompleted,
    markError: store.markError,
    now: store.now,
    ...overrides
  };
}

test('un error con código real se puede reintentar y limpiar el código', async () => {
  const store = new FakeCvStore(makeDoc({
    status: 'error',
    attempts: 1,
    errorCode: 'extract_failed'
  }));

  const outcome = await processCvDocument(store.doc.id, storeProcessDeps(store));

  assert.equal(outcome.status, 'completed');
  assert.equal(store.doc.status, 'completed');
  assert.equal(store.doc.attempts, 2);
  assert.equal(store.doc.errorCode, '');
});

test('una eliminación durante la extracción impide que el worker llame a la IA', async () => {
  const store = new FakeCvStore(makeDoc());
  const reachedAuthorization = deferred();
  const releaseAuthorization = deferred();
  let analyzed = 0;

  const worker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    authorizeAi: async (id, attempts, sha256) => {
      reachedAuthorization.resolve();
      await releaseAuthorization.promise;
      return store.authorizeAi(id, attempts, sha256);
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return store.analyze('No debe llamarse');
    }
  }));

  await reachedAuthorization.promise;

  const deletion = await deleteCvDocument(store.doc.id, {
    findVisible: store.findVisible,
    markDeleting: store.markDeleting,
    removeObject: store.removeObject,
    deleteRow: store.deleteRow,
    now: store.now
  });

  assert.equal(deletion.status, 'pending');
  assert.equal(store.doc.status, 'error');
  assert.equal(store.doc.errorCode, DELETE_PENDING);
  assert.equal(store.removedPaths.length, 0);
  assert.equal(store.deletedRows.length, 0);

  releaseAuthorization.resolve();
  const outcome = await worker;

  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
  assert.equal(store.doc.errorCode, DELETE_PENDING);
  assert.equal(store.deletedRows.length, 0);
});

test('un proceso que leyó un error antes de la tumba no puede reclamarlo después', async () => {
  const store = new FakeCvStore(makeDoc({
    status: 'error',
    attempts: 1,
    errorCode: 'extract_failed'
  }));
  const reachedFind = deferred();
  const releaseFind = deferred();
  const markDone = deferred();
  const releaseStorage = deferred();
  let claimed = false;
  let analyzed = 0;

  const worker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    findVisible: async () => {
      const snapshot = await store.findVisible();
      reachedFind.resolve();
      await releaseFind.promise;
      return snapshot;
    },
    claim: async (id, status, attempts) => {
      claimed = true;
      return store.claim(id, status, attempts);
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return store.analyze('No debe llamarse');
    }
  }));

  await reachedFind.promise;

  const deletion = deleteCvDocument(store.doc.id, {
    findVisible: store.findVisible,
    markDeleting: async (id, status, attempts, attemptId, code) => {
      const marked = await store.markDeleting(id, status, attempts, attemptId, code);
      markDone.resolve();
      return marked;
    },
    removeObject: async (path) => {
      await releaseStorage.promise;
      return store.removeObject(path);
    },
    deleteRow: store.deleteRow,
    now: store.now
  });

  await markDone.promise;
  assert.equal(store.doc.errorCode, DELETE_PENDING);

  releaseFind.resolve();
  const outcome = await worker;

  assert.equal(outcome.status, 'conflict');
  assert.equal(claimed, true);
  assert.equal(analyzed, 0);
  assert.equal(store.doc.errorCode, DELETE_PENDING);

  releaseStorage.resolve();
  const deletionOutcome = await deletion;
  assert.equal(deletionOutcome.status, 'deleted');
  assert.equal(store.deleted, true);
});

test('una vez purgada la tumba, el worker pendiente tampoco llama a la IA', async () => {
  const store = new FakeCvStore(makeDoc());
  const reachedAuthorization = deferred();
  const releaseAuthorization = deferred();
  let analyzed = 0;

  const worker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    authorizeAi: async (id, attempts, sha256) => {
      reachedAuthorization.resolve();
      await releaseAuthorization.promise;
      return store.authorizeAi(id, attempts, sha256);
    },
    analyzeDocument: async () => {
      analyzed += 1;
      return store.analyze('No debe llamarse');
    }
  }));

  await reachedAuthorization.promise;

  const deleteDeps: DeleteDeps = {
    findVisible: store.findVisible,
    markDeleting: store.markDeleting,
    removeObject: store.removeObject,
    deleteRow: store.deleteRow,
    now: store.now
  };

  const first = await deleteCvDocument(store.doc.id, deleteDeps);
  assert.equal(first.status, 'pending');

  store.advance(DELETE_GRACE_MS + 60 * 1000);
  const second = await deleteCvDocument(store.doc.id, deleteDeps);
  assert.equal(second.status, 'deleted');
  assert.equal(store.deleted, true);
  assert.deepEqual(store.removedPaths, [store.doc.storagePath]);
  assert.deepEqual(store.deletedRows, [store.doc.id]);

  releaseAuthorization.resolve();
  const outcome = await worker;

  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
});

test('un worker antiguo no puede guardar después de que otro intento toma el control', async () => {
  const store = new FakeCvStore(makeDoc());
  const analyzeStarted = deferred();
  const releaseAnalyze = deferred();
  let providerCalls = 0;

  const oldWorker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    analyzeDocument: async () => {
      providerCalls += 1;
      analyzeStarted.resolve();
      await releaseAnalyze.promise;
      return store.analyze('Intento antiguo');
    }
  }));

  await analyzeStarted.promise;

  // El primer worker queda colgado después de autorizar. Otro proceso lo
  // considera obsoleto y reclama un intento nuevo.
  store.advance(20 * 60 * 1000);

  const newWorker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    analyzeDocument: async () => {
      providerCalls += 1;
      return store.analyze('Intento nuevo');
    }
  }));

  const newOutcome = await newWorker;
  assert.equal(newOutcome.status, 'completed');
  assert.equal(store.doc.attempts, 2);

  releaseAnalyze.resolve();
  const oldOutcome = await oldWorker;

  assert.equal(oldOutcome.status, 'error');
  assert.equal(oldOutcome.status === 'error' ? oldOutcome.code : '', 'save_failed');
  assert.equal(store.doc.status, 'completed');
  assert.equal(store.doc.attempts, 2);
  assert.equal(store.doc.candidateName, 'Intento nuevo');
  assert.equal(store.doc.errorCode, '');
  assert.equal(providerCalls, 2);
});

test('el claim entrega un token único y rechaza un segundo intento con los mismos datos', async () => {
  const store = new FakeCvStore(makeDoc());

  const first = await store.claim(store.doc.id, 'pending', 0);
  const second = await store.claim(store.doc.id, 'pending', 0);

  assert.equal(first, 'attempt-1');
  assert.equal(second, null);
  assert.equal(store.doc.attemptId, 'attempt-1');
});

test('un token distinto bloquea el guardado aunque attempts coincida', async () => {
  const store = new FakeCvStore(makeDoc());
  const analyzeStarted = deferred();
  const releaseAnalyze = deferred();

  const oldWorker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    analyzeDocument: async () => {
      analyzeStarted.resolve();
      await releaseAnalyze.promise;
      return store.analyze('Intento con token antiguo');
    }
  }));

  await analyzeStarted.promise;

  // Simula un reset/reutilización del contador: attempts sigue en 1, pero el
  // token vigente ya es otro. El guardado del worker antiguo debe fallar.
  store.doc.attemptId = 'attempt-otro';

  releaseAnalyze.resolve();
  const outcome = await oldWorker;

  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'save_failed');
  assert.equal(store.doc.status, 'processing');
  assert.equal(store.doc.attemptId, 'attempt-otro');
});

test('el reclamo limpia el error anterior y no resucita una tumba', () => {
  const source = readFileSync(
    new URL('../../supabase/functions/_shared/cv/data.ts', import.meta.url),
    'utf8'
  );
  assert.match(source, /attempts: expectedAttempts \+ 1/);
  assert.match(source, /attempt_id: attemptId/);
  assert.match(source, /\.or\(NON_TOMBSTONE_FILTER\)/);
  assert.match(source, /\.eq\('attempt_id', attemptId\)/);
  assert.match(source, /\.is\('attempt_id', null\)/);

  const constants = readFileSync(
    new URL('../../supabase/functions/_shared/cv/constants.ts', import.meta.url),
    'utf8'
  );
  assert.match(constants, /error_code\.neq\.delete_pending/);
  assert.match(constants, /error_code\.neq\.delete_pending_upload/);
});

test('un worker antiguo no puede marcar error sobre un intento posterior', async () => {
  const store = new FakeCvStore(makeDoc());
  const analyzeStarted = deferred();
  const releaseAnalyze = deferred();

  const oldWorker = processCvDocument(store.doc.id, storeProcessDeps(store, {
    analyzeDocument: async () => {
      analyzeStarted.resolve();
      await releaseAnalyze.promise;
      throw new AiError('ai_request_failed');
    }
  }));

  await analyzeStarted.promise;
  store.advance(20 * 60 * 1000);

  const newOutcome = await processCvDocument(store.doc.id, storeProcessDeps(store, {
    analyzeDocument: async () => store.analyze('Intento nuevo')
  }));
  assert.equal(newOutcome.status, 'completed');

  releaseAnalyze.resolve();
  const oldOutcome = await oldWorker;

  assert.equal(oldOutcome.status, 'error');
  assert.equal(oldOutcome.status === 'error' ? oldOutcome.code : '', 'ai_request_failed');
  assert.equal(store.doc.status, 'completed');
  assert.equal(store.doc.attempts, 2);
  assert.equal(store.doc.errorCode, '');
});

test('procesa con SHA-256 y pasa perfil más análisis temporal al guardado', async () => {
  const store = new FakeCvStore(makeDoc());
  const hash = 'b'.repeat(64);
  let savedProfile: unknown = null;
  let savedHash = '';
  let savedAnalysis: unknown = null;

  const outcome = await processCvDocument(store.doc.id, storeProcessDeps(store, {
    sha256: async () => hash,
    acquireHashReservation: async () => ({ status: 'acquired' }),
    saveCompleted: async (
      id,
      result,
      attemptId,
      _promptVersion,
      analysis,
      profile,
      sha256
    ) => {
      savedAnalysis = analysis;
      savedProfile = profile;
      savedHash = sha256;
      await store.saveCompleted(id, result, attemptId);
    }
  }));

  assert.equal(outcome.status, 'completed');
  assert.equal(savedHash, hash);
  assert.equal((savedProfile as { schema_version?: string }).schema_version, 'cv-profile-v2');
  assert.equal((savedAnalysis as { result?: { schema_version?: string } }).result?.schema_version, 'cv-analysis-v1');
});

test('un hash ya completado no llama a la IA y marca duplicate_file', async () => {
  const store = new FakeCvStore(makeDoc());
  const hash = 'c'.repeat(64);
  let analyzed = 0;
  let saved = 0;
  let errorHash = '';

  const outcome = await processCvDocument(store.doc.id, storeProcessDeps(store, {
    sha256: async () => hash,
    acquireHashReservation: async () => ({ status: 'duplicate' }),
    analyzeDocument: async () => {
      analyzed += 1;
      return store.analyze('No debe ejecutarse');
    },
    saveCompleted: async () => {
      saved += 1;
    },
    markError: async (id, code, attemptId, sha256) => {
      errorHash = sha256 || '';
      await store.markError(id, code, attemptId);
    }
  }));

  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'duplicate_file');
  assert.equal(analyzed, 0);
  assert.equal(saved, 0);
  assert.equal(store.doc.status, 'error');
  assert.equal(store.doc.errorCode, 'duplicate_file');
  assert.equal(errorHash, hash);
});

test('la reserva de hash se adquiere antes de extraer y con el attempt_id reclamado', async () => {
  const store = new FakeCvStore(makeDoc());
  const hash = 'd'.repeat(64);
  const calls: string[] = [];
  let acquiredWith: { id: string; attemptId: string; sha: string } | null = null;
  let authorizedWith: { id: string; attemptId: string; sha: string } | null = null;

  const outcome = await processCvDocument(store.doc.id, storeProcessDeps(store, {
    sha256: async () => {
      calls.push('sha');
      return hash;
    },
    acquireHashReservation: async (id, attemptId, sha) => {
      calls.push('reserve');
      acquiredWith = { id, attemptId, sha };
      return { status: 'acquired' };
    },
    extractDocument: async () => {
      calls.push('extract');
      return makePipelineDocument();
    },
    authorizeAi: async (id, attemptId, sha) => {
      calls.push('authorize');
      authorizedWith = { id, attemptId, sha };
      return store.authorizeAi(id, attemptId, sha);
    },
    analyzeDocument: async () => {
      calls.push('analyze');
      return store.analyze('Candidata Ficticia');
    }
  }));

  assert.equal(outcome.status, 'completed');
  assert.deepEqual(calls, ['sha', 'reserve', 'extract', 'authorize', 'analyze']);
  assert.deepEqual(acquiredWith, {
    id: store.doc.id,
    attemptId: 'attempt-1',
    sha: hash
  });
  assert.deepEqual(authorizedWith, {
    id: store.doc.id,
    attemptId: 'attempt-1',
    sha: hash
  });
});

test('una reserva con lease perdido no llama a la IA ni marca error', async () => {
  let analyzed = 0;
  let errors = 0;
  const { deps } = makeDeps({
    acquireHashReservation: async () => ({ status: 'lease_lost' }),
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    },
    markError: async () => {
      errors += 1;
    }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(analyzed, 0);
  assert.equal(errors, 0);
});

test('un fallo de la RPC de reserva no llama a la IA y deja error', async () => {
  let analyzed = 0;
  let errorCode = '';
  const { deps } = makeDeps({
    sha256: async () => 'e'.repeat(64),
    acquireHashReservation: async () => ({ status: 'error' }),
    analyzeDocument: async () => {
      analyzed += 1;
      return pipelineResult();
    },
    markError: async (_id, code) => {
      errorCode = code;
    }
  });

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'internal');
  assert.equal(analyzed, 0);
  assert.equal(errorCode, 'internal');
});
