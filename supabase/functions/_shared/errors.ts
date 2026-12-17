/* Errores controlados de las Edge Functions de Resumir CVs.
   Nunca transportan contenido de CV ni mensajes del proveedor. */

export type CvErrorCode =
  | 'invalid_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'ai_disabled'
  | 'ai_config'
  | 'invalid_file'
  | 'file_too_large'
  | 'extract_failed'
  | 'text_too_large'
  | 'pdf_too_many_pages'
  | 'download_failed'
  | 'storage_sign_failed'
  | 'storage_delete_failed'
  | 'save_failed'
  | 'ai_request_failed'
  | 'ai_incomplete'
  | 'ai_refusal'
  | 'ai_invalid_json'
  | 'schema_invalid'
  | 'summary_length'
  | 'analysis_invalid'
  | 'analysis_too_large'
  | 'duplicate_file'
  | 'processing_paused'
  | 'replacement_conflict'
  | 'replacement_failed'
  | 'replacement_unavailable'
  | 'provider_unsupported'
  | 'chat_read_only'
  | 'chat_unavailable'
  | 'invalid_special_image'
  | 'internal';

export class HttpError extends Error {
  status: number;
  code: CvErrorCode;

  constructor(status: number, code: CvErrorCode, message?: string) {
    super(message || code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export class AiError extends Error {
  code: CvErrorCode;

  constructor(code: CvErrorCode, message?: string) {
    super(message || code);
    this.name = 'AiError';
    this.code = code;
  }
}

export class ExtractError extends Error {
  code: CvErrorCode;

  constructor(code: CvErrorCode, message?: string) {
    super(message || code);
    this.name = 'ExtractError';
    this.code = code;
  }
}

export function isAiError(error: unknown): error is AiError {
  return error instanceof AiError;
}

export function isExtractError(error: unknown): error is ExtractError {
  return error instanceof ExtractError;
}
