/* Núcleo de la interfaz de Resumir CVs.
   Funciones puras compartidas por la vista y por las pruebas de Node.
   No toca Supabase ni el DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CvCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MAX_BATCH = 15;
  var MAX_BYTES = 10 * 1024 * 1024;
  var MAX_ATTEMPTS = 10;
  var MIME_PDF = 'application/pdf';
  var MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  var MIME_BY_EXT = { pdf: MIME_PDF, docx: MIME_DOCX };
  var FALLBACK = 'No especificado';

  var STATUS_LABELS = {
    pending: 'Pendiente',
    processing: 'Procesando',
    completed: 'Completado',
    error: 'Error'
  };

  var ERROR_MESSAGES = {
    session_expired: 'Tu sesión expiró. Vuelve a iniciar sesión.',
    forbidden: 'No tienes acceso a Resumir CVs.',
    ai_disabled: 'El procesamiento con IA está desactivado. Los archivos quedan pendientes.',
    invalid_file: 'El archivo no es un PDF o DOCX válido.',
    file_too_large: 'El archivo supera el límite de 10 MB.',
    upload_failed: 'No se pudo subir el archivo.',
    download_failed: 'No se pudo descargar el documento original.',
    not_found: 'El documento ya no existe.',
    conflict: 'El documento ya se está procesando o alcanzó el máximo de intentos.',
    rate_limited: 'Demasiadas solicitudes. Espera un momento.',
    function_unavailable: 'La función de Resumir CVs no está disponible todavía.',
    network_error: 'No se pudo conectar. Revisa tu conexión.',
    invalid_response: 'El servidor devolvió una respuesta inesperada.',
    too_many: 'Puedes seleccionar hasta 15 archivos.',
    duplicate: 'Ese archivo ya está en la lista.',
    empty: 'El archivo está vacío.',
    format: 'Solo se admiten archivos PDF y DOCX.',
    not_ready: 'La función todavía no está lista.',
    invalid_request: 'La solicitud no es válida.',
    request_failed: 'No se pudo completar la solicitud.',
    ai_config: 'La configuración de IA no es válida.',
    ai_incomplete: 'La IA no completó la respuesta. Intenta de nuevo.',
    ai_refusal: 'La IA rechazó procesar el documento.',
    ai_invalid_json: 'La IA devolvió un resultado ilegible.',
    schema_invalid: 'La IA devolvió un resultado incompleto.',
    summary_length: 'El resumen no cumple la extensión requerida.',
    pdf_too_many_pages: 'El PDF tiene demasiadas páginas.',
    extract_failed: 'No se pudo extraer texto del documento.',
    text_too_large: 'El documento contiene demasiado texto.',
    save_failed: 'No se pudieron guardar los resultados.',
    storage_sign_failed: 'No se pudo preparar la subida del documento.',
    storage_delete_failed: 'No se pudo eliminar el archivo del almacenamiento.',
    delete_pending: 'Eliminación pendiente. Vuelve a intentarlo cuando termine el plazo de seguridad.',
    delete_pending_upload: 'Eliminación pendiente hasta que caduque la URL de subida.',
    internal: 'Ocurrió un error interno. Intenta de nuevo.',
    unknown: 'Ocurrió un error inesperado.'
  };

  function canAccessCv(user) {
    if (!user || user.active === false) return false;
    if (user.department !== 'hr') return false;
    if (user.role !== 'admin' && user.role !== 'member') return false;
    if (user.role === 'admin' && user.isSuperAdmin === true) return false;
    return true;
  }

  function extensionOf(name) {
    var match = /\.([A-Za-z0-9]+)$/.exec(String(name || '').trim());
    return match ? match[1].toLowerCase() : '';
  }

  function fileKey(file) {
    return String(file && file.name || '') + '|' + String(file && file.size || 0);
  }

  function validateCvFile(file) {
    if (!file || typeof file !== 'object') {
      return { ok: false, code: 'format', message: ERROR_MESSAGES.format };
    }

    var name = String(file.name || '').trim();
    if (name.length < 5 || name.length > 255) {
      return { ok: false, code: 'format', message: ERROR_MESSAGES.format };
    }
    if (/[\u0000-\u001f\u007f]/.test(name) || name.indexOf('/') !== -1 || name.indexOf('\\') !== -1 || name.indexOf('..') !== -1) {
      return { ok: false, code: 'format', message: ERROR_MESSAGES.format };
    }

    var ext = extensionOf(name);
    var mimeType = MIME_BY_EXT[ext];
    if (!mimeType) {
      return { ok: false, code: 'format', message: ERROR_MESSAGES.format };
    }

    var size = Number(file.size);
    if (!Number.isFinite(size) || !Number.isInteger(size) || size < 1) {
      return { ok: false, code: 'empty', message: ERROR_MESSAGES.empty };
    }
    if (size > MAX_BYTES) {
      return { ok: false, code: 'file_too_large', message: ERROR_MESSAGES.file_too_large };
    }

    return {
      ok: true,
      meta: { name: name, size: size, ext: ext, mimeType: mimeType }
    };
  }

  function validateCvSelection(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var accepted = [];
    var rejected = [];
    var seen = {};

    files.forEach(function (file) {
      var key = fileKey(file);
      if (seen[key]) {
        rejected.push({
          name: String(file && file.name || ''),
          code: 'duplicate',
          message: ERROR_MESSAGES.duplicate
        });
        return;
      }

      if (accepted.length >= MAX_BATCH) {
        rejected.push({
          name: String(file && file.name || ''),
          code: 'too_many',
          message: ERROR_MESSAGES.too_many
        });
        return;
      }

      var result = validateCvFile(file);
      if (!result.ok) {
        rejected.push({
          name: String(file && file.name || ''),
          code: result.code,
          message: result.message
        });
        return;
      }

      seen[key] = true;
      accepted.push({ file: file, meta: result.meta });
    });

    return {
      ok: accepted.length > 0,
      accepted: accepted,
      rejected: rejected,
      error: rejected.length ? rejected[0].message : ''
    };
  }

  function buildCreatePayload(accepted) {
    return {
      files: (accepted || []).map(function (item) {
        return {
          name: item.meta.name,
          mimeType: item.meta.mimeType,
          size: item.meta.size
        };
      })
    };
  }

  function statusLabel(status) {
    return STATUS_LABELS[status] || 'Desconocido';
  }

  function statusClass(status) {
    return STATUS_LABELS[status] ? 'is-' + status : 'is-unknown';
  }

  function isDeletePending(errorCode) {
    var code = String(errorCode || '');
    return code === 'delete_pending' || code === 'delete_pending_upload';
  }

  function canRetryCv(doc) {
    if (!doc) return false;
    if (isDeletePending(doc.errorCode)) return false;
    var attempts = Number(doc.attempts) || 0;
    return (doc.status === 'pending' || doc.status === 'error') && attempts < MAX_ATTEMPTS;
  }

  function errorMessage(code) {
    return ERROR_MESSAGES[code] || ERROR_MESSAGES.unknown;
  }

  function normalizeCvError(error) {
    var code = error && error.code;
    if (code && ERROR_MESSAGES[code]) {
      return { code: code, message: ERROR_MESSAGES[code] };
    }

    var status = Number(error && error.status) || 0;
    if (status === 401) return { code: 'session_expired', message: ERROR_MESSAGES.session_expired };
    if (status === 403) return { code: 'forbidden', message: ERROR_MESSAGES.forbidden };
    if (status === 404) return { code: 'function_unavailable', message: ERROR_MESSAGES.function_unavailable };
    if (status === 409) return { code: 'conflict', message: ERROR_MESSAGES.conflict };
    if (status === 413) return { code: 'file_too_large', message: ERROR_MESSAGES.file_too_large };
    if (status === 422) return { code: 'invalid_file', message: ERROR_MESSAGES.invalid_file };
    if (status === 429) return { code: 'rate_limited', message: ERROR_MESSAGES.rate_limited };
    if (status === 503) return { code: 'ai_disabled', message: ERROR_MESSAGES.ai_disabled };

    var message = String(error && (error.message || error.error_description || '') || '');
    if (/failed to fetch|networkerror|network error/i.test(message)) {
      return { code: 'network_error', message: ERROR_MESSAGES.network_error };
    }

    return { code: 'unknown', message: ERROR_MESSAGES.unknown };
  }

  function isSessionExpired(error) {
    return normalizeCvError(error).code === 'session_expired';
  }

  function isSafeDownloadUrl(value) {
    try {
      var parsed = new URL(String(value));
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return true;
      if (parsed.protocol === 'http:' && !parsed.username && !parsed.password &&
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  function displayText(value) {
    if (Array.isArray(value)) {
      var items = value
        .map(function (item) { return displayText(item); })
        .filter(function (item) { return item && item !== FALLBACK; });
      return items.length ? items.join(', ') : FALLBACK;
    }
    if (value === null || value === undefined) return FALLBACK;
    var text = String(value).trim();
    if (!text || text.toLowerCase() === FALLBACK.toLowerCase()) return FALLBACK;
    return text;
  }

  function displayList(value) {
    if (!Array.isArray(value)) {
      var one = displayText(value);
      return one === FALLBACK ? [] : [one];
    }
    return value
      .map(function (item) { return String(item === null || item === undefined ? '' : item).trim(); })
      .filter(Boolean);
  }

  function summaryParagraphs(summary) {
    var text = String(summary || '').trim();
    if (!text) return [FALLBACK];
    var paragraphs = text.split(/\n\s*\n/).map(function (part) { return part.trim(); }).filter(Boolean);
    if (paragraphs.length === 1 && /\n/.test(paragraphs[0])) {
      paragraphs = paragraphs[0].split(/\n+/).map(function (part) { return part.trim(); }).filter(Boolean);
    }
    return paragraphs.length ? paragraphs : [FALLBACK];
  }

  function sortCvDocuments(documents) {
    return (documents || []).slice().sort(function (a, b) {
      var left = String((a && (a.createdAt || a.created_at)) || '');
      var right = String((b && (b.createdAt || b.created_at)) || '');
      return right.localeCompare(left);
    });
  }

  function fileSizeLabel(bytes) {
    var size = Number(bytes) || 0;
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
    return (size / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
  }

  function resultTitle(doc) {
    if (!doc) return FALLBACK;
    var name = doc.candidateName || doc.candidate_name || '';
    if (name && String(name).trim().toLowerCase() !== FALLBACK.toLowerCase()) {
      return displayText(name);
    }
    return displayText(doc.fileName || doc.original_file_name);
  }

  function cvBatchNotice(processedCount, failed) {
    var count = Number(processedCount) || 0;
    if (failed) {
      return {
        message: 'Lote terminado con incidencias. Revisa el estado de cada archivo.',
        type: 'error'
      };
    }
    if (count === 1) {
      return { message: 'CV procesado. Revisa Resultados.', type: 'success' };
    }
    if (count > 1) {
      return { message: 'Lote procesado. Revisa Resultados.', type: 'success' };
    }
    return {
      message: 'No se procesó ningún CV. Revisa el estado de cada archivo.',
      type: 'info'
    };
  }

  function cvNoticeDuration(type) {
    return type === 'error' ? 8000 : 5000;
  }

  function isCvResultExpanded(expanded, id) {
    return !!(expanded && id && expanded[id]);
  }

  function setCvResultExpanded(expanded, id, value) {
    var next = {};
    Object.keys(expanded || {}).forEach(function (key) {
      if (expanded[key]) next[key] = true;
    });
    if (!id) return next;
    if (value) next[id] = true;
    else delete next[id];
    return next;
  }

  function toggleCvResultExpanded(expanded, id) {
    return setCvResultExpanded(expanded, id, !isCvResultExpanded(expanded, id));
  }

  function cvResultRole(doc) {
    var first = doc && Array.isArray(doc.experience) ? doc.experience[0] : null;
    if (!first) return '';
    var position = displayText(first.position);
    var company = displayText(first.company);
    var parts = [];
    if (position !== FALLBACK) parts.push(position);
    if (company !== FALLBACK) parts.push(company);
    return parts.join(' · ');
  }

  return {
    MAX_BATCH: MAX_BATCH,
    MAX_BYTES: MAX_BYTES,
    MAX_ATTEMPTS: MAX_ATTEMPTS,
    MIME_PDF: MIME_PDF,
    MIME_DOCX: MIME_DOCX,
    FALLBACK: FALLBACK,
    canAccessCv: canAccessCv,
    validateCvFile: validateCvFile,
    validateCvSelection: validateCvSelection,
    buildCreatePayload: buildCreatePayload,
    statusLabel: statusLabel,
    statusClass: statusClass,
    isDeletePending: isDeletePending,
    canRetryCv: canRetryCv,
    errorMessage: errorMessage,
    normalizeCvError: normalizeCvError,
    isSessionExpired: isSessionExpired,
    isSafeDownloadUrl: isSafeDownloadUrl,
    displayText: displayText,
    displayList: displayList,
    summaryParagraphs: summaryParagraphs,
    sortCvDocuments: sortCvDocuments,
    fileSizeLabel: fileSizeLabel,
    resultTitle: resultTitle,
    cvBatchNotice: cvBatchNotice,
    cvNoticeDuration: cvNoticeDuration,
    isCvResultExpanded: isCvResultExpanded,
    setCvResultExpanded: setCvResultExpanded,
    toggleCvResultExpanded: toggleCvResultExpanded,
    cvResultRole: cvResultRole
  };
});
