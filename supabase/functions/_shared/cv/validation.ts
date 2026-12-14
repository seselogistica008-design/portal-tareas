/* Validación del lote de subida. Solo se aceptan metadatos; los bytes reales
   se validan en cv-process antes de extraer texto. */

import { HttpError } from '../errors.ts';
import {
  MAX_BATCH,
  MAX_FILE_BYTES,
  MIME_DOCX,
  MIME_PDF,
  STORAGE_PATH_RE,
  UUID_RE
} from './constants.ts';

export interface FileMeta {
  name: string;
  mimeType: string;
  sizeBytes: number;
  ext: 'pdf' | 'docx';
}

export interface CvDocumentInsert {
  id: string;
  candidate_id: string;
  uploaded_by: string;
  original_file_name: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  status: 'pending';
}

export interface CvReplacementDraft {
  id: string;
  uploaded_by: string;
  original_file_name: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  status: 'pending';
}

export interface CvReplacementRequest {
  oldDocumentId: string;
  file: FileMeta;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function badRequest(): never {
  throw new HttpError(400, 'invalid_request');
}

function cleanName(raw: unknown): { name: string; ext: 'pdf' | 'docx' } {
  if (typeof raw !== 'string') badRequest();

  const name = raw.trim();
  if (name.length < 5 || name.length > 255) badRequest();
  if (/[\u0000-\u001f\u007f]/.test(name)) badRequest();
  if (name.includes('/') || name.includes('\\')) badRequest();
  if (name.includes('..')) badRequest();
  if (name.endsWith('.') || name.endsWith(' ')) badRequest();

  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  if (!match) badRequest();
  const ext = match[1].toLowerCase();
  if (ext !== 'pdf' && ext !== 'docx') badRequest();

  return { name, ext };
}

function mimeForExt(ext: 'pdf' | 'docx'): string {
  return ext === 'pdf' ? MIME_PDF : MIME_DOCX;
}

export function validateCreateBatch(input: unknown): FileMeta[] {
  if (!isRecord(input)) badRequest();
  const files = input.files;
  if (!Array.isArray(files)) badRequest();
  if (files.length < 1 || files.length > MAX_BATCH) badRequest();

  return files.map((raw) => {
    if (!isRecord(raw)) badRequest();

    const { name, ext } = cleanName(raw.name);

    if (typeof raw.mimeType !== 'string') badRequest();
    const mimeType = raw.mimeType.trim().toLowerCase();
    if (mimeType !== mimeForExt(ext)) badRequest();

    if (typeof raw.size !== 'number' || !Number.isInteger(raw.size)) badRequest();
    if (raw.size < 1 || raw.size > MAX_FILE_BYTES) badRequest();

    return { name, mimeType, sizeBytes: raw.size, ext };
  });
}

export function buildRows(
  files: FileMeta[],
  userId: string,
  uuid: () => string = () => crypto.randomUUID()
): CvDocumentInsert[] {
  return files.map((file) => {
    const id = uuid();
    const candidateId = uuid();
    const fileId = uuid();
    const path = `${id}/${fileId}.${file.ext}`;
    if (!STORAGE_PATH_RE.test(path)) {
      throw new HttpError(500, 'internal');
    }
    return {
      id,
      candidate_id: candidateId,
      uploaded_by: userId,
      original_file_name: file.name,
      storage_path: path,
      mime_type: file.mimeType,
      size_bytes: file.sizeBytes,
      status: 'pending'
    };
  });
}

/** Un reemplazo es siempre un único archivo y sobre un documento vigente. */
export function validateReplacementRequest(input: unknown): CvReplacementRequest {
  if (!isRecord(input)) badRequest();
  const oldDocumentId = input.replaceDocumentId;
  if (typeof oldDocumentId !== 'string' || !UUID_RE.test(oldDocumentId)) badRequest();

  const files = validateCreateBatch({ files: input.files });
  if (files.length !== 1) badRequest();

  return { oldDocumentId, file: files[0] };
}

export function buildReplacementDraft(
  file: FileMeta,
  userId: string,
  uuid: () => string = () => crypto.randomUUID()
): CvReplacementDraft {
  const id = uuid();
  const fileId = uuid();
  const path = `${id}/${fileId}.${file.ext}`;
  if (!STORAGE_PATH_RE.test(path)) {
    throw new HttpError(500, 'internal');
  }
  return {
    id,
    uploaded_by: userId,
    original_file_name: file.name,
    storage_path: path,
    mime_type: file.mimeType,
    size_bytes: file.sizeBytes,
    status: 'pending'
  };
}
