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
  // Debe coincidir con STALE_PROCESSING_MS de supabase/functions/_shared/cv/constants.ts.
  var STALE_PROCESSING_MS = 15 * 60 * 1000;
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
    processing_paused: 'El procesamiento de CV está pausado temporalmente. Los documentos se conservan sin cambios.',
    provider_unsupported: 'El proveedor de IA configurado no es compatible con el asistente conversacional de CV.',
    chat_disabled: 'El chat conversacional está deshabilitado. El análisis inicial del CV sigue disponible.',
    chat_not_initialized: 'Todavía no existe una conversación para este CV.',
    chat_conflict: 'La conversación recibió otro mensaje al mismo tiempo. Actualiza e inténtalo de nuevo.',
    document_processing: 'Este CV ya está siendo procesado. Espera a que termine.',
    extract_failed: 'No fue posible interpretar el documento. Comprueba que esté completo y sea legible.',
    ai_request_failed: 'El proveedor de IA no pudo completar la respuesta. El historial anterior se conserva.',
    ai_config: 'La configuración segura del proveedor de IA está incompleta.',
    ai_refusal: 'El proveedor no pudo responder a esta solicitud relacionada con el currículum.',
    chat_save_failed: 'No se pudo guardar el mensaje. El historial anterior se conserva.',
    chat_unavailable: 'No se pudo recuperar el historial de esta conversación.',
    ai_incomplete: 'La respuesta de IA quedó incompleta. Puedes volver a intentarlo.',
    ai_invalid_output: 'La respuesta no cumplió el formato esperado. Inténtalo de nuevo.',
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
    profile_forbidden: 'Solo un administrador de RH puede editar perfiles.',
    profile_not_found: 'El candidato ya no existe.',
    profile_invalid: 'Revisa los datos del perfil: hay un valor que no es válido.',
    profile_save_failed: 'No se pudieron guardar los cambios del perfil.',
    profile_unavailable: 'La edición de perfiles no está disponible. Falta aplicar la migración correspondiente.',
    storage_sign_failed: 'No se pudo preparar la subida del documento.',
    storage_delete_failed: 'No se pudo eliminar el archivo del almacenamiento.',
    delete_pending: 'Eliminación pendiente. Vuelve a intentarlo cuando termine el plazo de seguridad.',
    delete_pending_upload: 'Eliminación pendiente hasta que caduque la URL de subida.',
    analysis_too_large: 'El análisis generado es demasiado grande para guardarse. No se reintentará automáticamente.',
    duplicate_file: 'Este archivo ya fue procesado o se está procesando. No se enviará de nuevo a la IA.',
    processing_paused: 'El procesamiento de CVs está pausado temporalmente.',
    replacement_conflict: 'El CV ya no está disponible para reemplazo o hay otro reemplazo en curso.',
    replacement_failed: 'No se pudo confirmar el reemplazo del CV. Revisa el estado de los documentos antes de reintentar.',
    replacement_unavailable: 'El reemplazo de CVs no está disponible. Falta aplicar la migración correspondiente.',
    merge_forbidden: 'Solo un administrador de RH puede fusionar fichas.',
    merge_unavailable: 'La fusión de fichas no está disponible. Falta aplicar la migración correspondiente.',
    merge_preview_stale: 'La vista previa cambió. Actualiza la información antes de fusionar.',
    merge_retryable: 'La fusión coincidió con otra operación. Actualiza la vista previa e inténtalo de nuevo.',
    merge_override_decision_missing: 'Falta resolver un conflicto del perfil antes de fusionar.',
    merge_override_decision_invalid: 'La resolución de un conflicto del perfil no es válida.',
    merge_no_current_document: 'La ficha necesita un documento vigente elegible para reconciliar el perfil.',
    merge_invalid_replacement_chain: 'La cadena de reemplazos de las fichas es inconsistente.',
    merge_invalid_request: 'La solicitud de fusión no es válida.',
    merge_not_found: 'Una de las fichas ya no existe.',
    merge_conflict: 'La fusión no se puede completar en el estado actual de las fichas.',
    merge_failed: 'No se pudo completar la fusión de fichas.',
    merge_preview_failed: 'No se pudo preparar la vista previa de la fusión.',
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

  function isCvProcessingStale(doc, now) {
    if (!doc || doc.status !== 'processing') return false;
    var updated = Date.parse(String(doc.updatedAt || ''));
    if (!isFinite(updated)) return false;
    var current = typeof now === 'number' && isFinite(now) ? now : Date.now();
    return current - updated > STALE_PROCESSING_MS;
  }

  function canRetryCv(doc, now) {
    if (!doc) return false;
    if (isDeletePending(doc.errorCode)) return false;
    if (doc.errorCode === 'analysis_too_large') return false;
    var attempts = Number(doc.attempts) || 0;
    if (attempts >= MAX_ATTEMPTS) return false;
    if (doc.status === 'pending' || doc.status === 'error') return true;
    if (doc.status === 'processing') return isCvProcessingStale(doc, now);
    return false;
  }

  function hasActiveCvReplacement(documents, candidateId, excludeId) {
    if (!candidateId) return false;
    return (documents || []).some(function (doc) {
      if (!doc || doc.candidateId !== candidateId) return false;
      if (excludeId && doc.id === excludeId) return false;
      if (!doc.replacesDocumentId) return false;
      if (isDeletePending(doc.errorCode)) return false;
      return doc.status === 'pending' || doc.status === 'processing';
    });
  }

  function canReplaceCv(doc, documents, candidate) {
    if (isMergedCvCandidate(candidate)) return false;
    if (!doc || !doc.candidateId || doc.isCurrent !== true) return false;
    if (doc.status !== 'completed' && doc.status !== 'error') return false;
    if (isDeletePending(doc.errorCode)) return false;
    return !hasActiveCvReplacement(documents, doc.candidateId, doc.id);
  }

  function cvDocumentLabel(doc) {
    if (!doc) return '';
    if (doc.isCurrent === true && isDeletePending(doc.errorCode)) return 'Eliminación pendiente';
    if (doc.isCurrent === true) return 'CV vigente';
    if (!isDeletePending(doc.errorCode) && doc.replacesDocumentId &&
        (doc.status === 'pending' || doc.status === 'processing')) {
      return doc.status === 'processing' ? 'Reemplazo en proceso' : 'Reemplazo pendiente';
    }
    if (doc.errorCode === 'delete_pending_upload') return 'Reemplazo pendiente de limpieza';
    if (isDeletePending(doc.errorCode)) return 'Archivo anterior pendiente de eliminación';
    if (doc.replacesDocumentId) return 'Reemplazo rechazado';
    return 'Documento no vigente';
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
    var profile = normalizeProfile(doc);
    if (profile.available && profile.candidate.full_name) {
      return displayText(profile.candidate.full_name);
    }
    if (profile.available && isPlainObject(doc.profileOverrides) &&
        hasOwn(doc.profileOverrides, 'candidate.full_name')) {
      return displayText(doc.fileName || doc.original_file_name);
    }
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
    var profile = normalizeProfile(doc);
    if (profile.available) {
      var firstProfile = profile.experience[0];
      if (firstProfile) {
        var profileParts = [];
        if (firstProfile.position) profileParts.push(firstProfile.position);
        if (firstProfile.company) profileParts.push(firstProfile.company);
        return profileParts.join(' · ');
      }
      return '';
    }
    var first = doc && Array.isArray(doc.experience) ? doc.experience[0] : null;
    if (!first) return '';
    var position = displayText(first.position);
    var company = displayText(first.company);
    var parts = [];
    if (position !== FALLBACK) parts.push(position);
    if (company !== FALLBACK) parts.push(company);
    return parts.join(' · ');
  }

  var ANALYSIS_SCHEMA_VERSION = 'cv-analysis-v1';
  var ANALYSIS_STATUS_LABELS = {
    ok: 'Análisis correcto',
    partial: 'Análisis parcial'
  };
  var ANALYSIS_SUMMARY_STATUS_LABELS = {
    ok: 'Resumen completo',
    partial: 'Resumen parcial',
    insufficient: 'Resumen insuficiente'
  };
  var SUMMARY_SECTION_LABELS = {
    experience: 'Experiencia',
    education: 'Formación',
    skills: 'Habilidades',
    certifications: 'Certificaciones y cursos',
    languages: 'Idiomas',
    additional: 'Información adicional'
  };
  var PROFESSIONAL_SUMMARY_SECTION_LABELS = {
    profile: 'Perfil profesional',
    experience: 'Experiencia laboral',
    education: 'Formación académica',
    skills: 'Habilidades',
    certifications_languages: 'Certificaciones e idiomas',
    additional: 'Información adicional',
    missing_information: 'Información faltante o por verificar'
  };
  var PROFESSIONAL_SUMMARY_SECTION_ORDER = [
    'profile',
    'experience',
    'education',
    'skills',
    'certifications_languages',
    'additional',
    'missing_information'
  ];
  var FACT_CATEGORY_LABELS = {
    identity: 'Identidad',
    experience: 'Experiencia laboral',
    education: 'Educación',
    skill: 'Habilidades',
    certification: 'Certificaciones',
    course: 'Cursos',
    language: 'Idiomas',
    additional: 'Información adicional'
  };
  var FACT_CATEGORY_ORDER = ['identity', 'experience', 'education', 'skill', 'certification', 'course', 'language', 'additional'];
  var FACT_FIELD_LABELS = {
    full_name: 'Nombre completo',
    email: 'Correo',
    phone: 'Teléfono',
    location: 'Ubicación',
    company: 'Empresa',
    position: 'Puesto',
    period: 'Periodo',
    responsibility: 'Responsabilidad',
    activity: 'Actividad',
    tool: 'Herramienta',
    achievement: 'Logro',
    institution: 'Institución',
    program: 'Programa',
    level: 'Nivel',
    name: 'Nombre',
    issuer: 'Emisor',
    technical: 'Conocimiento técnico',
    administrative: 'Habilidad administrativa',
    operational: 'Conocimiento operativo',
    other: 'Otro',
    availability: 'Disponibilidad',
    mobility: 'Movilidad',
    driver_license: 'Licencia de conducir',
    salary_expectation: 'Expectativa salarial',
    note: 'Nota'
  };
  var FACT_STATUS_LABELS = { explicit: 'Explícito', ambiguous: 'Ambiguo' };
  var FACT_VALIDITY_LABELS = {
    valid: 'Válido',
    ambiguous: 'Ambiguo',
    invalid: 'Rechazado',
    not_summarizable: 'Excluido del resumen'
  };
  var UNIT_KIND_LABELS = {
    profile: 'Perfil',
    experience: 'Experiencia',
    education: 'Formación',
    skills: 'Habilidades',
    certifications: 'Certificaciones y cursos',
    languages: 'Idiomas',
    additional: 'Información adicional',
    unknown: 'Sin clasificar'
  };
  var UNIT_RELIABILITY_LABELS = {
    reliable: 'Confiable',
    heuristic: 'Heurística',
    unreliable: 'No confiable'
  };
  var SEVERITY_LABELS = { info: 'Informativa', warning: 'Advertencia', error: 'Error' };
  var CONTRADICTION_LABELS = {
    period_invalid: 'Periodo imposible',
    period_conflict: 'Periodos incompatibles',
    period_overlap: 'Periodos superpuestos',
    incomplete_period: 'Periodo incompleto',
    field_conflict: 'Conflicto de campo',
    position_variation: 'Variación de puesto',
    identity_conflict: 'Posible identidad incompatible',
    duplicate_value: 'Valor duplicado'
  };
  var CONTRADICTION_EXPLANATIONS = {
    period_invalid: 'El periodo tiene un rango imposible o incoherente.',
    period_conflict: 'Hay periodos distintos para una misma unidad documental.',
    period_overlap: 'Dos periodos se superponen entre unidades distintas; puede ser simultaneidad legítima.',
    incomplete_period: 'El periodo no tiene inicio o cierre suficiente; no se completó automáticamente.',
    field_conflict: 'Hay valores distintos para el mismo campo dentro de una unidad.',
    position_variation: 'Hay varios puestos en una misma unidad; puede ser un cambio legítimo.',
    identity_conflict: 'Hay nombres de candidato potencialmente incompatibles.',
    duplicate_value: 'Hay valores iguales repetidos entre hechos distintos.'
  };
  var ISSUE_LABELS = {
    invalid_fact: 'Entrada descartada',
    empty_fact_id: 'Sin identificador',
    duplicate_fact_id: 'Identificador duplicado',
    invalid_category: 'Categoría no permitida',
    invalid_field: 'Campo no permitido',
    invalid_status: 'Estado no permitido',
    empty_value: 'Valor vacío',
    value_too_long: 'Valor demasiado largo',
    too_many_refs: 'Demasiados bloques',
    missing_evidence: 'Sin evidencia',
    missing_unit: 'Sin unidad obligatoria',
    unknown_block: 'Bloque inexistente',
    unknown_unit: 'Unidad inexistente',
    block_outside_unit: 'Bloque fuera de la unidad',
    incompatible_unit: 'Unidad incompatible',
    evidence_mismatch: 'Evidencia inconsistente',
    unsupported_value: 'Valor no respaldado',
    unit_not_reliable: 'Unidad no fiable',
    not_summarizable: 'No resumible',
    summary_unavailable: 'Resumen no disponible',
    summary_insufficient: 'Resumen insuficiente',
    professional_summary_fallback: 'Resumen profesional de respaldo',
    professional_summary_partial: 'Resumen profesional parcial',
    validation_failed: 'Validación fallida'
  };

  function analysisString(value) {
    return typeof value === 'string' ? value : '';
  }

  function analysisArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function hasOwn(object, key) {
    return !!object && Object.prototype.hasOwnProperty.call(object, key);
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function mapValue(map, key, fallback) {
    return hasOwn(map, key) ? map[key] : fallback;
  }

  function analysisStatusLabel(status) {
    return mapValue(ANALYSIS_STATUS_LABELS, status, 'Sin análisis disponible');
  }

  function analysisStatusClass(status) {
    return status === 'ok' ? 'is-ok' : status === 'partial' ? 'is-partial' : 'is-unavailable';
  }

  function factFieldLabel(field) {
    return mapValue(FACT_FIELD_LABELS, field, field || 'Campo');
  }

  function factCategoryLabel(category) {
    return mapValue(FACT_CATEGORY_LABELS, category, 'Otras categorías');
  }

  function issueLabel(code) {
    return mapValue(ISSUE_LABELS, code, code || 'Incidencia');
  }

  function unitKindLabel(kind) {
    return mapValue(UNIT_KIND_LABELS, kind, 'Sin clasificar');
  }

  function unitReliabilityLabel(reliability) {
    return mapValue(UNIT_RELIABILITY_LABELS, reliability, 'Sin determinar');
  }

  function severityLabel(severity) {
    return mapValue(SEVERITY_LABELS, severity, severity || 'Informativa');
  }

  function analysisUnavailable(reason) {
    return {
      available: false,
      reason: reason,
      status: null,
      statusLabel: 'Sin análisis disponible',
      counts: { facts: 0, valid: 0, ambiguous: 0, rejected: 0, warnings: 0, contradictions: 0 },
      categories: [],
      units: [],
      warnings: [],
      contradictions: [],
      summary: null,
      professionalSummary: null
    };
  }

  var PROFILE_SCHEMA_VERSION = 'cv-profile-v2';
  var PROFILE_FIELD_MAX_CHARS = 500;
  var PROFILE_SUMMARY_MAX_CHARS = 5000;
  var PROFILE_LIST_MAX_ITEMS = 100;
  var PROFILE_EXPERIENCE_TYPE_LABELS = {
    formal: 'Formal',
    internship: 'Prácticas',
    social_service: 'Servicio social',
    freelance: 'Freelance'
  };
  var PROFILE_EXPERIENCE_TYPES = Object.keys(PROFILE_EXPERIENCE_TYPE_LABELS);
  var PROFILE_ENTRY_FIELDS = {
    experience: [
      { name: 'company', kind: 'string' },
      { name: 'position', kind: 'string' },
      { name: 'type', kind: 'type' },
      { name: 'period', kind: 'string' },
      { name: 'responsibilities', kind: 'list' },
      { name: 'activities', kind: 'list' },
      { name: 'tools', kind: 'list' }
    ],
    education: [
      { name: 'institution', kind: 'string' },
      { name: 'program', kind: 'string' },
      { name: 'level', kind: 'string' },
      { name: 'period', kind: 'string' },
      { name: 'status', kind: 'string' }
    ],
    languages: [
      { name: 'name', kind: 'string' },
      { name: 'level', kind: 'string' }
    ],
    certifications: [
      { name: 'name', kind: 'string' },
      { name: 'institution', kind: 'string' },
      { name: 'date', kind: 'string' }
    ],
    courses: [
      { name: 'name', kind: 'string' },
      { name: 'institution', kind: 'string' },
      { name: 'date', kind: 'string' }
    ]
  };
  var PROFILE_SKILL_FIELDS = ['technical', 'professional', 'tools'];
  var PROFILE_ADDITIONAL_STRING_FIELDS = ['availability', 'mobility', 'driver_license', 'salary_expectation'];
  var PROFILE_SIMPLE_FIELD_LABELS = {
    'summary': 'Resumen profesional',
    'candidate.full_name': 'Nombre completo',
    'candidate.age': 'Edad',
    'candidate.email': 'Correo',
    'candidate.phone': 'Teléfono',
    'candidate.location': 'Ubicación',
    'skills.technical': 'Conocimientos técnicos',
    'skills.professional': 'Habilidades profesionales',
    'skills.tools': 'Herramientas y programas',
    'additional.availability': 'Disponibilidad',
    'additional.mobility': 'Movilidad',
    'additional.driver_license': 'Licencia de conducir',
    'additional.salary_expectation': 'Expectativa salarial',
    'additional.achievements': 'Logros'
  };
  var PROFILE_ENTRY_SECTION_LABELS = {
    experience: 'Experiencia',
    education: 'Formación',
    languages: 'Idioma',
    certifications: 'Certificación',
    courses: 'Curso'
  };
  var PROFILE_ENTRY_FIELD_LABELS = {
    company: 'Empresa',
    position: 'Puesto',
    type: 'Tipo',
    period: 'Periodo',
    responsibilities: 'Responsabilidades',
    activities: 'Actividades',
    tools: 'Herramientas',
    institution: 'Institución',
    program: 'Programa',
    level: 'Nivel',
    status: 'Estado',
    name: 'Nombre',
    date: 'Fecha'
  };

  function canManageCv(user) {
    return canAccessCv(user) && user.role === 'admin' && user.isSuperAdmin !== true;
  }

  function canMergeCv(user) {
    return canManageCv(user);
  }

  function canEditCvProfile(user, doc, candidate) {
    return canManageCv(user) && !!doc && !!doc.candidateId &&
      doc.isCurrent === true && !isMergedCvCandidate(candidate);
  }

  function activeCvCandidates(candidates) {
    return (Array.isArray(candidates) ? candidates : []).filter(function (candidate) {
      return !!candidate && !!candidate.id && !candidate.mergedIntoId;
    });
  }

  function isMergedCvCandidate(candidate) {
    return !!(candidate && candidate.mergedIntoId);
  }

  function cvCandidateState(candidate, merges) {
    if (!candidate || !candidate.id) return 'unknown';
    if (isMergedCvCandidate(candidate)) return 'terminal';
    var events = Array.isArray(merges) ? merges : [];
    for (var i = 0; i < events.length; i += 1) {
      if (events[i] && events[i].targetCandidateId === candidate.id) return 'absorbing';
    }
    return 'original';
  }

  function candidateMapById(candidates) {
    var map = {};
    (Array.isArray(candidates) ? candidates : []).forEach(function (candidate) {
      if (candidate && candidate.id) map[candidate.id] = candidate;
    });
    return map;
  }

  function mergeEventForSource(merges, sourceId) {
    var events = Array.isArray(merges) ? merges : [];
    for (var i = 0; i < events.length; i += 1) {
      if (events[i] && events[i].sourceCandidateId === sourceId) return events[i];
    }
    return null;
  }

  function resolveCvMergeRoot(candidateId, candidates, merges) {
    var map = candidateMapById(candidates);
    var current = candidateId;
    var path = [];
    var seen = {};
    while (current) {
      if (!map[current]) return { ok: false, code: 'missing', path: path };
      if (seen[current]) return { ok: false, code: 'cycle', path: path.concat([current]) };
      seen[current] = true;
      path.push(current);
      var candidate = map[current];
      if (!candidate.mergedIntoId) {
        return { ok: true, rootId: current, path: path };
      }
      var event = mergeEventForSource(merges, current);
      if (!event || event.targetCandidateId !== candidate.mergedIntoId) {
        return { ok: false, code: 'missing_event', path: path };
      }
      current = candidate.mergedIntoId;
    }
    return { ok: false, code: 'missing', path: path };
  }

  function cvMergeBlockerLabel(code) {
    var labels = {
      active_replacement: 'Hay un reemplazo de CV activo en una de las fichas.',
      document_in_progress: 'Hay documentos pendientes, en procesamiento o en eliminación.',
      hash_reservation_processing: 'Hay una reserva SHA-256 en procesamiento.',
      invalid_replacement_chain: 'La cadena de reemplazos no es consistente.',
      merge_no_current_document: 'La ficha necesita un documento vigente elegible para reconciliar los ajustes manuales.'
    };
    return labels[code] || 'Hay una operación incompatible en curso.';
  }

  function cvMergeManualValue(raw) {
    var text = String(raw === undefined || raw === null ? '' : raw).trim();
    if (!text) return '';
    try {
      return JSON.parse(text);
    } catch (error) {
      return text;
    }
  }

  function buildCvMergeDecisions(conflicts, selections) {
    var list = Array.isArray(conflicts) ? conflicts : [];
    var map = selections && typeof selections === 'object' ? selections : {};
    var decisions = {};
    for (var i = 0; i < list.length; i += 1) {
      var conflict = list[i];
      var fieldPath = conflict && conflict.field_path ? conflict.field_path : '';
      if (!fieldPath) return { ok: false, code: 'invalid_conflict', decisions: {} };
      var picked = map[fieldPath];
      var choice = typeof picked === 'string' ? picked : (picked && picked.choice ? picked.choice : '');
      if (!choice) {
        return { ok: false, code: 'missing', fieldPath: fieldPath, decisions: {} };
      }
      if (choice === 'target') {
        if (!conflict.target_present) {
          return { ok: false, code: 'invalid', fieldPath: fieldPath, decisions: {} };
        }
        decisions[fieldPath] = 'target';
      } else if (choice === 'source') {
        if (!conflict.source_present) {
          return { ok: false, code: 'invalid', fieldPath: fieldPath, decisions: {} };
        }
        decisions[fieldPath] = 'source';
      } else if (choice === 'remove') {
        decisions[fieldPath] = 'remove';
      } else if (choice === 'value') {
        var raw = picked && typeof picked === 'object'
          ? picked.rawValue !== undefined ? picked.rawValue : picked.value
          : '';
        decisions[fieldPath] = { value: cvMergeManualValue(raw) };
      } else {
        return { ok: false, code: 'invalid', fieldPath: fieldPath, decisions: {} };
      }
    }
    return { ok: true, decisions: decisions };
  }

  function hasInconsistentCvMergeChain(candidates, merges) {
    var list = Array.isArray(candidates) ? candidates : [];
    for (var i = 0; i < list.length; i += 1) {
      if (!list[i] || !list[i].id) continue;
      if (!resolveCvMergeRoot(list[i].id, list, merges).ok) return true;
    }
    return false;
  }

  function dedupeCvChanges(changes) {
    var seen = {};
    return (Array.isArray(changes) ? changes : []).filter(function (change) {
      if (!change || !change.id) return false;
      if (seen[change.id]) return false;
      seen[change.id] = true;
      return true;
    });
  }

  function collectCvMergeLineage(candidateId, candidates, merges) {
    var map = candidateMapById(candidates);
    var resolved = resolveCvMergeRoot(candidateId, candidates, merges);
    if (!resolved.ok) return resolved;
    var rootId = resolved.rootId;
    var events = Array.isArray(merges) ? merges : [];
    var usedEvents = {};
    var usedCandidates = {};
    var candidateIds = [];
    var queue = [rootId];
    var lineageEvents = [];
    while (queue.length) {
      var targetId = queue.shift();
      if (!usedCandidates[targetId]) {
        usedCandidates[targetId] = true;
        candidateIds.push(targetId);
      }
      for (var i = 0; i < events.length; i += 1) {
        var event = events[i];
        if (!event || !event.id || event.targetCandidateId !== targetId) continue;
        if (usedEvents[event.id]) continue;
        var source = map[event.sourceCandidateId];
        if (!source || source.mergedIntoId !== targetId) {
          return { ok: false, code: 'inconsistent_event', path: resolved.path };
        }
        var sourceRoot = resolveCvMergeRoot(source.id, candidates, merges);
        if (!sourceRoot.ok || sourceRoot.rootId !== rootId) {
          return { ok: false, code: 'inconsistent_chain', path: resolved.path };
        }
        usedEvents[event.id] = true;
        lineageEvents.push(event);
        if (!usedCandidates[source.id]) queue.push(source.id);
      }
    }
    lineageEvents.sort(function (a, b) {
      return String(a.mergedAt || '').localeCompare(String(b.mergedAt || ''));
    });
    return {
      ok: true,
      rootId: rootId,
      candidateIds: candidateIds,
      events: lineageEvents
    };
  }

  function profileString(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function profileStringOrNull(value) {
    var text = profileString(value);
    return text || null;
  }

  function profileArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function profileList(value) {
    return profileArray(value).map(profileString).filter(Boolean);
  }

  function profileNumberOrNull(value) {
    return typeof value === 'number' && isFinite(value) ? value : null;
  }

  function profileEmpty() {
    return {
      available: false,
      candidate: {
        full_name: null,
        age: null,
        email: null,
        phone: null,
        location: null
      },
      summary: '',
      experience: [],
      education: [],
      skills: { technical: [], professional: [], tools: [] },
      languages: [],
      certifications: [],
      courses: [],
      additional: {
        availability: null,
        mobility: null,
        driver_license: null,
        salary_expectation: null,
        achievements: []
      }
    };
  }

  function normalizeOriginalProfile(doc) {
    var raw = doc && doc.analysisProfile;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.schema_version !== PROFILE_SCHEMA_VERSION) {
      return profileEmpty();
    }

    var candidateRaw = raw.candidate && typeof raw.candidate === 'object' && !Array.isArray(raw.candidate)
      ? raw.candidate
      : {};
    var skillsRaw = raw.skills && typeof raw.skills === 'object' && !Array.isArray(raw.skills)
      ? raw.skills
      : {};
    var additionalRaw = raw.additional && typeof raw.additional === 'object' && !Array.isArray(raw.additional)
      ? raw.additional
      : {};

    var experience = profileArray(raw.experience).map(function (item) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      var type = profileString(item.type);
      return {
        company: profileStringOrNull(item.company),
        position: profileStringOrNull(item.position),
        type: type && PROFILE_EXPERIENCE_TYPE_LABELS[type] ? type : null,
        typeLabel: type && PROFILE_EXPERIENCE_TYPE_LABELS[type] ? PROFILE_EXPERIENCE_TYPE_LABELS[type] : '',
        period: profileStringOrNull(item.period),
        responsibilities: profileList(item.responsibilities),
        activities: profileList(item.activities),
        tools: profileList(item.tools)
      };
    }).filter(function (item) {
      return !!item && (item.company || item.position || item.period ||
        item.responsibilities.length || item.activities.length || item.tools.length);
    });

    var education = profileArray(raw.education).map(function (item) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      return {
        institution: profileStringOrNull(item.institution),
        program: profileStringOrNull(item.program),
        level: profileStringOrNull(item.level),
        period: profileStringOrNull(item.period),
        status: profileStringOrNull(item.status)
      };
    }).filter(function (item) {
      return !!item && (item.institution || item.program || item.level || item.period);
    });

    var languages = profileArray(raw.languages).map(function (item) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      var name = profileString(item.name);
      if (!name) return null;
      return { name: name, level: profileStringOrNull(item.level) };
    }).filter(Boolean);

    function certificationList(value) {
      return profileArray(value).map(function (item) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
        var name = profileString(item.name);
        if (!name) return null;
        return {
          name: name,
          institution: profileStringOrNull(hasOwn(item, 'institution') ? item.institution : item.issuer),
          date: profileStringOrNull(hasOwn(item, 'date') ? item.date : item.period)
        };
      }).filter(Boolean);
    }

    return {
      available: true,
      candidate: {
        full_name: profileStringOrNull(candidateRaw.full_name),
        age: profileNumberOrNull(candidateRaw.age),
        email: profileStringOrNull(candidateRaw.email),
        phone: profileStringOrNull(candidateRaw.phone),
        location: profileStringOrNull(candidateRaw.location)
      },
      summary: profileString(raw.summary),
      experience: experience,
      education: education,
      skills: {
        technical: profileList(skillsRaw.technical),
        professional: profileList(skillsRaw.professional),
        tools: profileList(skillsRaw.tools)
      },
      languages: languages,
      certifications: certificationList(raw.certifications),
      courses: certificationList(raw.courses),
      additional: {
        availability: profileStringOrNull(additionalRaw.availability),
        mobility: profileStringOrNull(additionalRaw.mobility),
        driver_license: profileStringOrNull(additionalRaw.driver_license),
        salary_expectation: profileStringOrNull(additionalRaw.salary_expectation),
        achievements: profileList(additionalRaw.achievements)
      }
    };
  }

  function profileExperienceTypeLabel(type) {
    return PROFILE_EXPERIENCE_TYPE_LABELS[type] || '';
  }

  function profileCanonicalNullableString(value) {
    if (value === null) return null;
    if (typeof value !== 'string') return undefined;
    var text = value.trim();
    return text || null;
  }

  function profileCanonicalList(value) {
    if (!Array.isArray(value)) return undefined;
    var result = [];
    for (var i = 0; i < value.length; i += 1) {
      if (typeof value[i] !== 'string') return undefined;
      var text = value[i].trim();
      if (text) result.push(text);
    }
    return result;
  }

  function profileCanonicalAge(value) {
    if (value === null) return null;
    if (typeof value !== 'number' || !isFinite(value)) return undefined;
    return value;
  }

  function profileCanonicalType(value) {
    if (value === null) return null;
    if (typeof value !== 'string') return undefined;
    return hasOwn(PROFILE_EXPERIENCE_TYPE_LABELS, value) ? value : undefined;
  }

  function profileCanonicalByKind(kind, value) {
    if (kind === 'list') {
      var list = profileCanonicalList(value);
      return list === undefined ? [] : list;
    }
    if (kind === 'type') {
      var type = profileCanonicalType(value === undefined ? null : value);
      return type === undefined ? null : type;
    }
    var text = profileCanonicalNullableString(value === undefined ? null : value);
    return text === undefined ? null : text;
  }

  function cloneNormalizedProfile(profile) {
    return {
      available: profile.available,
      candidate: {
        full_name: profile.candidate.full_name,
        age: profile.candidate.age,
        email: profile.candidate.email,
        phone: profile.candidate.phone,
        location: profile.candidate.location
      },
      summary: profile.summary,
      experience: profile.experience.map(function (item) {
        return {
          company: item.company,
          position: item.position,
          type: item.type,
          typeLabel: item.typeLabel,
          period: item.period,
          responsibilities: item.responsibilities.slice(),
          activities: item.activities.slice(),
          tools: item.tools.slice()
        };
      }),
      education: profile.education.map(function (item) {
        return {
          institution: item.institution,
          program: item.program,
          level: item.level,
          period: item.period,
          status: item.status
        };
      }),
      skills: {
        technical: profile.skills.technical.slice(),
        professional: profile.skills.professional.slice(),
        tools: profile.skills.tools.slice()
      },
      languages: profile.languages.map(function (item) {
        return { name: item.name, level: item.level };
      }),
      certifications: profile.certifications.map(function (item) {
        return { name: item.name, institution: item.institution, date: item.date };
      }),
      courses: profile.courses.map(function (item) {
        return { name: item.name, institution: item.institution, date: item.date };
      }),
      additional: {
        availability: profile.additional.availability,
        mobility: profile.additional.mobility,
        driver_license: profile.additional.driver_license,
        salary_expectation: profile.additional.salary_expectation,
        achievements: profile.additional.achievements.slice()
      }
    };
  }

  /** Aplica únicamente los ajustes manuales de RH sobre una copia del perfil
   *  original. Las claves desconocidas o con tipos inválidos se ignoran.
   *  Con `keepEmpty` conserva las entradas aunque queden vacías para edición. */
  function applyProfileOverrides(profile, overrides, options) {
    var next = cloneNormalizedProfile(profile);
    var keepEmpty = !!(options && options.keepEmpty);
    if (!isPlainObject(overrides)) return next;

    ['full_name', 'email', 'phone', 'location'].forEach(function (field) {
      var key = 'candidate.' + field;
      if (!hasOwn(overrides, key)) return;
      var value = profileCanonicalNullableString(overrides[key]);
      if (value !== undefined) next.candidate[field] = value;
    });
    if (hasOwn(overrides, 'candidate.age')) {
      var age = profileCanonicalAge(overrides['candidate.age']);
      if (age !== undefined) next.candidate.age = age;
    }
    if (hasOwn(overrides, 'summary')) {
      if (overrides.summary === null) next.summary = '';
      else if (typeof overrides.summary === 'string') next.summary = overrides.summary.trim();
    }

    Object.keys(PROFILE_ENTRY_FIELDS).forEach(function (section) {
      var fields = PROFILE_ENTRY_FIELDS[section];
      next[section].forEach(function (item, index) {
        var prefix = section + '.' + index + '.';
        fields.forEach(function (field) {
          var key = prefix + field.name;
          if (!hasOwn(overrides, key)) return;
          if (field.kind === 'list') {
            var list = profileCanonicalList(overrides[key]);
            if (list !== undefined) item[field.name] = list;
          } else if (field.kind === 'type') {
            var type = profileCanonicalType(overrides[key]);
            if (type !== undefined) {
              item.type = type;
              item.typeLabel = type ? profileExperienceTypeLabel(type) : '';
            }
          } else {
            var text = profileCanonicalNullableString(overrides[key]);
            if (text !== undefined) item[field.name] = text;
          }
        });
      });
    });

    if (!keepEmpty) {
      next.experience = next.experience.filter(function (item) {
        return !!(item.company || item.position || item.period ||
          item.responsibilities.length || item.activities.length || item.tools.length);
      });
      next.education = next.education.filter(function (item) {
        return !!(item.institution || item.program || item.level || item.period || item.status);
      });
    }
    PROFILE_SKILL_FIELDS.forEach(function (field) {
      var key = 'skills.' + field;
      if (!hasOwn(overrides, key)) return;
      var list = profileCanonicalList(overrides[key]);
      if (list !== undefined) next.skills[field] = list;
    });
    if (!keepEmpty) {
      next.languages = next.languages.filter(function (item) { return !!item.name; });
      next.certifications = next.certifications.filter(function (item) { return !!item.name; });
      next.courses = next.courses.filter(function (item) { return !!item.name; });
    }

    PROFILE_ADDITIONAL_STRING_FIELDS.forEach(function (field) {
      var key = 'additional.' + field;
      if (!hasOwn(overrides, key)) return;
      var text = profileCanonicalNullableString(overrides[key]);
      if (text !== undefined) next.additional[field] = text;
    });
    if (hasOwn(overrides, 'additional.achievements')) {
      var achievements = profileCanonicalList(overrides['additional.achievements']);
      if (achievements !== undefined) next.additional.achievements = achievements;
    }
    return next;
  }

  function normalizeProfile(doc) {
    var original = normalizeOriginalProfile(doc);
    if (!original.available) return original;
    var overrides = doc && doc.profileOverrides;
    return isPlainObject(overrides) ? applyProfileOverrides(original, overrides) : original;
  }

  /** Calcula los ajustes mínimos respecto al perfil original. edited debe
   *  conservar el mismo orden y número de entradas que el perfil original. */
  function diffProfileOverrides(original, edited) {
    var overrides = {};
    if (!isPlainObject(original) || original.available !== true || !isPlainObject(edited)) {
      return overrides;
    }
    var originalCandidate = isPlainObject(original.candidate) ? original.candidate : {};
    var editedCandidate = isPlainObject(edited.candidate) ? edited.candidate : {};
    ['full_name', 'email', 'phone', 'location'].forEach(function (field) {
      var before = profileCanonicalNullableString(
        originalCandidate[field] === undefined ? null : originalCandidate[field]
      );
      var after = profileCanonicalNullableString(
        editedCandidate[field] === undefined ? null : editedCandidate[field]
      );
      before = before === undefined ? null : before;
      after = after === undefined ? null : after;
      if (before !== after) overrides['candidate.' + field] = after;
    });
    var beforeAge = profileCanonicalAge(
      originalCandidate.age === undefined ? null : originalCandidate.age
    );
    var afterAge = profileCanonicalAge(
      editedCandidate.age === undefined ? null : editedCandidate.age
    );
    beforeAge = beforeAge === undefined ? null : beforeAge;
    afterAge = afterAge === undefined ? null : afterAge;
    if (beforeAge !== afterAge) overrides['candidate.age'] = afterAge;

    var beforeSummary = typeof original.summary === 'string' ? original.summary.trim() : '';
    var afterSummary = typeof edited.summary === 'string' ? edited.summary.trim() : '';
    if (beforeSummary !== afterSummary) overrides.summary = afterSummary;

    Object.keys(PROFILE_ENTRY_FIELDS).forEach(function (section) {
      var fields = PROFILE_ENTRY_FIELDS[section];
      var beforeItems = Array.isArray(original[section]) ? original[section] : [];
      var afterItems = Array.isArray(edited[section]) ? edited[section] : [];
      beforeItems.forEach(function (beforeItem, index) {
        var afterItem = isPlainObject(afterItems[index]) ? afterItems[index] : {};
        fields.forEach(function (field) {
          var before = profileCanonicalByKind(field.kind, beforeItem ? beforeItem[field.name] : null);
          var after = profileCanonicalByKind(field.kind, afterItem[field.name]);
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            overrides[section + '.' + index + '.' + field.name] = after;
          }
        });
      });
    });

    var originalSkills = isPlainObject(original.skills) ? original.skills : {};
    var editedSkills = isPlainObject(edited.skills) ? edited.skills : {};
    PROFILE_SKILL_FIELDS.forEach(function (field) {
      var before = profileCanonicalByKind('list', originalSkills[field]);
      var after = profileCanonicalByKind('list', editedSkills[field]);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        overrides['skills.' + field] = after;
      }
    });

    var originalAdditional = isPlainObject(original.additional) ? original.additional : {};
    var editedAdditional = isPlainObject(edited.additional) ? edited.additional : {};
    PROFILE_ADDITIONAL_STRING_FIELDS.forEach(function (field) {
      var before = profileCanonicalByKind('string', originalAdditional[field]);
      var after = profileCanonicalByKind('string', editedAdditional[field]);
      if (before !== after) overrides['additional.' + field] = after;
    });
    var beforeAchievements = profileCanonicalByKind('list', originalAdditional.achievements);
    var afterAchievements = profileCanonicalByKind('list', editedAdditional.achievements);
    if (JSON.stringify(beforeAchievements) !== JSON.stringify(afterAchievements)) {
      overrides['additional.achievements'] = afterAchievements;
    }
    return overrides;
  }

  function profileOverridesEqual(left, right) {
    var a = isPlainObject(left) ? left : {};
    var b = isPlainObject(right) ? right : {};
    var keys = Object.keys(a);
    Object.keys(b).forEach(function (key) {
      if (keys.indexOf(key) === -1) keys.push(key);
    });
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      if (!hasOwn(a, key) || !hasOwn(b, key)) return false;
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return false;
    }
    return true;
  }

  function profileOverrideCount(value) {
    return isPlainObject(value) ? Object.keys(value).length : 0;
  }

  function profileOverrideLabel(path) {
    var key = String(path || '');
    if (hasOwn(PROFILE_SIMPLE_FIELD_LABELS, key)) return PROFILE_SIMPLE_FIELD_LABELS[key];
    var match = /^(experience|education|languages|certifications|courses)\.([0-9]+)\.([a-z_]+)$/.exec(key);
    if (match) {
      return PROFILE_ENTRY_SECTION_LABELS[match[1]] + ' ' + (Number(match[2]) + 1) + ': ' +
        (hasOwn(PROFILE_ENTRY_FIELD_LABELS, match[3]) ? PROFILE_ENTRY_FIELD_LABELS[match[3]] : 'Campo');
    }
    return 'Campo del perfil';
  }

  function formatProfileAuditValue(value) {
    if (value === null || value === undefined) return 'Vacío';
    if (Array.isArray(value)) {
      var items = value.map(function (item) {
        return String(item === null || item === undefined ? '' : item).trim();
      }).filter(Boolean);
      return items.length ? items.join(', ') : 'Sin elementos';
    }
    var text = String(value).trim();
    if (!text) return 'Vacío';
    return text.length > 140 ? text.slice(0, 137).trim() + '…' : text;
  }

  function normalizeAnalysis(doc) {
    var status = doc && doc.analysisStatus;
    var raw = doc && doc.analysisResult;
    if (status !== 'ok' && status !== 'partial') {
      return analysisUnavailable(raw ? 'invalid' : 'missing');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return analysisUnavailable('invalid');
    }
    if (raw.schema_version !== ANALYSIS_SCHEMA_VERSION) {
      return analysisUnavailable('unsupported');
    }

    var rawUnits = analysisArray(raw.units);
    var rawFacts = analysisArray(raw.facts);
    var rawWarnings = analysisArray(raw.warnings);
    var rawContradictions = analysisArray(raw.contradictions);
    var rawSummary = raw.summary &&
      typeof raw.summary === 'object' &&
      !Array.isArray(raw.summary)
      ? raw.summary
      : null;
    var rawProfessionalSummary = raw.professionalSummary &&
      typeof raw.professionalSummary === 'object' &&
      !Array.isArray(raw.professionalSummary)
      ? raw.professionalSummary
      : (raw.professional_summary &&
        typeof raw.professional_summary === 'object' &&
        !Array.isArray(raw.professional_summary)
        ? raw.professional_summary
        : null);

    var units = [];
    var unitById = Object.create(null);
    var seenUnits = Object.create(null);
    rawUnits.forEach(function (unit) {
      if (!unit || typeof unit !== 'object' || typeof unit.id !== 'string' || !unit.id) return;
      if (seenUnits[unit.id]) return;
      seenUnits[unit.id] = true;
      var normalized = {
        id: unit.id,
        sectionId: analysisString(unit.sectionId),
        kind: analysisString(unit.kind),
        kindLabel: unitKindLabel(unit.kind),
        pageStart: Number(unit.pageStart) || 0,
        pageEnd: Number(unit.pageEnd) || 0,
        blockCount: analysisArray(unit.blockIds).length,
        reliability: analysisString(unit.reliability),
        reliabilityLabel: unitReliabilityLabel(unit.reliability),
        factCount: 0
      };
      units.push(normalized);
      unitById[normalized.id] = normalized;
    });

    var facts = [];
    var factById = Object.create(null);
    var seenFacts = Object.create(null);
    rawFacts.forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || !entry.fact || typeof entry.fact !== 'object') return;
      var fact = entry.fact;
      if (typeof fact.value !== 'string' || !fact.value.trim()) return;
      var factId = analysisString(fact.id);
      if (factId && seenFacts[factId]) return;
      if (factId) seenFacts[factId] = true;
      var unit = fact.unitId && hasOwn(unitById, fact.unitId) ? unitById[fact.unitId] : null;
      var validity = analysisString(entry.validity);
      var status = analysisString(fact.status);
      var normalized = {
        id: factId,
        category: analysisString(fact.category),
        categoryLabel: factCategoryLabel(fact.category),
        field: analysisString(fact.field),
        fieldLabel: factFieldLabel(fact.field),
        value: fact.value,
        status: status,
        statusLabel: mapValue(FACT_STATUS_LABELS, status, 'Estado desconocido'),
        validity: validity,
        validityLabel: mapValue(FACT_VALIDITY_LABELS, validity, 'Sin clasificar'),
        validityClass: 'is-' + (validity || 'unknown'),
        unitId: unit ? unit.id : '',
        unitLabel: unit ? unit.kindLabel : '',
        unitReliabilityLabel: unit ? unit.reliabilityLabel : '',
        issues: analysisArray(entry.issueCodes).map(function (code) {
          return { code: code, label: issueLabel(code) };
        }),
        evidence: analysisArray(fact.evidence).filter(function (evidence) {
          return evidence && typeof evidence === 'object' && typeof evidence.text === 'string';
        }).map(function (evidence) {
          return {
            text: evidence.text,
            page: Number(evidence.page) || 0,
            section: analysisString(evidence.section)
          };
        })
      };
      if (normalized.id) factById[normalized.id] = normalized;
      if (unit) unit.factCount += 1;
      facts.push(normalized);
    });

    var categories = FACT_CATEGORY_ORDER.map(function (category) {
      return {
        id: category,
        label: mapValue(FACT_CATEGORY_LABELS, category, category),
        facts: facts.filter(function (fact) { return fact.category === category; })
      };
    });
    var knownCategories = Object.create(null);
    FACT_CATEGORY_ORDER.forEach(function (category) { knownCategories[category] = true; });
    var others = facts.filter(function (fact) { return !hasOwn(knownCategories, fact.category); });
    if (others.length) {
      categories.push({ id: 'other', label: 'Otras categorías', facts: others });
    }

    function factRefs(ids) {
      return analysisArray(ids).map(function (id) {
        var fact = hasOwn(factById, id) ? factById[id] : null;
        return { id: id, label: fact ? fact.value : 'Hecho no disponible' };
      });
    }

    function unitRefs(ids) {
      return analysisArray(ids).map(function (id) {
        var unit = hasOwn(unitById, id) ? unitById[id] : null;
        return { id: id, label: unit ? unit.kindLabel + ' · ' + unit.reliabilityLabel : 'Unidad no disponible' };
      });
    }

    var warnings = rawWarnings.filter(function (warning) {
      return warning && typeof warning === 'object' && typeof warning.code === 'string';
    }).map(function (warning) {
      return {
        code: warning.code,
        label: issueLabel(warning.code),
        message: analysisString(warning.message) || issueLabel(warning.code),
        severity: analysisString(warning.severity),
        severityLabel: severityLabel(warning.severity),
        factRefs: factRefs(warning.factIds),
        unitRefs: unitRefs(warning.unitIds)
      };
    });

    var contradictions = rawContradictions.filter(function (contradiction) {
      return contradiction && typeof contradiction === 'object' && typeof contradiction.code === 'string';
    }).map(function (contradiction) {
      var refs = factRefs(contradiction.factIds);
      var fields = [];
      analysisArray(contradiction.factIds).forEach(function (id) {
        var fact = hasOwn(factById, id) ? factById[id] : null;
        if (fact && fields.indexOf(fact.fieldLabel) === -1) fields.push(fact.fieldLabel);
      });
      return {
        code: contradiction.code,
        label: mapValue(CONTRADICTION_LABELS, contradiction.code, contradiction.code),
        explanation: mapValue(
          CONTRADICTION_EXPLANATIONS,
          contradiction.code,
          'El sistema detectó una posible incoherencia.'
        ),
        blocking: contradiction.blocking === true,
        blockingLabel: contradiction.blocking === true ? 'Bloqueante' : 'Informativa',
        severity: analysisString(contradiction.severity),
        severityLabel: severityLabel(contradiction.severity),
        fields: fields,
        factRefs: refs,
        unitRefs: unitRefs(contradiction.unitIds)
      };
    });

    var summary = rawSummary ? {
      status: analysisString(rawSummary.status),
      statusLabel: mapValue(ANALYSIS_SUMMARY_STATUS_LABELS, rawSummary.status, 'Resumen no disponible'),
      sections: analysisArray(rawSummary.sections).filter(function (section) {
        return section && typeof section === 'object' && Array.isArray(section.statements);
      }).map(function (section) {
        return {
          kind: analysisString(section.kind),
          label: mapValue(SUMMARY_SECTION_LABELS, section.kind, section.kind || 'Resumen'),
          heading: analysisString(section.heading),
          statements: section.statements.filter(function (statement) {
            return statement && typeof statement.text === 'string';
          }).map(function (statement) {
            return {
              text: statement.text,
              factRefs: factRefs(statement.factIds)
            };
          })
        };
      }).filter(function (section) { return section.statements.length > 0; }),
      factRefs: factRefs(rawSummary.factIds),
      excludedRefs: factRefs(rawSummary.excludedFactIds)
    } : null;

    var professionalSummary = rawProfessionalSummary ? {
      status: analysisString(rawProfessionalSummary.status),
      statusLabel: mapValue(ANALYSIS_SUMMARY_STATUS_LABELS, rawProfessionalSummary.status, 'Resumen no disponible'),
      source: analysisString(rawProfessionalSummary.source),
      sourceLabel: rawProfessionalSummary.source === 'ai'
        ? 'Resumen profesional redactado con IA a partir de hechos validados'
        : 'Resumen profesional determinista de respaldo',
      promptVersion: analysisString(rawProfessionalSummary.promptVersion),
      sections: analysisArray(rawProfessionalSummary.sections).filter(function (section) {
        return section && typeof section === 'object' && Array.isArray(section.statements);
      }).map(function (section) {
        var kind = analysisString(section.kind);
        var label = mapValue(PROFESSIONAL_SUMMARY_SECTION_LABELS, kind, kind || 'Resumen');
        return {
          kind: kind,
          label: label,
          heading: analysisString(section.heading) || label,
          statements: section.statements.filter(function (statement) {
            return statement && typeof statement === 'object' && typeof statement.text === 'string';
          }).map(function (statement) {
            return {
              text: statement.text,
              factRefs: factRefs(statement.factIds)
            };
          })
        };
      }).filter(function (section) { return section.statements.length > 0; }).sort(function (left, right) {
        var leftIndex = PROFESSIONAL_SUMMARY_SECTION_ORDER.indexOf(left.kind);
        var rightIndex = PROFESSIONAL_SUMMARY_SECTION_ORDER.indexOf(right.kind);
        if (leftIndex === -1 && rightIndex === -1) return 0;
        if (leftIndex === -1) return 1;
        if (rightIndex === -1) return -1;
        return leftIndex - rightIndex;
      }),
      factRefs: factRefs(rawProfessionalSummary.factIds),
      excludedRefs: factRefs(rawProfessionalSummary.excludedFactIds)
    } : null;

    var counts = {
      facts: facts.length,
      valid: facts.filter(function (fact) { return fact.validity === 'valid'; }).length,
      ambiguous: facts.filter(function (fact) { return fact.validity === 'ambiguous'; }).length,
      rejected: facts.filter(function (fact) {
        return fact.validity !== 'valid' && fact.validity !== 'ambiguous';
      }).length,
      warnings: warnings.length,
      contradictions: contradictions.length
    };

    return {
      available: true,
      reason: null,
      status: status,
      statusLabel: analysisStatusLabel(status),
      statusClass: analysisStatusClass(status),
      counts: counts,
      categories: categories.filter(function (category) { return category.facts.length > 0; }),
      units: units,
      warnings: warnings,
      contradictions: contradictions,
      summary: summary,
      professionalSummary: professionalSummary
    };
  }

  return {
    MAX_BATCH: MAX_BATCH,
    MAX_BYTES: MAX_BYTES,
    MAX_ATTEMPTS: MAX_ATTEMPTS,
    STALE_PROCESSING_MS: STALE_PROCESSING_MS,
    MIME_PDF: MIME_PDF,
    MIME_DOCX: MIME_DOCX,
    FALLBACK: FALLBACK,
    ANALYSIS_SCHEMA_VERSION: ANALYSIS_SCHEMA_VERSION,
    PROFESSIONAL_SUMMARY_SECTION_LABELS: PROFESSIONAL_SUMMARY_SECTION_LABELS,
    PROFESSIONAL_SUMMARY_SECTION_ORDER: PROFESSIONAL_SUMMARY_SECTION_ORDER,
    PROFILE_SCHEMA_VERSION: PROFILE_SCHEMA_VERSION,
    PROFILE_FIELD_MAX_CHARS: PROFILE_FIELD_MAX_CHARS,
    PROFILE_SUMMARY_MAX_CHARS: PROFILE_SUMMARY_MAX_CHARS,
    PROFILE_LIST_MAX_ITEMS: PROFILE_LIST_MAX_ITEMS,
    PROFILE_EXPERIENCE_TYPES: PROFILE_EXPERIENCE_TYPES,
    canAccessCv: canAccessCv,
    canManageCv: canManageCv,
    canMergeCv: canMergeCv,
    canEditCvProfile: canEditCvProfile,
    activeCvCandidates: activeCvCandidates,
    isMergedCvCandidate: isMergedCvCandidate,
    cvCandidateState: cvCandidateState,
    cvMergeBlockerLabel: cvMergeBlockerLabel,
    cvMergeManualValue: cvMergeManualValue,
    buildCvMergeDecisions: buildCvMergeDecisions,
    hasInconsistentCvMergeChain: hasInconsistentCvMergeChain,
    dedupeCvChanges: dedupeCvChanges,
    resolveCvMergeRoot: resolveCvMergeRoot,
    collectCvMergeLineage: collectCvMergeLineage,
    normalizeOriginalProfile: normalizeOriginalProfile,
    normalizeProfile: normalizeProfile,
    applyProfileOverrides: applyProfileOverrides,
    diffProfileOverrides: diffProfileOverrides,
    profileOverridesEqual: profileOverridesEqual,
    profileOverrideCount: profileOverrideCount,
    profileOverrideLabel: profileOverrideLabel,
    formatProfileAuditValue: formatProfileAuditValue,
    profileExperienceTypeLabel: profileExperienceTypeLabel,
    validateCvFile: validateCvFile,
    validateCvSelection: validateCvSelection,
    buildCreatePayload: buildCreatePayload,
    statusLabel: statusLabel,
    statusClass: statusClass,
    isDeletePending: isDeletePending,
    isCvProcessingStale: isCvProcessingStale,
    canRetryCv: canRetryCv,
    hasActiveCvReplacement: hasActiveCvReplacement,
    canReplaceCv: canReplaceCv,
    cvDocumentLabel: cvDocumentLabel,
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
    cvResultRole: cvResultRole,
    normalizeAnalysis: normalizeAnalysis,
    analysisStatusLabel: analysisStatusLabel,
    analysisStatusClass: analysisStatusClass,
    factFieldLabel: factFieldLabel,
    factCategoryLabel: factCategoryLabel,
    unitKindLabel: unitKindLabel,
    unitReliabilityLabel: unitReliabilityLabel,
    issueLabel: issueLabel
  };
});
