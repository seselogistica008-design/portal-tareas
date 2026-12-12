import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkRateLimit, resetRateLimits } from '../../supabase/functions/_shared/limits.ts';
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
