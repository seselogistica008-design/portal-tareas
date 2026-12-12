/* Límite de solicitudes en memoria por instancia de Edge Function.

   Es una primera barrera contra ráfagas. No es distribuida: cada instancia
   tiene su propio contador. El límite real de negocio sigue siendo el lote de
   15 documentos y el máximo de 10 intentos por documento en PostgreSQL. */

import { HttpError } from './errors.ts';

const buckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): void {
  const cutoff = now - windowMs;
  const hits = (buckets.get(key) || []).filter((time) => time > cutoff);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    throw new HttpError(429, 'rate_limited');
  }
  hits.push(now);
  buckets.set(key, hits);
}

export function resetRateLimits(): void {
  buckets.clear();
}
