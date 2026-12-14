const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CvCore = require('../../assets/cv-core.js');

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function fakeFile(name, size = 1024) {
  return { name, size };
}

test('acceso: solo RH activo y no superadmin', () => {
  const cases = [
    ['RH admin', { active: true, department: 'hr', role: 'admin', isSuperAdmin: false }, true],
    ['RH miembro', { active: true, department: 'hr', role: 'member', isSuperAdmin: false }, true],
    ['superadmin', { active: true, department: 'hr', role: 'admin', isSuperAdmin: true }, false],
    ['IT', { active: true, department: 'it', role: 'member', isSuperAdmin: false }, false],
    ['General', { active: true, department: 'general', role: 'member', isSuperAdmin: false }, false],
    ['RH inactivo', { active: false, department: 'hr', role: 'member', isSuperAdmin: false }, false],
    ['sin perfil', null, false]
  ];

  for (const [label, user, expected] of cases) {
    assert.equal(CvCore.canAccessCv(user), expected, label);
  }
});

test('selección: 15 archivos se aceptan', () => {
  const files = Array.from({ length: 15 }, (_, index) => fakeFile(`cv-${index + 1}.pdf`));
  const result = CvCore.validateCvSelection(files);
  assert.equal(result.ok, true);
  assert.equal(result.accepted.length, 15);
  assert.equal(result.rejected.length, 0);
});

test('selección: 16 archivos rechazan el sobrante', () => {
  const files = Array.from({ length: 16 }, (_, index) => fakeFile(`cv-${index + 1}.pdf`));
  const result = CvCore.validateCvSelection(files);
  assert.equal(result.accepted.length, 15);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rejected[0].code, 'too_many');
});

test('selección: PDF y DOCX válidos; DOC y extensión doble rechazados', () => {
  assert.equal(CvCore.validateCvFile(fakeFile('cv.pdf')).ok, true);
  assert.equal(CvCore.validateCvFile(fakeFile('cv.docx')).ok, true);
  assert.equal(CvCore.validateCvFile(fakeFile('cv.doc')).code, 'format');
  assert.equal(CvCore.validateCvFile(fakeFile('cv.pdf.exe')).code, 'format');
});

test('selección: vacío, negativo y mayor de 10 MB rechazados', () => {
  assert.equal(CvCore.validateCvFile(fakeFile('cv.pdf', 0)).code, 'empty');
  assert.equal(CvCore.validateCvFile(fakeFile('cv.pdf', -1)).code, 'empty');
  assert.equal(CvCore.validateCvFile(fakeFile('cv.pdf', CvCore.MAX_BYTES + 1)).code, 'file_too_large');
  assert.equal(CvCore.validateCvFile(fakeFile('cv.pdf', CvCore.MAX_BYTES)).ok, true);
});

test('selección: nombres con ruta o control rechazados', () => {
  for (const name of ['../cv.pdf', 'carpeta/cv.pdf', 'carpeta\\cv.pdf', 'cv\u0000.pdf', '..pdf']) {
    assert.equal(CvCore.validateCvFile(fakeFile(name)).ok, false, name);
  }
});

test('selección: duplicados se rechazan sin romper el resto', () => {
  const result = CvCore.validateCvSelection([
    fakeFile('cv.pdf', 100),
    fakeFile('cv.pdf', 100),
    fakeFile('otro.docx', 200)
  ]);
  assert.equal(result.accepted.length, 2);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rejected[0].code, 'duplicate');
});

test('payload de cv-create usa solo metadatos canónicos', () => {
  const result = CvCore.validateCvSelection([fakeFile('cv.pdf', 1234)]);
  const payload = CvCore.buildCreatePayload(result.accepted);
  assert.deepEqual(payload, {
    files: [{ name: 'cv.pdf', mimeType: 'application/pdf', size: 1234 }]
  });
});

test('estados, reintentos y límite de 10 intentos', () => {
  assert.equal(CvCore.statusLabel('pending'), 'Pendiente');
  assert.equal(CvCore.statusLabel('processing'), 'Procesando');
  assert.equal(CvCore.statusLabel('completed'), 'Completado');
  assert.equal(CvCore.statusLabel('error'), 'Error');
  assert.equal(CvCore.statusClass('error'), 'is-error');

  assert.equal(CvCore.canRetryCv({ status: 'pending', attempts: 0 }), true);
  assert.equal(CvCore.canRetryCv({ status: 'error', attempts: 9 }), true);
  assert.equal(CvCore.canRetryCv({ status: 'error', attempts: 10 }), false);
  assert.equal(CvCore.canRetryCv({ status: 'error', attempts: 1, errorCode: 'delete_pending' }), false);
  assert.equal(CvCore.canRetryCv({ status: 'error', attempts: 1, errorCode: 'delete_pending_upload' }), false);
  assert.equal(CvCore.canRetryCv({ status: 'error', attempts: 1, errorCode: 'analysis_too_large' }), false);
  assert.match(CvCore.errorMessage('analysis_too_large'), /demasiado grande/i);
  assert.equal(CvCore.canRetryCv({ status: 'completed', attempts: 1 }), false);
  assert.equal(CvCore.isDeletePending('delete_pending'), true);
  assert.equal(CvCore.isDeletePending('delete_pending_upload'), true);
  assert.equal(CvCore.isDeletePending('extract_failed'), false);
  assert.match(CvCore.errorMessage('delete_pending_upload'), /URL de subida/i);
});

