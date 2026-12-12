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
export const PROMPT_VERSION = 'cv-v1';

export const MIME_PDF = 'application/pdf';
export const MIME_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const STORAGE_PATH_RE =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|docx)$/;
