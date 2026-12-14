import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { checkRateLimit, resetRateLimits } from '../../supabase/functions/_shared/limits.ts';
import { isProcessingPaused } from '../../supabase/functions/_shared/cv/constants.ts';
import { requireAuthorizedProcessing } from '../../supabase/functions/_shared/cv/guard.ts';
import { HttpError } from '../../supabase/functions/_shared/errors.ts';

test('límite por ventana: permite hasta el máximo y luego 429', () => {
  resetRateLimits();
  checkRateLimit('user-1', 2, 60_000, 1000);
  checkRateLimit('user-1', 2, 60_000, 1100);
  assert.throws(
    () => checkRateLimit('user-1', 2, 60_000, 1200),
    (error: unknown) => error instanceof HttpError && error.status === 429
  );
});

test('la ventana expira y vuelve a permitir', () => {
  resetRateLimits();
  checkRateLimit('user-2', 1, 60_000, 1000);
  assert.doesNotThrow(() => checkRateLimit('user-2', 1, 60_000, 62_000));
});

test('usuarios distintos tienen cubos distintos', () => {
  resetRateLimits();
  checkRateLimit('user-a', 1, 60_000, 1000);
  assert.doesNotThrow(() => checkRateLimit('user-b', 1, 60_000, 1000));
});

test('la compuerta de procesamiento es fail-closed', () => {
  assert.equal(isProcessingPaused('true'), true);
  assert.equal(isProcessingPaused(' TRUE '), true);
  assert.equal(isProcessingPaused('false'), false);
  assert.equal(isProcessingPaused('FALSE'), false);
  assert.equal(isProcessingPaused('1'), true);
  assert.equal(isProcessingPaused('0'), true);
  assert.equal(isProcessingPaused(''), true);
  assert.equal(isProcessingPaused(undefined), true);
  assert.equal(isProcessingPaused('valor-invalido'), true);
});

test('un usuario no autenticado no puede inferir la pausa', async () => {
  await assert.rejects(
    () => requireAuthorizedProcessing(async () => {
      throw new HttpError(401, 'unauthorized');
    }, 'true'),
    (error: unknown) => error instanceof HttpError &&
      error.status === 401 &&
      error.code === 'unauthorized'
  );
});

test('un usuario sin permiso no puede inferir la pausa', async () => {
  await assert.rejects(
    () => requireAuthorizedProcessing(async () => {
      throw new HttpError(403, 'forbidden');
    }, 'true'),
    (error: unknown) => error instanceof HttpError &&
      error.status === 403 &&
      error.code === 'forbidden'
  );
});

test('un usuario autorizado recibe 503 cuando la compuerta está activa', async () => {
  let calls = 0;
  await assert.rejects(
    () => requireAuthorizedProcessing(async () => {
      calls += 1;
      return { userId: 'hr-1', token: 'token' };
    }, 'true'),
    (error: unknown) => error instanceof HttpError &&
      error.status === 503 &&
      error.code === 'processing_paused'
  );
  assert.equal(calls, 1);
});

test('la compuerta ausente también bloquea el procesamiento', async () => {
  await assert.rejects(
    () => requireAuthorizedProcessing(async () => ({ userId: 'hr-1', token: 'token' }), undefined),
    (error: unknown) => error instanceof HttpError &&
      error.status === 503 &&
      error.code === 'processing_paused'
  );
});

test('un usuario autorizado continúa cuando la compuerta está inactiva', async () => {
  const auth = await requireAuthorizedProcessing(
    async () => ({ userId: 'hr-1', token: 'token' }),
    'false'
  );
  assert.deepEqual(auth, { userId: 'hr-1', token: 'token' });
});

test('cv-process autoriza antes de consultar la pausa y antes de reclamar', () => {
  const source = readFileSync(
    new URL('../../supabase/functions/cv-process/index.ts', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(source, /isProcessingPaused\(env\.CV_PROCESSING_PAUSED\)/);

  const gate = source.indexOf('requireAuthorizedProcessing(');
  const rate = source.indexOf('checkRateLimit(');
  const claim = source.indexOf('processCvDocument(documentId');
  assert.ok(gate >= 0);
  assert.ok(rate > gate);
  assert.ok(claim > gate);

  const guard = readFileSync(
    new URL('../../supabase/functions/_shared/cv/guard.ts', import.meta.url),
    'utf8'
  );
  const authorize = guard.indexOf('const auth = await authorize()');
  const paused = guard.indexOf('isProcessingPaused(paused)');
  assert.ok(authorize >= 0);
  assert.ok(paused > authorize);
});