test('processing obsoleto: solo se recupera tras el umbral del backend y sin alterar otros estados', () => {
  const now = Date.parse('2026-01-01T12:00:00.000Z');
  const staleMs = CvCore.STALE_PROCESSING_MS;
  assert.equal(staleMs, 15 * 60 * 1000);

  const recent = {
    status: 'processing',
    attempts: 1,
    updatedAt: new Date(now - 5 * 60 * 1000).toISOString()
  };
  const boundary = {
    status: 'processing',
    attempts: 1,
    updatedAt: new Date(now - staleMs).toISOString()
  };
  const stale = {
    status: 'processing',
    attempts: 1,
    updatedAt: new Date(now - staleMs - 1).toISOString()
  };

  assert.equal(CvCore.isCvProcessingStale(recent, now), false);
  assert.equal(CvCore.isCvProcessingStale(boundary, now), false);
  assert.equal(CvCore.isCvProcessingStale(stale, now), true);
  assert.equal(CvCore.canRetryCv(recent, now), false);
  assert.equal(CvCore.canRetryCv(boundary, now), false);
  assert.equal(CvCore.canRetryCv(stale, now), true);
  assert.equal(CvCore.canRetryCv({ ...stale, attempts: 10 }, now), false);
  assert.equal(CvCore.canRetryCv({ ...stale, errorCode: 'delete_pending' }, now), false);
  assert.equal(CvCore.canRetryCv({ ...stale, errorCode: 'delete_pending_upload' }, now), false);
  assert.equal(CvCore.canRetryCv({ ...stale, updatedAt: '' }, now), false);
  assert.equal(CvCore.canRetryCv({ ...stale, updatedAt: 'fecha-invalida' }, now), false);
  assert.equal(CvCore.canRetryCv({ status: 'pending', attempts: 0 }, now), true);
  assert.equal(CvCore.canRetryCv({ status: 'error', attempts: 0, updatedAt: '' }, now), true);
  assert.equal(CvCore.canRetryCv({ status: 'completed', attempts: 1 }, now), false);
  assert.equal(CvCore.isCvProcessingStale({ status: 'pending', updatedAt: stale.updatedAt }, now), false);
});

test('estático: recuperación de processing obsoleto alinea backend y UI', () => {
  const core = read('assets/cv-core.js');
  const app = read('assets/app.js');
  const backendConstants = read('supabase/functions/_shared/cv/constants.ts');
  const processSource = read('supabase/functions/_shared/cv/process.ts');

  assert.match(backendConstants, /STALE_PROCESSING_MS = 15 \* 60 \* 1000/);
  assert.match(core, /STALE_PROCESSING_MS = 15 \* 60 \* 1000/);
  assert.match(core, /function isCvProcessingStale/);
  assert.match(core, /current - updated > STALE_PROCESSING_MS/);
  assert.match(processSource, /if \(doc\.status === 'processing' && !isStale\(doc, deps\.now\(\)\)\)/);
  assert.match(processSource, /const attemptId = await deps\.claim\(doc\.id, doc\.status, attempts\)/);
  assert.match(app, /CvCore\.isCvProcessingStale\(doc\)/);
  assert.match(app, /staleProcessing \? ' Recuperar' : ' Reintentar'/);
  assert.match(app, /El procesamiento superó el tiempo de espera; se recuperará con un intento nuevo\./);
});

test('avisos CV: mensaje según procesados e incidencias', () => {
  assert.deepEqual(CvCore.cvBatchNotice(1, false), {
    message: 'CV procesado. Revisa Resultados.',
    type: 'success'
  });
  assert.deepEqual(CvCore.cvBatchNotice(2, false), {
    message: 'Lote procesado. Revisa Resultados.',
    type: 'success'
  });
  assert.deepEqual(CvCore.cvBatchNotice(5, false), {
    message: 'Lote procesado. Revisa Resultados.',
    type: 'success'
  });
  assert.deepEqual(CvCore.cvBatchNotice(2, true), {
    message: 'Lote terminado con incidencias. Revisa el estado de cada archivo.',
    type: 'error'
  });
  assert.deepEqual(CvCore.cvBatchNotice(0, false), {
    message: 'No se procesó ningún CV. Revisa el estado de cada archivo.',
    type: 'info'
  });
});

test('avisos CV: duración por tipo', () => {
  assert.equal(CvCore.cvNoticeDuration('info'), 5000);
  assert.equal(CvCore.cvNoticeDuration('success'), 5000);
  assert.equal(CvCore.cvNoticeDuration('error'), 8000);
});

test('resultados CV: expansión independiente y persistente', () => {
  let expanded = {};
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-a'), false);

  expanded = CvCore.toggleCvResultExpanded(expanded, 'cv-a');
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-a'), true);
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-b'), false);

  expanded = CvCore.toggleCvResultExpanded(expanded, 'cv-b');
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-a'), true);
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-b'), true);

  expanded = CvCore.toggleCvResultExpanded(expanded, 'cv-a');
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-a'), false);
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-b'), true);

  expanded = CvCore.setCvResultExpanded(expanded, 'cv-c', true);
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-c'), true);
  assert.equal(CvCore.isCvResultExpanded(expanded, 'cv-b'), true);
});

test('resultados CV: puesto y empresa del encabezado', () => {
  assert.equal(CvCore.cvResultRole({
    experience: [{ position: 'Analista', company: 'Empresa Ficticia' }]
  }), 'Analista · Empresa Ficticia');
  assert.equal(CvCore.cvResultRole({
    experience: [{ position: 'No especificado', company: 'Empresa Ficticia' }]
  }), 'Empresa Ficticia');
  assert.equal(CvCore.cvResultRole({ experience: [] }), '');
});

test('errores: sesión expirada, permisos, IA desactivada y red', () => {
  assert.equal(CvCore.normalizeCvError({ status: 401 }).code, 'session_expired');
  assert.equal(CvCore.normalizeCvError({ status: 403 }).code, 'forbidden');
  assert.equal(CvCore.normalizeCvError({ status: 503 }).code, 'ai_disabled');
  assert.equal(CvCore.normalizeCvError({ status: 409 }).code, 'conflict');
  assert.equal(CvCore.normalizeCvError({ code: 'ai_disabled' }).code, 'ai_disabled');
  assert.equal(CvCore.normalizeCvError(new Error('Failed to fetch')).code, 'network_error');
  assert.equal(CvCore.normalizeCvError(new Error('raro')).code, 'unknown');
  assert.equal(CvCore.isSessionExpired({ status: 401 }), true);
  assert.match(CvCore.errorMessage('ai_disabled'), /desactivado/i);
  assert.match(CvCore.errorMessage('schema_invalid'), /incompleto/i);
  assert.match(CvCore.errorMessage('summary_length'), /extensión/i);
  assert.equal(CvCore.isSafeDownloadUrl('https://abc.supabase.co/storage/v1/object/sign/x'), true);
  assert.equal(CvCore.isSafeDownloadUrl('javascript:alert(1)'), false);
  assert.equal(CvCore.isSafeDownloadUrl('http://abc.example/x'), false);
  assert.equal(CvCore.isSafeDownloadUrl('http://localhost:54321/storage/v1/object/sign/x'), true);
});

