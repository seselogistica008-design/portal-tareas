/* Constantes compartidas de Resumir CVs. Los valores deben coincidir con las
   restricciones de la sección 13 de supabase/schema.sql. */

export const BUCKET = 'hr-cvs';
export const MAX_BATCH = 15;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTEMPTS = 10;
export const MAX_TEXT_CHARS = 100_000;
export const MAX_PDF_PAGES = 20;
export const MAX_DOCX_XML_BYTES = 5 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 512;
export const MAX_ZIP_TOTAL_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_IMAGE_BYTES = 16 * 1024 * 1024;
export const SIGNED_DOWNLOAD_SECONDS = 60;
// Supabase Storage fija la validez de las URLs de subida en 2 horas.
export const SIGNED_UPLOAD_SECONDS = 7200;
export const STALE_PROCESSING_MS = 15 * 60 * 1000;
// Una eliminación sobre un documento que pudo tener un worker vivo se convierte
// primero en una tumba "delete_pending". La purga física espera este plazo,
// superior al máximo de ejecución de una Edge Function (400 s en planes de
// pago), para que ningún worker anterior siga vivo cuando la fila desaparezca.
export const DELETE_GRACE_MS = 10 * 60 * 1000;

// Tumbas de eliminación. Se distinguen para no retrasar un worker más de lo
// necesario, pero mantener la fila y el objeto hasta que una posible URL de
// subida firmada haya caducado.
export const DELETE_PENDING = 'delete_pending';
export const DELETE_PENDING_UPLOAD = 'delete_pending_upload';

// Las URLs se emiten después del INSERT de la fila. Este margen cubre el tiempo
// máximo de `cv-create` (400 s), la emisión secuencial de hasta 15 URLs y el
// desfase de relojes entre PostgreSQL y Storage. Con él, `created_at +
// SIGNED_UPLOAD_SECONDS + UPLOAD_URL_ISSUE_MARGIN_MS` es una cota superior
// segura de la caducidad real de cualquier URL emitida para esa fila.
export const UPLOAD_URL_ISSUE_MARGIN_MS = 15 * 60 * 1000;

// Filtro PostgREST compartido: permite reintentar errores normales, pero no
// reclamar ni volver a marcar una tumba de eliminación.
export const NON_TOMBSTONE_FILTER =
  'error_code.is.null,error_code.neq.delete_pending,error_code.neq.delete_pending_upload';

export function isDeletePendingCode(code: string): boolean {
  return code === DELETE_PENDING || code === DELETE_PENDING_UPLOAD;
}

export function isPendingUploadCode(code: string): boolean {
  return code === DELETE_PENDING_UPLOAD;
}

/** Compuerta operativa fail-closed: solo el valor explícito `false` la
 *  desactiva. Ausente, vacía o cualquier valor inválido mantiene la pausa. */
export function isProcessingPaused(value: string | undefined): boolean {
  return String(value ?? '').trim().toLowerCase() !== 'false';
}

export const PROMPT_VERSION = 'cv-v3';
export const SUMMARY_TARGET_MIN_WORDS = 120;
export const SUMMARY_TARGET_MAX_WORDS = 160;
export const SUMMARY_HARD_MAX_WORDS = 180;

export const MIME_PDF = 'application/pdf';
export const MIME_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const STORAGE_PATH_RE =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|docx)$/;
