/* Utilidades HTTP comunes: CORS cerrado al portal, JSON sin caché y lectura
   de cuerpos con límite. PORTAL_URL debe configurarse antes del despliegue;
   si falta, CORS falla cerrado y el navegador no puede llamar a la función. */

import { HttpError } from './errors.ts';

export const MAX_JSON_BYTES = 64 * 1024;

export type CorsHeaders = Record<string, string>;

export function portalOrigin(portalUrl?: string): string {
  const value = String(portalUrl || '').trim();
  if (!value) return 'null';
  try {
    return new URL(value).origin;
  } catch {
    return 'null';
  }
}

export function corsHeaders(portalUrl?: string): CorsHeaders {
  return {
    'Access-Control-Allow-Origin': portalOrigin(portalUrl),
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin'
  };
}

export function jsonResponse(body: unknown, status: number, cors: CorsHeaders): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export function optionsResponse(cors: CorsHeaders): Response {
  return new Response(null, { status: 204, headers: cors });
}

export function errorResponse(error: unknown, cors: CorsHeaders): Response {
  if (error instanceof HttpError) {
    return jsonResponse({
      ok: false,
      error: { code: error.code, message: safeMessage(error.code) }
    }, error.status, cors);
  }

  return jsonResponse({
    ok: false,
    error: { code: 'internal', message: safeMessage('internal') }
  }, 500, cors);
}

export function safeMessage(code: string): string {
  switch (code) {
    case 'invalid_request':
      return 'La solicitud no es válida.';
    case 'unauthorized':
      return 'Tu sesión no es válida. Vuelve a iniciar sesión.';
    case 'forbidden':
      return 'No tienes acceso a esta sección.';
    case 'not_found':
      return 'El documento no existe.';
    case 'conflict':
      return 'El documento ya se está procesando o no admite más intentos.';
    case 'rate_limited':
      return 'Demasiadas solicitudes. Espera un momento.';
    case 'ai_disabled':
      return 'El procesamiento con IA está desactivado.';
    case 'processing_paused':
      return 'El procesamiento está temporalmente en pausa.';
    case 'ai_config':
      return 'La configuración del proveedor de IA no es válida.';
    case 'provider_unsupported':
      return 'El proveedor configurado no admite el análisis narrativo.';
    case 'chat_read_only':
      return 'El historial del CV es de solo lectura.';
    case 'invalid_special_image':
      return 'La fotografía no cumple el formato o los límites de seguridad. Vuelve a crear el detalle con una imagen válida.';
    case 'chat_unavailable':
      return 'No se pudo consultar el historial guardado.';
    case 'invalid_file':
      return 'El archivo no es un PDF o DOCX válido.';
    case 'file_too_large':
      return 'El archivo supera el límite permitido.';
    case 'extract_failed':
      return 'No se pudo extraer texto del documento.';
    case 'text_too_large':
      return 'El documento contiene demasiado texto para procesarlo.';
    case 'pdf_too_many_pages':
      return 'El PDF tiene demasiadas páginas.';
    case 'download_failed':
      return 'No se pudo descargar el documento.';
    case 'storage_sign_failed':
      return 'No se pudo preparar la subida del documento.';
    case 'storage_delete_failed':
      return 'No se pudo eliminar el archivo del almacenamiento.';
    case 'save_failed':
      return 'No se pudieron guardar los resultados.';
    case 'ai_request_failed':
      return 'El proveedor de IA no respondió correctamente.';
    case 'ai_incomplete':
      return 'El proveedor de IA no completó la respuesta.';
    case 'ai_refusal':
      return 'El proveedor de IA rechazó procesar el documento.';
    case 'ai_invalid_json':
      return 'El proveedor de IA devolvió un resultado ilegible.';
    case 'schema_invalid':
      return 'El proveedor de IA devolvió un resultado incompleto.';
    case 'summary_length':
      return 'El resumen generado no cumple la extensión requerida.';
    case 'replacement_conflict':
      return 'El CV ya no está disponible para reemplazo o hay otro reemplazo en curso.';
    case 'replacement_failed':
      return 'No se pudo confirmar el reemplazo del CV. Revisa el estado de los documentos antes de reintentar.';
    case 'replacement_unavailable':
      return 'El reemplazo de CVs no está disponible. Falta aplicar la migración correspondiente.';
    default:
      return 'Ocurrió un error interno.';
  }
}

export async function readJson(request: Request, maxBytes: number = MAX_JSON_BYTES): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(400, 'invalid_request');
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new HttpError(400, 'invalid_request');
  }

  if (text.length > maxBytes) throw new HttpError(400, 'invalid_request');

  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'invalid_request');
  }
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 20 ? token : null;
}