test('texto: «No especificado» y párrafos del resumen', () => {
  assert.equal(CvCore.displayText(''), 'No especificado');
  assert.equal(CvCore.displayText(null), 'No especificado');
  assert.equal(CvCore.displayText('No especificado'), 'No especificado');
  assert.equal(CvCore.displayText('Texto'), 'Texto');
  assert.equal(CvCore.resultTitle({ candidateName: 'No especificado', fileName: 'cv.pdf' }), 'cv.pdf');
  assert.equal(CvCore.resultTitle({ candidateName: 'Candidata Ficticia', fileName: 'cv.pdf' }), 'Candidata Ficticia');
  assert.deepEqual(CvCore.displayList([]), []);
  assert.deepEqual(CvCore.displayList(['Español']), ['Español']);
  assert.deepEqual(CvCore.summaryParagraphs(''), ['No especificado']);
  assert.deepEqual(CvCore.summaryParagraphs('Uno\n\nDos'), ['Uno', 'Dos']);
  assert.deepEqual(CvCore.summaryParagraphs('Uno\nDos'), ['Uno', 'Dos']);
});

test('tamaño y orden de documentos', () => {
  assert.equal(CvCore.fileSizeLabel(0), '0 B');
  assert.equal(CvCore.fileSizeLabel(2048), '2 KB');
  assert.equal(CvCore.fileSizeLabel(2 * 1024 * 1024), '2,0 MB');
  const sorted = CvCore.sortCvDocuments([
    { id: 'a', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'b', createdAt: '2026-02-01T00:00:00Z' }
  ]);
  assert.deepEqual(sorted.map((item) => item.id), ['b', 'a']);
});

function analysisFact(id, category, field, value, validity, overrides = {}) {
  return Object.assign({
    fact: {
      id: id,
      category: category,
      field: field,
      value: value,
      status: 'explicit',
      unitId: null,
      blockIds: [],
      evidence: []
    },
    validity: validity,
    issueCodes: []
  }, overrides);
}

function analysisFixture(overrides = {}) {
  const result = {
    schema_version: 'cv-analysis-v1',
    units: [
      { id: 'u1', sectionId: 's1', kind: 'experience', pageStart: 1, pageEnd: 1, blockIds: ['b1'], reliability: 'reliable' },
      { id: 'u2', sectionId: 's2', kind: 'education', pageStart: 1, pageEnd: 2, blockIds: ['b2'], reliability: 'heuristic' },
      { id: 'u3', sectionId: 's3', kind: 'skills', pageStart: 2, pageEnd: 2, blockIds: ['b3'], reliability: 'unreliable' }
    ],
    facts: [],
    contradictions: [],
    warnings: [],
    summary: {
      status: 'ok',
      sections: [],
      factIds: [],
      excludedFactIds: []
    }
  };
  return Object.assign({
    id: 'doc-analysis',
    status: 'completed',
    analysisStatus: 'ok',
    analysisResult: result,
    summary: 'Resumen anterior',
    experience: [],
    education: [],
    skills: {},
    additional: {}
  }, overrides);
}

test('análisis CV: ok, todas las categorías y conteos', () => {
  const doc = analysisFixture();
  doc.analysisResult.facts = [
    analysisFact('f1', 'identity', 'full_name', 'Ana Ficticia', 'valid'),
    analysisFact('f2', 'experience', 'company', 'Empresa Ficticia', 'valid', {
      fact: {
        id: 'f2', category: 'experience', field: 'company', value: 'Empresa Ficticia',
        status: 'explicit', unitId: 'u1', blockIds: ['b1'],
        evidence: [
          { blockId: 'b1', page: 1, section: 'Experiencia', text: 'Empresa Ficticia' },
          { blockId: 'b1', page: 1, section: 'Experiencia', text: 'Analista' }
        ]
      }
    }),
    analysisFact('f3', 'education', 'program', 'Administración', 'ambiguous'),
    analysisFact('f4', 'skill', 'technical', 'SQL', 'invalid', { issueCodes: ['unsupported_value'] }),
    analysisFact('f5', 'certification', 'name', 'Certificación A', 'valid'),
    analysisFact('f6', 'course', 'name', 'Curso B', 'valid'),
    analysisFact('f7', 'language', 'name', 'Inglés', 'valid'),
    analysisFact('f8', 'additional', 'note', 'Disponibilidad inmediata', 'not_summarizable')
  ];
  doc.analysisResult.warnings = [{
    code: 'unit_not_reliable', severity: 'warning', message: 'Unidad no fiable.',
    factIds: ['f3'], blockIds: [], unitIds: ['u2']
  }];
  doc.analysisResult.contradictions = [{
    code: 'field_conflict', severity: 'warning', factIds: ['f2'], unitIds: ['u1'], blocking: true
  }];
  doc.analysisResult.summary = {
    status: 'partial',
    sections: [{
      kind: 'experience', heading: 'Experiencia profesional',
      statements: [{ text: 'Empresa Ficticia.', factIds: ['f2'] }]
    }],
    factIds: ['f2'],
    excludedFactIds: ['f4', 'f8']
  };

  const analysis = CvCore.normalizeAnalysis(doc);
  assert.equal(analysis.available, true);
  assert.equal(analysis.statusLabel, 'Análisis correcto');
  assert.deepEqual(analysis.counts, {
    facts: 8, valid: 5, ambiguous: 1, rejected: 2, warnings: 1, contradictions: 1
  });
  assert.equal(analysis.categories.length, 8);
  assert.equal(analysis.categories.find((category) => category.id === 'experience').label, 'Experiencia laboral');
  assert.equal(analysis.categories.find((category) => category.id === 'experience').facts[0].evidence.length, 2);
  assert.equal(analysis.categories.find((category) => category.id === 'skill').facts[0].issues[0].label, 'Valor no respaldado');
  assert.equal(analysis.categories.find((category) => category.id === 'certification').facts[0].fieldLabel, 'Nombre');
  assert.equal(analysis.summary.statusLabel, 'Resumen parcial');
  assert.deepEqual(analysis.summary.factRefs.map((ref) => ref.id), ['f2']);
  assert.deepEqual(analysis.summary.excludedRefs.map((ref) => ref.id), ['f4', 'f8']);
});

