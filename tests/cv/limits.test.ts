import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { checkRateLimit, resetRateLimits } from '../../supabase/functions/_shared/limits.ts';
import { isProcessingPaused } from '../../supabase/functions/_shared/cv/constants.ts';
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

test('la compuerta de procesamiento solo se activa con true', () => {
  assert.equal(isProcessingPaused('true'), true);
  assert.equal(isProcessingPaused(' TRUE '), true);
  assert.equal(isProcessingPaused('false'), false);
  assert.equal(isProcessingPaused('1'), false);
  assert.equal(isProcessingPaused(undefined), false);
});

test('cv-process comprueba la compuerta antes de reclamar', () => {
  const source = readFileSync(
    new URL('../../supabase/functions/cv-process/index.ts', import.meta.url),
    'utf8'
  );
  const gate = source.indexOf('isProcessingPaused(env.CV_PROCESSING_PAUSED)');
  const claim = source.indexOf('processCvDocument(documentId');
  assert.ok(gate >= 0);
  assert.ok(claim > gate);
});
