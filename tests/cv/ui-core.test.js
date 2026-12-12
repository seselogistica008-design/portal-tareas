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
  assert.equal(CvCore.canRetryCv({ status: 'completed', attempts: 1 }), false);
  assert.equal(CvCore.isDeletePending('delete_pending'), true);
  assert.equal(CvCore.isDeletePending('delete_pending_upload'), true);
  assert.equal(CvCore.isDeletePending('extract_failed'), false);
  assert.match(CvCore.errorMessage('delete_pending_upload'), /URL de subida/i);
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