test('análisis CV: parcial, sin hechos y sin análisis', () => {
  const partial = analysisFixture({ analysisStatus: 'partial' });
  partial.analysisResult.summary.status = 'partial';
  const partialAnalysis = CvCore.normalizeAnalysis(partial);
  assert.equal(partialAnalysis.statusLabel, 'Análisis parcial');
  assert.equal(partialAnalysis.summary.statusLabel, 'Resumen parcial');

  const empty = analysisFixture();
  empty.analysisResult.summary = {
    status: 'insufficient', sections: [], factIds: [], excludedFactIds: []
  };
  const emptyAnalysis = CvCore.normalizeAnalysis(empty);
  assert.equal(emptyAnalysis.counts.facts, 0);
  assert.deepEqual(emptyAnalysis.categories, []);
  assert.match(
    CvCore.normalizeAnalysis({ status: 'completed', analysisStatus: null, analysisResult: null }).reason,
    /missing/
  );
  assert.equal(CvCore.normalizeAnalysis({}).available, false);
  assert.equal(CvCore.normalizeAnalysis({ analysisStatus: 'ok', analysisResult: null }).reason, 'invalid');
  assert.equal(CvCore.analysisStatusClass('ok'), 'is-ok');
  assert.equal(CvCore.analysisStatusClass('partial'), 'is-partial');
  assert.equal(CvCore.analysisStatusClass(null), 'is-unavailable');
});

test('análisis CV: versiones y estructuras desconocidas no rompen la vista', () => {
  const unsupported = analysisFixture();
  unsupported.analysisResult.schema_version = 'cv-analysis-v99';
  assert.equal(CvCore.normalizeAnalysis(unsupported).reason, 'unsupported');

  const invalid = analysisFixture();
  invalid.analysisResult.facts = 'no-es-un-arreglo';
  const malformedFacts = CvCore.normalizeAnalysis(invalid);
  assert.equal(malformedFacts.available, true);
  assert.equal(malformedFacts.counts.facts, 0);

  const noSummary = analysisFixture();
  delete noSummary.analysisResult.summary;
  const withoutSummary = CvCore.normalizeAnalysis(noSummary);
  assert.equal(withoutSummary.available, true);
  assert.equal(withoutSummary.summary, null);

  const partialWithoutCollections = analysisFixture();
  delete partialWithoutCollections.analysisResult.units;
  delete partialWithoutCollections.analysisResult.warnings;
  delete partialWithoutCollections.analysisResult.contradictions;
  const partial = CvCore.normalizeAnalysis(partialWithoutCollections);
  assert.equal(partial.available, true);
  assert.deepEqual(partial.units, []);
  assert.deepEqual(partial.warnings, []);

  const invalidTop = analysisFixture();
  invalidTop.analysisResult = 'no-es-un-objeto';
  assert.equal(CvCore.normalizeAnalysis(invalidTop).reason, 'invalid');
});

test('análisis CV: unidades, advertencias, contradicciones y datos opcionales', () => {
  const doc = analysisFixture();
  doc.analysisResult.facts = [
    analysisFact('f1', 'experience', 'company', 'Empresa Ficticia', 'valid', {
      fact: {
        id: 'f1', category: 'experience', field: 'company', value: 'Empresa Ficticia',
        status: 'explicit', unitId: 'u1', blockIds: ['b1'], evidence: []
      }
    }),
    analysisFact('f2', 'experience', 'position', 'Analista', 'valid')
  ];
  doc.analysisResult.contradictions = [{
    code: 'field_conflict', severity: 'warning', factIds: ['f1'], unitIds: ['u1'], blocking: true
  }];
  doc.analysisResult.warnings = [{
    code: 'unit_not_reliable', severity: 'warning', factIds: ['f1'], unitIds: ['u1']
  }];
  const analysis = CvCore.normalizeAnalysis(doc);

  assert.equal(analysis.units[0].reliabilityLabel, 'Confiable');
  assert.equal(analysis.units[1].reliabilityLabel, 'Heurística');
  assert.equal(analysis.units[2].reliabilityLabel, 'No confiable');
  assert.equal(analysis.units[0].factCount, 1);
  assert.equal(analysis.categories[0].facts[0].evidence.length, 0);
  assert.equal(analysis.warnings[0].message, 'Unidad no fiable');
  assert.equal(analysis.contradictions[0].blockingLabel, 'Bloqueante');
  assert.deepEqual(analysis.contradictions[0].fields, ['Empresa']);
  assert.equal(typeof analysis.warnings[0].factRefs[0].label, 'string');
});

test('análisis CV: IDs especiales no contaminan prototipos ni duplican conteos', () => {
  const doc = analysisFixture();
  doc.analysisResult.facts = [
    analysisFact('f1', '__proto__', 'name', 'Valor uno', 'desconocida', {
      fact: {
        id: 'f1', category: '__proto__', field: 'name', value: 'Valor uno',
        status: 'explicit', unitId: '__proto__', blockIds: [], evidence: []
      }
    }),
    analysisFact('f1', 'skill', 'technical', 'Valor duplicado', 'valid')
  ];
  doc.analysisResult.warnings = [{
    code: 'unit_not_reliable', severity: 'warning', factIds: ['__proto__'], unitIds: ['__proto__']
  }];

  const analysis = CvCore.normalizeAnalysis(doc);
  assert.equal(analysis.available, true);
  assert.equal(analysis.counts.facts, 1);
  assert.equal(analysis.counts.rejected, 1);
  assert.equal(analysis.categories.find((category) => category.id === 'other').facts.length, 1);
  assert.equal(analysis.units[0].factCount, 0);
  assert.equal(Object.prototype.factCount, undefined);
  assert.equal(analysis.warnings[0].unitRefs[0].label, 'Unidad no disponible');
  assert.equal(analysis.categories.some((category) => category.id === 'identity'), false);
});

