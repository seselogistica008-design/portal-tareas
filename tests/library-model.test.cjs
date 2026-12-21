'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

function assertList(actual, expected, message) {
  assert.deepEqual(Array.from(actual), expected, message);
}

function loadPortalLibrary() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/library-model.js'), 'utf8'), sandbox);
  return sandbox.window.PortalLibrary;
}

function setup(initial) {
  const data = Object.assign({ folders: [], categories: [], documents: [], folderMap: {} }, initial || {});
  const calls = { folders: [], categories: 0, documents: 0, folder: [] };
  const api = loadPortalLibrary().create({
    escapeHtml,
    icon: (name, size) => '[' + name + ':' + size + ']',
    isSuperAdmin: (user) => !!(user && user.isSuperAdmin),
    getFolders(department, categoryId) {
      calls.folders.push([department, categoryId]);
      return data.folders;
    },
    getCategories() { calls.categories += 1; return data.categories; },
    getDocuments() { calls.documents += 1; return data.documents; },
    getFolder(id) { calls.folder.push(id); return data.folderMap[id] || null; }
  });
  return { api, calls, data };
}

test('etiquetas de departamento y ámbito conservan los textos de la vista', () => {
  const { api } = setup();
  assert.equal(api.departmentLabel('hr'), 'Recursos Humanos');
  assert.equal(api.departmentLabel('it'), 'Sistemas');
  assert.equal(api.departmentLabel('general'), 'General');
  assert.equal(api.departmentLabel(undefined), 'General');
  assert.equal(api.scopeLabel('all'), 'Todos');
  assert.equal(api.scopeLabel('hr'), 'Recursos Humanos');
  assert.equal(api.scopeLabel(undefined), 'General');
});

test('allowedDepartments respeta superadmin, área propia y usuario ausente', () => {
  const { api } = setup();
  assertList(api.allowedDepartments(null), ['general']);
  assertList(api.allowedDepartments({ department: 'general' }), ['general']);
  assertList(api.allowedDepartments({ department: 'it' }), ['general', 'it']);
  assertList(api.allowedDepartments({ department: 'hr' }), ['general', 'hr']);
  assertList(api.allowedDepartments({ department: 'otro' }), ['general']);
  assertList(api.allowedDepartments({ department: 'it', isSuperAdmin: true }), ['general', 'it', 'hr']);
});

test('canManageDepartment exige usuario activo, ámbito concreto y administración del área', () => {
  const { api } = setup();
  assert.equal(api.canManageDepartment(null, 'it'), false);
  assert.equal(api.canManageDepartment({ active: false, role: 'admin', department: 'it' }, 'it'), false);
  assert.equal(api.canManageDepartment({ active: true, role: 'admin', department: 'it' }, null), false);
  assert.equal(api.canManageDepartment({ active: true, role: 'admin', department: 'it' }, 'all'), false);
  assert.equal(api.canManageDepartment({ active: true, role: 'admin', department: 'it' }, 'it'), true);
  assert.equal(api.canManageDepartment({ active: true, role: 'admin', department: 'it' }, 'hr'), false);
  assert.equal(api.canManageDepartment({ active: true, role: 'admin', department: 'general' }, 'general'), false);
  assert.equal(api.canManageDepartment({ active: true, role: 'member', department: 'hr' }, 'hr'), false);
  assert.equal(api.canManageDepartment({ active: true, role: 'admin', department: 'hr', isSuperAdmin: true }, 'general'), true);
});

