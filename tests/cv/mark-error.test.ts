import { test } from 'node:test';
import assert from 'node:assert/strict';

import { persistMarkError } from '../../supabase/functions/_shared/cv/mark-error.ts';
import type { MarkErrorEvent } from '../../supabase/functions/_shared/cv/mark-error.ts';

const DOC = 'a0a0a0a0-0001-4001-8001-000000000001';
const CODE = 'extract_failed';

test('marca el error y confirma la fila actualizada', async () => {
  const calls: Array<[string, string, number]> = [];
  const logs: MarkErrorEvent[] = [];

  const outcome = await persistMarkError(
    DOC,
    CODE,
    2,
    async (documentId, code, attempts) => {
      calls.push([documentId, code, attempts]);
      return { error: null, data: [{ id: DOC }] };
    },
    (event) => logs.push(event)
  );

  assert.deepEqual(outcome, { ok: true, updated: true });
  assert.deepEqual(calls, [[DOC, CODE, 2]]);
  assert.equal(logs.length, 0);
});

test('error de PostgreSQL: no se ignora y solo se registra un evento sanitizado', async () => {
  const logs: MarkErrorEvent[] = [];

  const outcome = await persistMarkError(
    DOC,
    CODE,
    1,
    async () => ({ error: { message: 'detalle interno con datos' }, data: null }),
    (event) => logs.push(event)
  );

  assert.deepEqual(outcome, { ok: false, updated: false });
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0], {
    outcome: 'mark_error_failed',
    documentId: DOC,
    code: CODE
  });
  assert.ok(!JSON.stringify(logs).includes('detalle interno'));
});

test('sin filas afectadas: no es un fallo y no se registra nada', async () => {
  const logs: MarkErrorEvent[] = [];

  const outcome = await persistMarkError(
    DOC,
    CODE,
    3,
    async () => ({ error: null, data: [] }),
    (event) => logs.push(event)
  );

  assert.deepEqual(outcome, { ok: true, updated: false });
  assert.equal(logs.length, 0);
});

test('excepción de red: se trata como fallo y se registra sanitizado', async () => {
  const logs: MarkErrorEvent[] = [];

  const outcome = await persistMarkError(
    DOC,
    CODE,
    1,
    async () => { throw new Error('timeout con datos internos'); },
    (event) => logs.push(event)
  );

  assert.deepEqual(outcome, { ok: false, updated: false });
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0], {
    outcome: 'mark_error_failed',
    documentId: DOC,
    code: CODE
  });
  assert.ok(!JSON.stringify(logs).includes('timeout con datos internos'));
});