test('análisis CV: referencias del resumen incluidas, ausentes e inexistentes', () => {
  const doc = analysisFixture();
  doc.analysisResult.facts = [
    analysisFact('f1', 'experience', 'company', 'Empresa Ficticia', 'valid'),
    analysisFact('f2', 'skill', 'technical', 'SQL', 'valid')
  ];
  doc.analysisResult.summary = {
    status: 'ok',
    sections: [],
    factIds: ['f1', 'f-alt'],
    excludedFactIds: ['f2']
  };

  const analysis = CvCore.normalizeAnalysis(doc);
  assert.deepEqual(analysis.summary.factRefs.map((ref) => ref.id), ['f1', 'f-alt']);
  assert.equal(analysis.summary.factRefs[0].label, 'Empresa Ficticia');
  assert.equal(analysis.summary.factRefs[1].label, 'Hecho no disponible');
  assert.deepEqual(analysis.summary.excludedRefs.map((ref) => ref.id), ['f2']);
  assert.equal(analysis.summary.excludedRefs[0].label, 'SQL');

  doc.analysisResult.summary.factIds = [];
  doc.analysisResult.summary.excludedFactIds = [];
  const empty = CvCore.normalizeAnalysis(doc);
  assert.deepEqual(empty.summary.factRefs, []);
  assert.deepEqual(empty.summary.excludedRefs, []);
});

test('estático: el detalle integra el análisis sin sustituir el resumen anterior', () => {
  const app = read('assets/app.js');
  const styles = read('assets/styles.css');
  const core = read('assets/cv-core.js');

  assert.match(app, /Análisis del CV/);
  assert.match(app, /CvCore\.normalizeAnalysis\(doc\)/);
  assert.match(app, /cvAnalysisFactsHTML/);
  assert.match(app, /cvAnalysisUnitsHTML/);
  assert.match(app, /cvAnalysisWarningsHTML/);
  assert.match(app, /cvAnalysisContradictionsHTML/);
  assert.match(app, /cvAnalysisSummaryHTML/);
  assert.match(app, /Sin evidencia disponible\./);
  assert.match(app, /Sin advertencias registradas\./);
  assert.match(app, /Sin contradicciones registradas\./);
  assert.match(app, /Sin resumen seguro disponible\./);
  assert.match(app, /Hechos incluidos en el resumen:/);
  assert.match(app, /summary\.factRefs\.length/);
  assert.match(app, /Hechos excluidos:/);
  assert.match(app, /esc\(fact\.value\)/);
  assert.match(app, /esc\(item\.text\)/);
  assert.match(app, /esc\(warning\.message\)/);
  assert.match(app, /esc\(unit\.sectionId\)/);
  assert.match(app, /Resumen profesional/);
  assert.match(app, /Experiencia laboral/);
  assert.match(app, /Formación académica/);
  assert.match(app, /Conocimientos y habilidades/);
  assert.match(app, /Información adicional/);
  assert.match(styles, /\.cv-analysis-counts/);
  assert.match(styles, /\.cv-analysis-fact/);
  assert.match(styles, /@media \(max-width: 760px\)[\s\S]*\.cv-analysis-counts/);
  assert.match(core, /ANALYSIS_SCHEMA_VERSION = 'cv-analysis-v1'/);
  assert.match(core, /function normalizeAnalysis/);
});

