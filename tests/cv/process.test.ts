import { test } from 'node:test';
import assert from 'node:assert/strict';

import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import type { ProcessDeps } from '../../supabase/functions/_shared/cv/process.ts';
import { AiError, ExtractError } from '../../supabase/functions/_shared/errors.ts';
import { makeDoc, pdfBytes, validAnalysis } from './helpers.ts';

interface Calls {
  claims: Array<{ id: string; status: string; attempts: number }>;
  saves: Array<{ id: string; model: string; attempts: number }>;
  errors: Array<{ id: string; code: string; attempts: number }>;
  downloads: string[];
}

function makeDeps(overrides: Partial<ProcessDeps> = {}): { deps: ProcessDeps; calls: Calls } {
  const calls: Calls = { claims: [], saves: [], errors: [], downloads: [] };

  const deps: ProcessDeps = {
    findVisible: async () => makeDoc(),
    claim: async (id, status, attempts) => {
      calls.claims.push({ id, status, attempts });
      return true;
    },
    download: async (path) => {
      calls.downloads.push(path);
      return pdfBytes();
    },
    extract: async () => 'Texto ficticio del currículum con la longitud suficiente para continuar.',
    analyze: async () => ({
      analysis: validAnalysis(),
      usage: { inputTokens: 1000, outputTokens: 500 },
      model: 'modelo-ficticio-2026'
    }),
    saveCompleted: async (id, result, attempts) => {
      calls.saves.push({ id, model: result.model, attempts });
    },
    markError: async (id, code, attempts) => {
      calls.errors.push({ id, code, attempts });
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
  assert.equal(calls.saves.length, 1);
  assert.equal(calls.saves[0].attempts, 1);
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
  const { deps, calls } = makeDeps({ claim: async () => false });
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
  assert.equal(calls.errors[0].attempts, 1);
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
    extract: async () => { throw new ExtractError('extract_failed'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'extract_failed');
});

test('texto extraído demasiado corto se rechaza', async () => {
  const { deps, calls } = makeDeps({ extract: async () => 'corto' });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'extract_failed');
});

test('texto extraído demasiado largo se rechaza', async () => {
  const { deps, calls } = makeDeps({ extract: async () => 'a'.repeat(120001) });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'text_too_large');
});

test('error del proveedor conserva su código', async () => {
  const { deps, calls } = makeDeps({
    analyze: async () => { throw new AiError('ai_request_failed'); }
  });
  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(calls.errors[0].code, 'ai_request_failed');
});

test('error desconocido del proveedor se sanea como ai_request_failed', async () => {
  const { deps, calls } = makeDeps({
    analyze: async () => { throw new Error('mensaje con datos que no debe guardarse'); }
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