test('folderPath construye la ruta desde la raíz, usa el lector por defecto y limita ciclos', () => {
  const chain = {
    a: { id: 'a', name: 'A', parentId: 'b' },
    b: { id: 'b', name: 'B', parentId: null }
  };
  const { api, calls } = setup({ folderMap: chain });
  assertList(api.folderPath('a').map((folder) => folder.id), ['b', 'a']);
  assert.deepEqual(calls.folder, ['a', 'b']);
  assertList(api.folderPath(null), []);

  const cycle = {
    x: { id: 'x', parentId: 'y' },
    y: { id: 'y', parentId: 'x' }
  };
  const cyclic = setup({ folderMap: cycle }).api;
  assert.equal(cyclic.folderPath('x').length, 20);

  const custom = [];
  const found = api.folderPath('z', (id) => { custom.push(id); return id === 'z' ? { id: 'z', parentId: null } : null; });
  assertList(found.map((folder) => folder.id), ['z']);
  assert.deepEqual(custom, ['z']);
});

test('folderOptionsHTML conserva orden, selección, escape, huérfanas y profundidad máxima', () => {
  const folders = [
    { id: 'a', name: 'A & B', parentId: null },
    { id: 'b', name: 'B <hija>', parentId: 'a' },
    { id: 'c', name: 'C', parentId: null },
    { id: 'orphan', name: 'Huérfana', parentId: 'missing' }
  ];
  const { api, calls } = setup({ folders });
  const html = api.folderOptionsHTML('general', 'c1', 'b', 'Raíz & base');
  assert.equal(html,
    '<option value="">Raíz &amp; base</option>' +
    '<option value="a">A &amp; B</option>' +
    '<option value="b" selected>— B &lt;hija&gt;</option>' +
    '<option value="c">C</option>');
  assert.equal(html.includes('Huérfana'), false);
  assert.deepEqual(calls.folders, [['general', 'c1']]);

  const deep = [];
  for (let i = 0; i < 11; i++) deep.push({ id: 'f' + i, name: 'F' + i, parentId: i ? 'f' + (i - 1) : null });
  const deepHtml = setup({ folders: deep }).api.folderOptionsHTML('general', '', null, '');
  const last = deepHtml.match(/<option value="f10">([^<]*)<\/option>/)[1];
  assert.equal(last.startsWith('— '.repeat(8)), true);
  assert.equal(last.startsWith('— '.repeat(9)), false);
});

test('opciones de departamento, ámbito y categoría conservan listas y estados vacíos', () => {
  const { api, calls } = setup({ categories: [{ id: 'c&1', name: 'Manuales < RH' }] });
  assert.equal(api.departmentOptionsHTML('it', ['general', 'it']),
    '<option value="general">General</option><option value="it" selected>Sistemas</option>');
  assert.equal(api.departmentOptionsHTML(null, []),
    '<option value="general">General</option><option value="it">Sistemas</option><option value="hr">Recursos Humanos</option>');
  assert.equal(api.scopeOptionsHTML('all', ['general', 'hr']),
    '<option value="all" selected>Todos</option><option value="general">General</option><option value="hr">Recursos Humanos</option>');
  assert.equal(api.scopeOptionsHTML('general', ['general']), '<option value="general" selected>General</option>');
  assert.equal(api.categoryOptionsHTML('c&1'),
    '<option value="c&amp;1" selected>Manuales &lt; RH</option>');
  assert.equal(calls.categories, 1);

  const empty = setup().api;
  assert.equal(empty.categoryOptionsHTML(null), '<option value="">Sin categorías</option>');
});

test('breadcrumbHTML usa la ruta y los iconos de la vista', () => {
  const { api } = setup({
    folderMap: {
      a: { id: 'a', name: 'A & B', parentId: 'b' },
      b: { id: 'b', name: 'B', parentId: null }
    }
  });
  assert.equal(api.breadcrumbHTML('a'),
    '<nav class="library-breadcrumb" aria-label="Ruta de carpetas">' +
      '<button type="button" data-action="library-folder" data-id="">[folder:14] Biblioteca</button>' +
      '<span class="library-crumb-sep">/</span><button type="button" data-action="library-folder" data-id="b">B</button>' +
      '<span class="library-crumb-sep">/</span><button type="button" data-action="library-folder" data-id="a">A &amp; B</button>' +
    '</nav>');
});

