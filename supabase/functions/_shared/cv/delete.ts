/* Orquestación pura de cv-delete. La ruta siempre procede de PostgreSQL. */

import { STALE_PROCESSING_MS } from './constants.ts';

export interface DeletableDocument {
  id: string;
  storagePath: string;
  status: string;
  updatedAt: string;
}

export interface DeleteDeps {
  findVisible(id: string): Promise<DeletableDocument | null>;
  removeObject(path: string): Promise<{ ok: boolean; notFound?: boolean }>;
  deleteRow(id: string): Promise<{ ok: boolean }>;
}

export type DeleteOutcome =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'conflict' }
  | { status: 'storage_error' }
  | { status: 'db_error' };

function isStale(updatedAt: string): boolean {
  const updated = Date.parse(updatedAt);
  if (!Number.isFinite(updated)) return false;
  return Date.now() - updated > STALE_PROCESSING_MS;
}

export async function deleteCvDocument(
  documentId: string,
  deps: DeleteDeps
): Promise<DeleteOutcome> {
  const doc = await deps.findVisible(documentId);
  if (!doc) return { status: 'not_found' };

  // No se borra mientras otro proceso lo está usando, salvo que el
  // procesamiento esté obsoleto y ya no pueda completarse.
  if (doc.status === 'processing' && !isStale(doc.updatedAt)) {
    return { status: 'conflict' };
  }

  const removed = await deps.removeObject(doc.storagePath);
  if (!removed.ok && !removed.notFound) {
    // No se toca la fila: el objeto sigue existiendo y el reintento es seguro.
    return { status: 'storage_error' };
  }

  const deleted = await deps.deleteRow(doc.id);
  if (!deleted.ok) return { status: 'db_error' };

  return { status: 'deleted' };
}
