/* Orquestación pura de cv-download. */

import { SIGNED_DOWNLOAD_SECONDS, isDeletePendingCode } from './constants.ts';

export interface DownloadableDocument {
  id: string;
  storagePath: string;
  errorCode?: string;
}

export interface DownloadDeps {
  findVisible(id: string): Promise<DownloadableDocument | null>;
  sign(path: string, expiresIn: number): Promise<string>;
}

export type DownloadOutcome =
  | { status: 'ok'; url: string; expiresIn: number }
  | { status: 'not_found' }
  | { status: 'sign_error' };

export async function createCvDownload(
  documentId: string,
  deps: DownloadDeps
): Promise<DownloadOutcome> {
  const doc = await deps.findVisible(documentId);
  if (!doc) return { status: 'not_found' };

  // Una tumba de eliminación ya no debe firmar URLs de descarga aunque el
  // objeto siga existiendo durante el plazo de seguridad.
  if (isDeletePendingCode(String(doc.errorCode || ''))) {
    return { status: 'not_found' };
  }

  let url: string;
  try {
    url = await deps.sign(doc.storagePath, SIGNED_DOWNLOAD_SECONDS);
  } catch {
    return { status: 'sign_error' };
  }

  if (!url) return { status: 'sign_error' };

  return { status: 'ok', url, expiresIn: SIGNED_DOWNLOAD_SECONDS };
}
