/* Orquestación pura de cv-delete.

   Protocolo seguro frente a un worker antiguo y una URL de subida viva:
   1. Toda eliminación se serializa con una actualización condicional por
      estado e intento. Si otro proceso reclamó el documento antes, la marca
      pierde y se devuelve conflicto: nunca se borra el objeto de un CV que
      acaba de pasar a otro intento.
   2. Si el documento está en `processing`, se marca `error` + `delete_pending`.
      Esa tumba invalida el token del worker y hace fallar su autorización
      atómica antes de llamar a la IA; la purga espera DELETE_GRACE_MS, superior
      a la vida máxima de una Edge Function.
   3. Si el documento está en `pending`, pudo recibir una URL de subida firmada
      válida 2 h. Se marca `error` + `delete_pending_upload` y no se purga hasta
      `created_at + SIGNED_UPLOAD_SECONDS + UPLOAD_URL_ISSUE_MARGIN_MS`. El
      margen cubre el tiempo entre el INSERT y la emisión de la URL.
   4. En estados sin worker ni subida en curso (`completed`, `error`) la marca
      también es condicional y la purga puede hacerse en la misma llamada.
   5. Storage se elimina antes que la fila; un fallo parcial deja la tumba para
      poder reintentar sin reabrir la carrera.
*/

import {
  DELETE_GRACE_MS,
  DELETE_PENDING,
  DELETE_PENDING_UPLOAD,
  SIGNED_UPLOAD_SECONDS,
  UPLOAD_URL_ISSUE_MARGIN_MS,
  isDeletePendingCode,
  isPendingUploadCode
} from './constants.ts';

export interface DeletableDocument {
  id: string;
  storagePath: string;
  status: string;
  attempts: number;
  attemptId: string;
  createdAt: string;
  updatedAt: string;
  errorCode: string;
}

export interface DeleteDeps {
  findVisible(id: string): Promise<DeletableDocument | null>;
  markDeleting(
    id: string,
    expectedStatus: string,
    expectedAttempts: number,
    expectedAttemptId: string,
    tombstoneCode: string
  ): Promise<boolean>;
  removeObject(path: string): Promise<{ ok: boolean; notFound?: boolean }>;
  deleteRow(id: string): Promise<{ ok: boolean }>;
  purgeConversation?(id: string): Promise<{ ok: boolean }>;
  now(): number;
}

export type DeleteOutcome =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'conflict' }
  | { status: 'pending'; retryAfter: number }
  | { status: 'storage_error' }
  | { status: 'db_error' };

function parsedTime(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Cota superior de la caducidad de la URL de subida emitida para la fila.
 *  Si `created_at` no es válido, se usa `fallbackNow` para no acortar la espera. */
function uploadExpiresAt(doc: DeletableDocument, fallbackNow: number): number {
  const created = parsedTime(doc.createdAt);
  return (created ?? fallbackNow) +
    SIGNED_UPLOAD_SECONDS * 1000 +
    UPLOAD_URL_ISSUE_MARGIN_MS;
}

function purgeAtFor(
  doc: DeletableDocument,
  tombstoneCode: string,
  fallbackNow: number
): number {
  if (isPendingUploadCode(tombstoneCode)) {
    const created = parsedTime(doc.createdAt);
    const marked = parsedTime(doc.updatedAt);
    return (created ?? marked ?? fallbackNow) +
      SIGNED_UPLOAD_SECONDS * 1000 +
      UPLOAD_URL_ISSUE_MARGIN_MS;
  }

  const marked = parsedTime(doc.updatedAt);
  return (marked ?? fallbackNow) + DELETE_GRACE_MS;
}

function pendingOutcome(purgeAt: number, now: number): DeleteOutcome {
  return {
    status: 'pending',
    retryAfter: Math.max(1, Math.ceil((purgeAt - now) / 1000))
  };
}

async function markTombstone(
  doc: DeletableDocument,
  deps: DeleteDeps,
  tombstoneCode: string
): Promise<'ok' | 'conflict' | 'db_error'> {
  let marked: boolean;
  try {
    marked = await deps.markDeleting(
      doc.id,
      doc.status,
      doc.attempts,
      doc.attemptId,
      tombstoneCode
    );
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

  if (deps.purgeConversation) {
    let purged: { ok: boolean };
    try {
      purged = await deps.purgeConversation(doc.id);
    } catch {
      return { status: 'db_error' };
    }
    if (!purged.ok) return { status: 'db_error' };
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
  deps: DeleteDeps,
  tombstoneCode: string
): Promise<DeleteOutcome> {
  const marked = await markTombstone(doc, deps, tombstoneCode);
  if (marked !== 'ok') return { status: marked };
  return purge(doc, deps);
}

async function markAndWait(
  doc: DeletableDocument,
  deps: DeleteDeps,
  tombstoneCode: string,
  purgeAt: number,
  now: number
): Promise<DeleteOutcome> {
  const marked = await markTombstone(doc, deps, tombstoneCode);
  if (marked !== 'ok') return { status: marked };
  if (now < purgeAt) return pendingOutcome(purgeAt, now);
  return purge(doc, deps);
}

export async function deleteCvDocument(
  documentId: string,
  deps: DeleteDeps
): Promise<DeleteOutcome> {
  const doc = await deps.findVisible(documentId);
  if (!doc) return { status: 'not_found' };

  const now = deps.now();
  const tombstoneCode = String(doc.errorCode || '');

  if (isDeletePendingCode(tombstoneCode)) {
    const purgeAt = purgeAtFor(doc, tombstoneCode, now);
    if (now < purgeAt) return pendingOutcome(purgeAt, now);
    return purge(doc, deps);
  }

  if (doc.status === 'pending') {
    // La fila pudo recibir una URL de subida firmada. La purga no puede ser
    // anterior a la caducidad de esa URL más el margen de emisión.
    const purgeAt = uploadExpiresAt(doc, now);
    return markAndWait(doc, deps, DELETE_PENDING_UPLOAD, purgeAt, now);
  }

  if (doc.status === 'processing') {
    // Puede haber un worker entre la descarga y la llamada a IA.
    const purgeAt = now + DELETE_GRACE_MS;
    return markAndWait(doc, deps, DELETE_PENDING, purgeAt, now);
  }

  if (doc.status === 'completed' || doc.status === 'error') {
    // No hay una llamada a IA ni una subida en curso.
    return markAndPurge(doc, deps, DELETE_PENDING);
  }

  // Un estado desconocido se trata como potencialmente activo y se mantiene
  // hasta que también haya caducado cualquier URL de subida.
  const purgeAt = uploadExpiresAt(doc, now);
  return markAndWait(doc, deps, DELETE_PENDING_UPLOAD, purgeAt, now);
}
