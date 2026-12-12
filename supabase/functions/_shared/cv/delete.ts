/* Orquestación pura de cv-delete.

   Protocolo seguro frente a un worker antiguo:
   1. Toda eliminación se serializa con una actualización condicional por
      estado e intento. Si otro proceso reclamó el documento antes, la marca
      pierde y se devuelve conflicto: nunca se borra el objeto de un CV que
      acaba de pasar a otro intento.
   2. Si el documento pudo tener un worker vivo (`processing`) o una subida en
      curso (`pending`), no se borra de inmediato: se marca `error` +
      `delete_pending`. Esa tumba invalida el token del worker y hace fallar su
      autorización atómica antes de llamar a la IA.
   3. La purga física (Storage + fila) espera DELETE_GRACE_MS, mayor que la
      vida máxima de una Edge Function, para que cualquier worker anterior
      haya muerto y para que una subida en curso pueda terminar y ser borrada.
      Hasta entonces la eliminación está pendiente, no aceptada.
   4. En estados sin worker ni subida en curso (`completed`, `error`) la marca
      también es condicional y la purga puede hacerse en la misma llamada. Así
      se evita la carrera con un reclamo nuevo.
   5. Storage se elimina antes que la fila; un fallo parcial deja la tumba para
      poder reintentar sin reabrir la carrera.
*/

import { DELETE_GRACE_MS } from './constants.ts';

export interface DeletableDocument {
  id: string;
  storagePath: string;
  status: string;
  attempts: number;
  updatedAt: string;
  errorCode: string;
}

export interface DeleteDeps {
  findVisible(id: string): Promise<DeletableDocument | null>;
  markDeleting(id: string, expectedStatus: string, expectedAttempts: number): Promise<boolean>;
  removeObject(path: string): Promise<{ ok: boolean; notFound?: boolean }>;
  deleteRow(id: string): Promise<{ ok: boolean }>;
  now(): number;
}

export type DeleteOutcome =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'conflict' }
  | { status: 'pending'; retryAfter: number }
  | { status: 'storage_error' }
  | { status: 'db_error' };

function ageOf(updatedAt: string, now: number): number {
  const updated = Date.parse(updatedAt);
  if (!Number.isFinite(updated)) return 0;
  return Math.max(0, now - updated);
}

async function markTombstone(
  doc: DeletableDocument,
  deps: DeleteDeps
): Promise<'ok' | 'conflict' | 'db_error'> {
  let marked: boolean;
  try {
    marked = await deps.markDeleting(doc.id, doc.status, doc.attempts);
  } catch {
    return 'db_error';
  }
  return marked ? 'ok' : 'conflict';
}

async function purge(doc: DeletableDocument, deps: DeleteDeps): Promise<DeleteOutcome> {
  let removed: { ok: boolean; notFound?: boolean };
  try {
    removed = await deps.removeObject(doc.storagePath);
  } catch {
    return { status: 'storage_error' };
  }
  if (!removed.ok && !removed.notFound) {
    // La fila se conserva para poder reintentar; el objeto sigue existiendo.
    return { status: 'storage_error' };
  }

  let deleted: { ok: boolean };
  try {
    deleted = await deps.deleteRow(doc.id);
  } catch {
    return { status: 'db_error' };
  }
  if (!deleted.ok) return { status: 'db_error' };

  return { status: 'deleted' };
}

async function markAndPurge(
  doc: DeletableDocument,
  deps: DeleteDeps
): Promise<DeleteOutcome> {
  const marked = await markTombstone(doc, deps);
  if (marked !== 'ok') return { status: marked };
  return purge(doc, deps);
}

async function markAndWait(
  doc: DeletableDocument,
  deps: DeleteDeps
): Promise<DeleteOutcome> {
  const marked = await markTombstone(doc, deps);
  if (marked !== 'ok') return { status: marked };

  return {
    status: 'pending',
    retryAfter: Math.ceil(DELETE_GRACE_MS / 1000)
  };
}

export async function deleteCvDocument(
  documentId: string,
  deps: DeleteDeps
): Promise<DeleteOutcome> {
  const doc = await deps.findVisible(documentId);
  if (!doc) return { status: 'not_found' };

  const age = ageOf(doc.updatedAt, deps.now());

  if (String(doc.errorCode || '') === 'delete_pending') {
    if (age < DELETE_GRACE_MS) {
      return {
        status: 'pending',
        retryAfter: Math.ceil((DELETE_GRACE_MS - age) / 1000)
      };
    }
    return purge(doc, deps);
  }

  // `processing` puede tener un worker entre la descarga y la llamada a IA.
  // `pending` puede tener una subida en curso con una URL firmada que no se
  // puede revocar; se espera la gracia para que termine y se borre su objeto.
  const mayHaveInFlightWrite = doc.status === 'processing' || doc.status === 'pending';

  if (mayHaveInFlightWrite) return markAndWait(doc, deps);

  // `completed` y `error` no tienen una llamada a IA ni una subida en curso.
  // La marca condicional impide que un reclamo nuevo gane la carrera entre la
  // lectura y el borrado del objeto. Un estado desconocido se trata como
  // potencialmente activo y espera la gracia.
  if (doc.status === 'completed' || doc.status === 'error') {
    return markAndPurge(doc, deps);
  }
  return markAndWait(doc, deps);
}
