/* Orden de la compuerta operativa de cv-process.
   La autenticación debe resolverse primero: un usuario no autenticado o sin
   permiso no puede inferir el estado de CV_PROCESSING_PAUSED. La pausa se
   comprueba antes de reclamar o modificar cualquier documento. */

import { HttpError } from '../errors.ts';
import { isProcessingPaused } from './constants.ts';

export async function requireAuthorizedProcessing<T>(
  authorize: () => Promise<T>,
  paused: string | undefined
): Promise<T> {
  const auth = await authorize();
  if (isProcessingPaused(paused)) {
    throw new HttpError(503, 'processing_paused');
  }
  return auth;
}