test('folderCardsHTML usa conteos provistos y solo consulta documentos cuando faltan', () => {
  const folders = [{ id: 'f1', name: 'Uno & <1>' }, { id: 'f2', name: 'Dos' }];
  const { api, calls } = setup({
    folders,
    documents: [
      { id: 'd1', folderId: 'f1' },
      { id: 'd2', folderId: 'f1' },
      { id: 'd3', folderId: 'f2' }
    ]
  });
  const withCounts = api.folderCardsHTML(folders, new Map([['f1', 2]]));
  assert.equal(withCounts,
    '<div class="library-folders">' +
      '<button type="button" class="library-folder-card" data-action="library-folder" data-id="f1">' +
        '<span class="library-folder-icon">[folder:20]</span><span class="library-folder-name">Uno &amp; &lt;1&gt;</span><span class="count-pill">2</span>' +
      '</button>' +
      '<button type="button" class="library-folder-card" data-action="library-folder" data-id="f2">' +
        '<span class="library-folder-icon">[folder:20]</span><span class="library-folder-name">Dos</span>' +
      '</button>' +
    '</div>');
  assert.equal(calls.documents, 0);

  const withoutCounts = api.folderCardsHTML(folders, null);
  assert.equal(withoutCounts.includes('<span class="count-pill">2</span>'), true);
  assert.equal(withoutCounts.includes('library-folder-name">Dos</span><span class="count-pill">1</span>'), true);
  assert.equal(calls.documents, 2, 'se conserva una lectura por carpeta cuando no hay conteos');
});

test('isPdfVersion acepta mime PDF o extensión .pdf sin distinguir mayúsculas', () => {
  const { api } = setup();
  assert.equal(api.isPdfVersion(null), false);
  assert.equal(api.isPdfVersion({ mimeType: 'application/pdf', fileName: 'x.bin' }), true);
  assert.equal(api.isPdfVersion({ mimeType: 'text/plain', fileName: 'Acta.PDF' }), true);
  assert.equal(api.isPdfVersion({ mimeType: 'text/plain', fileName: 'acta.pdf.txt' }), false);
});

test('el contrato es inmutable y las mutaciones de datos se reflejan en la siguiente llamada', () => {
  const { api, data } = setup({ categories: [{ id: 'c1', name: 'Uno' }] });
  assert.equal(Object.isFrozen(api), true);
  assert.deepEqual(Object.keys(api).sort(), [
    'allowedDepartments', 'breadcrumbHTML', 'canManageDepartment', 'categoryOptionsHTML',
    'departmentLabel', 'departmentOptionsHTML', 'folderCardsHTML', 'folderOptionsHTML',
    'folderPath', 'isPdfVersion', 'scopeLabel', 'scopeOptionsHTML'
  ]);
  assert.equal(api.categoryOptionsHTML(null).includes('Uno'), true);
  data.categories = [{ id: 'c2', name: 'Dos' }];
  assert.equal(api.categoryOptionsHTML(null).includes('Dos'), true);
  assert.equal(api.categoryOptionsHTML(null).includes('Uno'), false);
});

test('integración: el módulo se carga antes de app.js y se precarga para offline', () => {
  const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const bootstrap = fs.readFileSync(path.join(ROOT, 'assets/test-bootstrap.js'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(index.indexOf('assets/library-model.js') !== -1);
  assert.ok(index.indexOf('assets/library-model.js') < index.indexOf('assets/app.js'));
  assert.ok(bootstrap.indexOf("'assets/library-model.js'") !== -1);
  assert.ok(bootstrap.indexOf("'assets/library-model.js'") < bootstrap.indexOf("'assets/app.js'"));
  assert.ok(sw.includes("'./assets/library-model.js'"));
  const cacheVersion = sw.match(/CACHE_VERSION = 'portal-tareas-v(\d+)'/);
  assert.ok(cacheVersion && Number(cacheVersion[1]) >= 204);
});