test('estático: el navegador solo lee cv_documents en la sección CV', () => {
  const cloud = read('assets/cloud.js');
  const app = read('assets/app.js');
  const start = cloud.indexOf('// Resumir CVs');
  const end = cloud.indexOf('function exportData', start);

  assert.ok(start !== -1 && end > start, 'sección CV presente');
  const section = cloud.slice(start, end);
  const reads = [...section.matchAll(/from\(['"]cv_documents['"]\)([\s\S]{0,220})/g)];

  assert.ok(reads.length >= 2, 'debe haber SELECT de cv_documents');
  for (const match of reads) {
    assert.ok(!/\.(insert|update|delete|upsert)\s*\(/.test(match[1]), match[1]);
  }
  assert.ok(reads.some((match) => /\.select/.test(match[1])));
  assert.ok(!/from\(['"]cv_documents['"]\)/.test(app), 'app.js no debe escribir ni leer directo');
});

test('estático: guarda de ruta, nav, iconos y PWA', () => {
  const app = read('assets/app.js');
  const cloud = read('assets/cloud.js');
  const html = read('index.html');
  const sw = read('sw.js');
  const styles = read('assets/styles.css');
  const icons = read('assets/icons.js');
  const manifest = read('manifest.webmanifest');

  for (const fn of ['cv-create', 'cv-process', 'cv-delete', 'cv-download']) {
    assert.ok(cloud.includes(fn), fn);
  }

  assert.match(app, /route\.name === 'cvs' && !CvCore\.canAccessCv\(state\.user\)/);
  assert.match(app, /CvCore\.canAccessCv\(me\) \? navItem\('#\/cvs'/);
  assert.ok(app.includes('function askDeleteCvDocument'));
  assert.ok(app.includes('confirmDialog'));
  assert.ok(cloud.includes('session_expired'));
  assert.ok(cloud.includes('ai_disabled'));

  assert.ok(html.indexOf('assets/cv-core.js') !== -1);
  assert.ok(html.indexOf('assets/cv-core.js') < html.indexOf('assets/app.js'));
  assert.ok(sw.includes('./assets/cv-core.js'));

  const iconNames = new Set(
    [...icons.matchAll(/^\s{4}([A-Za-z0-9_]+):\s*'/gm)].map((match) => match[1])
  );
  assert.ok(iconNames.has('fileText'));
  const cvStart = app.indexOf('// Resumir CVs');
  const cvEnd = app.indexOf('function openPrivateSpaceModal', cvStart);
  const usedIcons = [...new Set(
    [...app.slice(cvStart, cvEnd).matchAll(/icon\('([A-Za-z0-9_]+)'/g)].map((match) => match[1])
  )];
  assert.ok(usedIcons.length > 5);
  for (const name of usedIcons) assert.ok(iconNames.has(name), 'icono ausente: ' + name);

  assert.ok(!app.includes('window.Brand'));
  assert.ok(!icons.includes('window.Brand'));
  assert.ok(!/Sesé|seselogistica/i.test([html, manifest, app, icons].join('\n')));
  assert.ok(![html, styles, sw].join('\n').includes('teams-background'));
});

test('estático: avisos y resultados CV', () => {
  const app = read('assets/app.js');
  const styles = read('assets/styles.css');

  assert.match(app, /data-cv-notice-key/);
  assert.match(app, /CvCore\.cvNoticeDuration/);
  assert.match(app, /clearTimeout\(cvNoticeTimer\)/);
  assert.match(app, /classList\.add\('is-leaving'\)/);
  assert.match(app, /state\.cv\.noticeKey/);
  assert.match(app, /String\(state\.cv\.noticeKey\) === key/);
  assert.match(styles, /\.cv-notice\.is-leaving/);

  assert.match(app, /let processedCount = 0/);
  assert.match(app, /processedCount \+= 1/);
  assert.match(app, /CvCore\.cvBatchNotice\(processedCount, failed\)/);
  assert.match(app, /CvCore\.cvBatchNotice\(1, false\)/);

  assert.match(app, /data-action="cv-result-toggle"/);
  assert.match(app, /aria-expanded="/);
  assert.match(app, /aria-controls="/);
  assert.match(app, /cv-result-body/);
  assert.match(app, /\(expanded \? '' : ' hidden'\)/);
  assert.match(app, /body\.hidden = !expanded/);
  assert.match(app, /button\.setAttribute\('aria-expanded'/);
  assert.match(app, /Sin experiencia identificada\./);
  assert.match(app, /Sin formación identificada\./);
  assert.match(app, /Sin conocimientos identificados\./);
  assert.match(app, /Sin información adicional\./);
  assert.match(app, /state\.cv\.expanded = \{\}/);
  assert.match(app, /CvCore\.toggleCvResultExpanded/);
  assert.match(app, /CvCore\.setCvResultExpanded\(state\.cv\.expanded, id, true\)/);

  const tabStart = app.indexOf("case 'cv-tab':");
  const tabEnd = app.indexOf("case 'cv-pick':", tabStart);
  assert.ok(tabStart !== -1 && tabEnd > tabStart);
  assert.doesNotMatch(app.slice(tabStart, tabEnd), /expanded\s*=\s*\{\}/);

  const downloadStart = app.indexOf("case 'cv-download':");
  const deleteStart = app.indexOf("case 'cv-delete':");
  assert.ok(downloadStart !== -1 && deleteStart > downloadStart);
  assert.doesNotMatch(app.slice(downloadStart, deleteStart), /toggleCvResultExpanded/);

  const viewStart = app.indexOf("case 'cv-view':", deleteStart);
  assert.ok(viewStart > deleteStart);
  assert.doesNotMatch(app.slice(deleteStart, viewStart), /toggleCvResultExpanded/);
});

test('estático: dimensiones de los iconos PWA', () => {
  const pngSize = (file) => {
    const bytes = fs.readFileSync(path.join(root, file));
    assert.deepEqual(
      bytes.subarray(0, 8),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  };

  assert.deepEqual(pngSize('assets/pwa/icon-192.png'), [192, 192]);
  assert.deepEqual(pngSize('assets/pwa/icon-512.png'), [512, 512]);
  assert.deepEqual(pngSize('assets/pwa/icon-maskable-512.png'), [512, 512]);
  assert.deepEqual(pngSize('assets/pwa/apple-touch-icon.png'), [180, 180]);
});

test('estático: identidad neutra en documentación e instrucciones', () => {
  const trackedIdentityFiles = [
    'AGENTS.md',
    'README.md',
    'SECURITY.md',
    'NOTIFICATIONS.md',
    'supabase/schema.sql',
    'supabase/functions/.env.example',
    'supabase/functions/notify-teams/index.ts'
  ];
  // .opencode/ es configuración local ignorada por Git; se revisa si existe.
  const localIdentityFiles = [
    '.opencode/README.md',
    '.opencode/agents/portal.md',
    '.opencode/agents/portal-backend.md',
    '.opencode/agents/portal-frontend.md',
    '.opencode/agents/portal-reviewer.md',
    '.opencode/agents/portal-scout.md',
    '.opencode/skills/portal-arquitectura/SKILL.md',
    '.opencode/skills/pwa-release/SKILL.md',
    '.opencode/skills/ui-marca/SKILL.md'
  ].filter((file) => fs.existsSync(path.join(root, file)));
  const corporate = /Sesé|SESE|seselogistica|tareas-sese|Grupo CC|Logística Grupo/i;

  for (const file of trackedIdentityFiles.concat(localIdentityFiles)) {
    assert.ok(!corporate.test(read(file)), 'referencia corporativa en ' + file);
  }

  // El pase de visitante es un documento operativo y debe conservarse.
  const splanDoc = read('SPLAN.md');
  const splanCode = read('assets/splan.js');
  assert.ok(splanDoc.includes('PASE DE VISITANTE INTERNATIONAL'));
  assert.ok(splanDoc.includes('Logo de International'));
  assert.ok(splanCode.includes('PASE DE VISITANTE INTERNATIONAL'));
  assert.ok(splanCode.includes('alt="International"'));
  assert.ok(splanCode.includes("doc.text('INTERNATIONAL'"));
  assert.ok(!corporate.test(splanDoc));
  assert.ok(!corporate.test(splanCode));
});

test('permisos CV: solo admin RH administra; el miembro solo consulta', () => {
  const admin = { active: true, department: 'hr', role: 'admin', isSuperAdmin: false };
  const member = { active: true, department: 'hr', role: 'member', isSuperAdmin: false };
  const superadmin = { active: true, department: 'hr', role: 'admin', isSuperAdmin: true };
  assert.equal(CvCore.canManageCv(admin), true);
  assert.equal(CvCore.canManageCv(member), false);
  assert.equal(CvCore.canManageCv(superadmin), false);
  assert.equal(CvCore.canAccessCv(member), true);
  assert.equal(CvCore.canManageCv(null), false);
});

test('normaliza cv-profile-v2 sin exponer evidencia ni identificadores internos', () => {
  const doc = {
    analysisProfile: {
      schema_version: 'cv-profile-v2',
      candidate: {
        full_name: 'Ana María Pérez',
        age: 35,
        email: 'ana@example.test',
        phone: '+52 55 1234 5678',
        location: 'Ciudad de México'
      },
      summary: 'Línea uno.\nLínea dos.\nLínea tres.',
      experience: [{
        company: 'Ficosa North America, S.A. de C.V.',
        position: 'Analista de datos',
        type: 'formal',
        period: 'Enero 2020 - Diciembre 2024',
        responsibilities: ['Informes'],
        activities: ['Revisión'],
        tools: ['Excel']
      }],
      education: [{
        institution: 'Universidad Nacional Autónoma de México',
        program: 'Administración',
        level: 'Licenciatura',
        period: '2015 - 2019',
        status: null
      }],
      skills: {
        technical: ['SQL'],
        professional: ['Gestión documental'],
        tools: ['Power BI']
      },
      languages: [{ name: 'Inglés', level: 'B2' }],
      certifications: [{ name: 'Certificación ficticia', institution: 'Instituto ficticio', date: '2022' }],
      courses: [{ name: 'Curso ficticio', institution: 'Academia ficticia', date: '2023' }],
      additional: {
        availability: 'Inmediata',
        mobility: null,
        driver_license: null,
        salary_expectation: null,
        achievements: []
      }
    }
  };

  const profile = CvCore.normalizeProfile(doc);
  assert.equal(profile.available, true);
  assert.equal(profile.candidate.full_name, 'Ana María Pérez');
  assert.equal(profile.candidate.age, 35);
  assert.equal(profile.experience[0].typeLabel, 'Formal');
  assert.equal(profile.experience[0].period, 'Enero 2020 - Diciembre 2024');
  assert.deepEqual(profile.experience[0].responsibilities, ['Informes']);
  assert.deepEqual(profile.skills.tools, ['Power BI']);
  assert.equal(profile.languages[0].level, 'B2');
  assert.equal(profile.certifications[0].institution, 'Instituto ficticio');
  assert.equal(profile.courses[0].name, 'Curso ficticio');
  assert.equal(profile.additional.availability, 'Inmediata');
  assert.ok(!JSON.stringify(profile).includes('evidence'));
  assert.ok(!JSON.stringify(profile).includes('factIds'));
  assert.equal(CvCore.resultTitle(doc), 'Ana María Pérez');
});

test('perfil ausente o inválido devuelve una vista vacía compatible', () => {
  const missing = CvCore.normalizeProfile({ status: 'completed', summary: 'Legacy', experience: [] });
  assert.equal(missing.available, false);
  assert.equal(missing.candidate.full_name, null);
  assert.deepEqual(missing.experience, []);
  assert.deepEqual(missing.skills, { technical: [], professional: [], tools: [] });

  const invalid = CvCore.normalizeProfile({ analysisProfile: { schema_version: 'cv-profile-v1' } });
  assert.equal(invalid.available, false);
  assert.equal(CvCore.resultTitle({ analysisProfile: invalid, candidateName: 'Nombre legacy' }), 'Nombre legacy');
});

function overrideBaseProfile() {
  return {
    schema_version: 'cv-profile-v2',
    candidate: {
      full_name: 'Ana Original',
      age: 30,
      email: 'ana@example.test',
      phone: '+52 55 1234 5678',
      location: 'Ciudad de México'
    },
    summary: 'Resumen original',
    experience: [{
      company: 'Acme Corp',
      position: 'Data Analyst',
      type: 'formal',
      period: 'Enero 2020 - Diciembre 2024',
      responsibilities: ['Build reports'],
      activities: ['Review metrics'],
      tools: ['Power BI']
    }],
    education: [{
      institution: 'Universidad Ficticia',
      program: 'Business Administration',
      level: 'Bachelor Degree',
      period: '2015 - 2019',
      status: null
    }],
    skills: {
      technical: ['SQL'],
      professional: ['Gestión documental'],
      tools: ['Power BI']
    },
    languages: [{ name: 'Inglés', level: 'B2' }],
    certifications: [{ name: 'Cloud Fundamentals', institution: 'Acme Institute', date: '2024' }],
    courses: [{ name: 'Safety Training', institution: 'Acme Academy', date: '2023' }],
    additional: {
      availability: 'Inmediata',
      mobility: null,
      driver_license: null,
      salary_expectation: null,
      achievements: []
    }
  };
}

test('perfil: combina profile_overrides con analysis_profile sin modificar el original', () => {
  const analysisProfile = overrideBaseProfile();
  const doc = {
    analysisProfile: analysisProfile,
    profileOverrides: {
      'candidate.full_name': 'Ana Corregida',
      'candidate.email': null,
      'summary': '',
      'experience.0.position': 'Analista de datos',
      'experience.0.responsibilities': [],
      'education.0.program': 'Administración de Empresas',
      'skills.tools': [],
      'languages.0.level': 'C1',
      'certifications.0.institution': null,
      'additional.availability': 'Inmediata',
      'unknown.field': 'ignorado',
      'experience.5.position': 'No debe agregarse'
    }
  };

  const profile = CvCore.normalizeProfile(doc);
  assert.equal(profile.candidate.full_name, 'Ana Corregida');
  assert.equal(profile.candidate.email, null);
  assert.equal(profile.summary, '');
  assert.equal(profile.experience.length, 1);
  assert.equal(profile.experience[0].position, 'Analista de datos');
  assert.equal(profile.experience[0].company, 'Acme Corp');
  assert.deepEqual(profile.experience[0].responsibilities, []);
  assert.deepEqual(profile.experience[0].tools, ['Power BI']);
  assert.equal(profile.education[0].program, 'Administración de Empresas');
  assert.equal(profile.education[0].institution, 'Universidad Ficticia');
  assert.deepEqual(profile.skills.tools, []);
  assert.deepEqual(profile.skills.technical, ['SQL']);
  assert.deepEqual(profile.languages, [{ name: 'Inglés', level: 'C1' }]);
  assert.equal(profile.certifications[0].institution, null);
  assert.equal(profile.certifications[0].name, 'Cloud Fundamentals');
  assert.equal(profile.additional.availability, 'Inmediata');

  assert.equal(analysisProfile.candidate.full_name, 'Ana Original');
  assert.equal(analysisProfile.candidate.email, 'ana@example.test');
  assert.equal(analysisProfile.summary, 'Resumen original');
  assert.equal(analysisProfile.experience[0].position, 'Data Analyst');
  assert.deepEqual(analysisProfile.experience[0].responsibilities, ['Build reports']);
  assert.ok(!JSON.stringify(profile).includes('unknown.field'));
  assert.equal(CvCore.profileOverrideCount(doc.profileOverrides), 12);

  const clearedName = CvCore.normalizeProfile({
    analysisProfile: overrideBaseProfile(),
    profileOverrides: { 'candidate.full_name': null },
    candidateName: 'Ana Original',
    fileName: 'cv.pdf'
  });
  assert.equal(clearedName.candidate.full_name, null);
  assert.equal(CvCore.resultTitle({
    analysisProfile: overrideBaseProfile(),
    profileOverrides: { 'candidate.full_name': null },
    candidateName: 'Ana Original',
    fileName: 'cv.pdf'
  }), 'cv.pdf');
});

test('perfil: diffProfileOverrides guarda solo cambios y permite limpiar valores', () => {
  const original = CvCore.normalizeProfile({ analysisProfile: overrideBaseProfile() });
  const edited = JSON.parse(JSON.stringify(original));
  edited.candidate.phone = '+52 55 0000 0000';
  edited.candidate.email = null;
  edited.summary = '';
  edited.experience[0].position = 'Analista senior';
  edited.experience[0].responsibilities = ['Elaborar informes'];
  edited.skills.tools = [];

  const overrides = CvCore.diffProfileOverrides(original, edited);
  assert.deepEqual(overrides, {
    'candidate.email': null,
    'candidate.phone': '+52 55 0000 0000',
    'summary': '',
    'experience.0.position': 'Analista senior',
    'experience.0.responsibilities': ['Elaborar informes'],
    'skills.tools': []
  });
  assert.equal(CvCore.profileOverridesEqual(overrides, overrides), true);
  assert.equal(CvCore.profileOverridesEqual(overrides, {}), false);
  assert.equal(CvCore.profileOverridesEqual({}, {}), true);

  const merged = CvCore.normalizeProfile({ analysisProfile: overrideBaseProfile(), profileOverrides: overrides });
  assert.equal(merged.candidate.email, null);
  assert.equal(merged.candidate.phone, '+52 55 0000 0000');
  assert.equal(merged.summary, '');
  assert.equal(merged.experience[0].position, 'Analista senior');
  assert.deepEqual(merged.experience[0].responsibilities, ['Elaborar informes']);
  assert.equal(merged.experience[0].company, 'Acme Corp');
  assert.deepEqual(merged.skills.tools, []);
  assert.deepEqual(merged.skills.technical, ['SQL']);

  // Sin ajustes o con valores nulos no se inventan entradas ni se altera el original.
  const editable = CvCore.applyProfileOverrides(original, { 'experience.0.responsibilities': [] }, { keepEmpty: true });
  assert.equal(editable.experience.length, original.experience.length);
  assert.deepEqual(editable.experience[0].responsibilities, []);
  assert.equal(original.experience[0].responsibilities.length, 1);
});

test('perfil: etiquetas de auditoría legibles y valores formateados', () => {
  assert.equal(CvCore.profileOverrideLabel('candidate.full_name'), 'Nombre completo');
  assert.equal(CvCore.profileOverrideLabel('experience.0.position'), 'Experiencia 1: Puesto');
  assert.equal(CvCore.profileOverrideLabel('certifications.0.institution'), 'Certificación 1: Institución');
  assert.equal(CvCore.profileOverrideLabel('campo.desconocido'), 'Campo del perfil');
  assert.equal(CvCore.formatProfileAuditValue(null), 'Vacío');
  assert.equal(CvCore.formatProfileAuditValue(''), 'Vacío');
  assert.equal(CvCore.formatProfileAuditValue([]), 'Sin elementos');
  assert.equal(CvCore.formatProfileAuditValue(['A', 'B']), 'A, B');
  assert.equal(CvCore.formatProfileAuditValue('Texto'), 'Texto');
});

test('reemplazo: solo el CV vigente se puede reemplazar y no admite dos a la vez', () => {
  const old = {
    id: 'old',
    candidateId: 'candidate-1',
    status: 'completed',
    isCurrent: true,
    replacesDocumentId: null,
    errorCode: ''
  };
  assert.equal(CvCore.canReplaceCv(old, [old]), true);
  assert.equal(CvCore.canReplaceCv({ ...old, status: 'pending' }, [old]), false);
  assert.equal(CvCore.canReplaceCv({ ...old, status: 'processing' }, [old]), false);
  assert.equal(CvCore.canReplaceCv({ ...old, errorCode: 'delete_pending' }, [old]), false);
  assert.equal(CvCore.canReplaceCv({ ...old, isCurrent: false }, [old]), false);

  const pending = {
    id: 'new',
    candidateId: 'candidate-1',
    status: 'pending',
    isCurrent: false,
    replacesDocumentId: 'old',
    errorCode: ''
  };
  assert.equal(CvCore.hasActiveCvReplacement([old, pending], 'candidate-1', 'old'), true);
  assert.equal(CvCore.canReplaceCv(old, [old, pending]), false);
  assert.equal(CvCore.canReplaceCv({ ...old, status: 'error' }, []), true);
});

test('reemplazo: etiquetas legibles y avisos de limpieza pendiente', () => {
  assert.equal(CvCore.cvDocumentLabel({ isCurrent: true, status: 'completed', errorCode: '' }), 'CV vigente');
  assert.equal(CvCore.cvDocumentLabel({ isCurrent: false, status: 'pending', replacesDocumentId: 'old', errorCode: '' }), 'Reemplazo pendiente');
  assert.equal(CvCore.cvDocumentLabel({ isCurrent: false, status: 'processing', replacesDocumentId: 'old', errorCode: '' }), 'Reemplazo en proceso');
  assert.equal(CvCore.cvDocumentLabel({ isCurrent: false, status: 'error', replacesDocumentId: 'old', errorCode: 'delete_pending_upload' }), 'Reemplazo pendiente de limpieza');
  assert.equal(CvCore.cvDocumentLabel({ isCurrent: false, status: 'error', replacesDocumentId: null, errorCode: 'delete_pending' }), 'Archivo anterior pendiente de eliminación');
  assert.equal(CvCore.cvDocumentLabel({ isCurrent: false, status: 'error', replacesDocumentId: 'old', errorCode: 'extract_failed' }), 'Reemplazo rechazado');
  assert.match(CvCore.errorMessage('replacement_conflict'), /reemplazo en curso/);
  assert.match(CvCore.errorMessage('replacement_failed'), /No se pudo confirmar/);
  assert.match(CvCore.errorMessage('replacement_unavailable'), /migración/);
});
