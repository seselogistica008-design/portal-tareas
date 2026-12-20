'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}
const STATUSES = [
  { id: 'todo', name: 'Pendiente', color: '#64748b' },
  { id: 'doing', name: 'En progreso', color: '#3b82f6' },
  { id: 'review', name: 'En revisión', color: '#f59e0b' },
  { id: 'done', name: 'Completada', color: '#10b981' }
];
const PRIORITIES = [
  { id: 'low', name: 'Baja', color: '#94a3b8' },
  { id: 'medium', name: 'Media', color: '#3b82f6' },
  { id: 'high', name: 'Alta', color: '#f59e0b' },
  { id: 'urgent', name: 'Urgente', color: '#ef4444' }
];

function fakeElement(id) {
  let html = '';
  return {
    id,
    writes: 0,
    childNodes: [],
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = String(value);
      this.writes += 1;
      this.childNodes = html ? [{ nodeType: 1, html }] : [];
    },
    textContent: ''
  };
}

function loadApp() {
  const elements = {
    app: fakeElement('app'),
    'modal-root': fakeElement('modal-root'),
    'toast-root': fakeElement('toast-root'),
    'board-results': fakeElement('board-results'),
    'list-results': fakeElement('list-results'),
    'resources-results': fakeElement('resources-results'),
    'library-browser': fakeElement('library-browser')
  };
  const document = {
    readyState: 'loading',
    documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute() { return null; } },
    getElementById(id) { return elements[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    createElement() { return fakeElement('created'); },
    body: fakeElement('body'),
    title: ''
  };
  const users = {
    u1: { id: 'u1', name: 'Ana', role: 'member', department: 'general', active: true, avatar: null, avatarPreset: null },
    u2: { id: 'u2', name: 'Beto', role: 'admin', department: 'it', active: true, avatar: null, avatarPreset: null }
  };
  const tasks = [
    { id: 't1', title: 'Informe mensual', description: 'Preparar informe', status: 'todo', priority: 'high', department: 'general', createdBy: 'u1', assigneeIds: ['u1'], createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', comments: [] },
    { id: 't2', title: 'Plan de trabajo', description: 'Revisar plan', status: 'doing', priority: 'medium', department: 'general', createdBy: 'u1', assigneeIds: ['u2'], createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z', comments: [{}] },
    { id: 't3', title: 'Guía interna', description: 'Documento', status: 'done', priority: 'low', department: 'general', createdBy: 'u2', assigneeIds: [], createdAt: '2026-12-03T10:00:00.000Z', updatedAt: '2026-12-03T10:00:00.000Z', comments: [] }
  ];
  const resources = Array.from({ length: 12 }, (_, i) => ({
    id: 'r' + (i + 1),
    title: 'Recurso ' + (i + 1) + (i % 3 === 0 ? ' guía' : ''),
    url: 'https://example.com/' + (i + 1),
    description: 'Descripción ' + (i + 1),
    category: i % 2 ? 'Sistemas' : 'General',
    audience: i % 4 === 0 ? 'everyone' : i % 4 === 1 ? 'hr' : i % 4 === 2 ? 'it' : 'both',
    createdBy: i % 2 ? 'u2' : 'u1',
    createdAt: '2026-12-' + String((i % 9) + 1).padStart(2, '0') + 'T10:00:00.000Z'
  }));
  const favorites = ['r2', 'r5', 'r7', 'r11'];
  const categories = [{ id: 'c1', name: 'Manuales' }];
  const folders = [
    { id: 'f1', name: 'Operaciones', department: 'general', categoryId: 'c1', parentId: null },
    { id: 'f2', name: 'Guias', department: 'general', categoryId: 'c1', parentId: null }
  ];
  const documents = [
    { id: 'd1', title: 'Guía de ingreso', description: 'Pasos', categoryId: 'c1', department: 'general', folderId: 'f1', createdBy: 'u1', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-05T10:00:00.000Z' },
    { id: 'd2', title: 'Plan operativo', description: 'Detalle', categoryId: 'c1', department: 'general', folderId: 'f2', createdBy: 'u2', createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z' },
    { id: 'd3', title: 'Manual de sistemas', description: 'IT', categoryId: 'c1', department: 'it', folderId: null, createdBy: 'u2', createdAt: '2026-12-03T10:00:00.000Z', updatedAt: '2026-12-03T10:00:00.000Z' }
  ];
  const versions = {
    d1: { id: 'v1', documentId: 'd1', versionNumber: 2, fileName: 'guia-ingreso.pdf', mimeType: 'application/pdf', sizeBytes: 2048 },
    d2: { id: 'v2', documentId: 'd2', versionNumber: 1, fileName: 'plan.docx', mimeType: 'application/msword', sizeBytes: 1024 },
    d3: { id: 'v3', documentId: 'd3', versionNumber: 1, fileName: 'manual.pdf', mimeType: 'application/pdf', sizeBytes: 4096 }
  };

  const counters = {
    updateHTML: 0,
    getTasks: 0,
    getResources: 0,
    getResourceFavorites: 0,
    isResourceFavorite: 0,
    getLibraryDocuments: 0,
    getCurrentLibraryVersion: 0
  };

  const DB = {
    escapeHtml,
    STATUSES,
    PRIORITIES,
    AVATAR_COLORS: [],
    getSessionUser() { return null; },
    getUser(id) { return users[id] || null; },
    getUsers() { return Object.values(users); },
    getTasks() { counters.getTasks += 1; return tasks; },
    getResources() { counters.getResources += 1; return resources; },
    getResourceFavorites() { counters.getResourceFavorites += 1; return favorites; },
    isResourceFavorite(id) { counters.isResourceFavorite += 1; return favorites.indexOf(id) !== -1; },
    getLibraryCategories() { return categories; },
    getLibraryCategory(id) { return categories.find((category) => category.id === id) || null; },
    getLibraryFolders(department, categoryId) {
      return folders
        .filter((folder) => (!department || folder.department === department) && (!categoryId || folder.categoryId === categoryId))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    },
    getLibraryFolder(id) { return folders.find((folder) => folder.id === id) || null; },
    getLibraryDocuments() { counters.getLibraryDocuments += 1; return documents; },
    getCurrentLibraryVersion(documentId) { counters.getCurrentLibraryVersion += 1; return versions[documentId] || null; },
    isReady() { return false; },
    isAuthenticated() { return false; }
  };

  const windowObj = {
    location: { hash: '', origin: 'http://localhost', pathname: '/' },
    navigator: {},
    matchMedia: null,
    addEventListener() {},
    removeEventListener() {},
    setTimeout() {},
    clearTimeout() {},
    requestAnimationFrame() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    EMOJI_GROUPS: [],
    DB
  };
  const sandbox = {
    window: windowObj,
    document,
    location: windowObj.location,
    navigator: windowObj.navigator,
    console,
    URL,
    setTimeout() {},
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    localStorage: windowObj.localStorage
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  vm.createContext(sandbox);
  for (const file of ['assets/icons.js', 'assets/format.js', 'assets/color.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox);
  }
  sandbox.window.CvCore = { canManageCv() { return false; }, canAccessCv() { return false; } };
  sandbox.window.RichText = { preview: (text) => String(text || ''), sourceFor() { return null; } };
  sandbox.window.SplanTool = { reset() {}, mount() {} };
  sandbox.window.QRTool = { mount() {} };
  sandbox.window.DB = DB;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/view-components.js'), 'utf8'), sandbox);
  const realView = sandbox.window.PortalView;
  sandbox.window.PortalView = Object.freeze(Object.assign({}, realView, {
    updateHTML(el, html) {
      counters.updateHTML += 1;
      return realView.updateHTML(el, html);
    }
  }));
  const appSource = fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
  const testableSource = appSource.replace(
    /\}\)\(\);\s*$/,
    '\n  window.__appTest = { onInput, applyFilter, refreshResources, state };\n})();\n'
  );
  vm.runInContext(testableSource, sandbox);
  const app = sandbox.window.__appTest;
  app.state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true };
  return { app, state: app.state, counters, elements, favorites };
}

function searchTarget(selector, value) {
  return { value, matches(candidate) { return candidate === selector; }, closest() { return null; } };
}

function favoriteOrder(html) {
  const order = [];
  const pattern = /class="icon-btn favorite-btn[^"]*" data-action="toggle-resource-favorite" data-id="([^"]+)"/g;
  let match;
  while ((match = pattern.exec(html))) order.push(match[1]);
  return order;
}

function resetCounters(counters) {
  for (const key of Object.keys(counters)) counters[key] = 0;
}

test('búsqueda de Tablero omite derivaciones HTML con la misma consulta efectiva', () => {
  const { app, state, counters, elements } = loadApp();
  const events = ['plan', 'plan ', 'Plan', 'PLAN ', 'planes', 'planes '];
  for (const value of events) {
    app.onInput({ target: searchTarget('[data-search="board"]', value) });
  }
  assert.equal(counters.updateHTML, 2);
  assert.equal(counters.getTasks, 4);
  assert.equal(events.length - counters.updateHTML, 4);
  assert.equal(state.board.q, 'planes ');
  assert.equal(elements['board-results'].writes, 2);
  assert.ok(elements['board-results'].innerHTML.includes('Sin tareas con estos filtros'));
});

test('búsqueda de Lista omite derivaciones HTML con la misma consulta efectiva', () => {
  const { app, state, counters, elements } = loadApp();
  const events = ['plan', 'plan ', 'Plan', 'PLAN ', 'planes', 'planes '];
  for (const value of events) {
    app.onInput({ target: searchTarget('[data-search="list"]', value) });
  }
  assert.equal(counters.updateHTML, 2);
  assert.equal(counters.getTasks, 4);
  assert.equal(events.length - counters.updateHTML, 4);
  assert.equal(state.list.q, 'planes ');
  assert.equal(elements['list-results'].writes, 2);
  assert.ok(elements['list-results'].innerHTML.includes('Sin resultados'));
});

test('búsqueda de Recursos omite derivaciones HTML y lecturas de datos repetidas', () => {
  const { app, state, counters, elements } = loadApp();
  const events = ['recurso', 'recurso ', 'Recurso', 'RECURSO ', 'recursos', 'recursos '];
  for (const value of events) {
    app.onInput({ target: searchTarget('[data-search="resources"]', value) });
  }
  assert.equal(counters.updateHTML, 2);
  assert.equal(counters.getResources, 2);
  assert.equal(events.length - counters.updateHTML, 4);
  assert.equal(state.resources.q, 'recursos ');
  assert.equal(elements['resources-results'].writes, 2);
  assert.ok(elements['resources-results'].innerHTML.includes('Sin resultados'));
});

test('búsqueda de Biblioteca omite derivaciones y consultas de versiones repetidas', () => {
  const { app, state, counters, elements } = loadApp();
  const events = ['guia', 'guia ', 'Guia', 'GUIA ', 'guias', 'guias '];
  for (const value of events) {
    app.onInput({ target: searchTarget('[data-search="library"]', value) });
  }
  assert.equal(counters.updateHTML, 2);
  assert.equal(counters.getLibraryDocuments, 2);
  assert.equal(counters.getCurrentLibraryVersion, 7);
  assert.equal(events.length - counters.updateHTML, 4);
  assert.equal(state.library.q, 'guias ');
  assert.equal(elements['library-browser'].writes, 2);
  assert.ok(elements['library-browser'].innerHTML.includes('No hay documentos que coincidan'));
});

test('búsqueda de Biblioteca sigue saliendo de una carpeta aunque la consulta sea solo espacio', () => {
  const { app, state, counters } = loadApp();
  state.library.q = '';
  state.library.folderId = 'f2';
  app.onInput({ target: searchTarget('[data-search="library"]', ' ') });
  assert.equal(counters.updateHTML, 1);
  assert.equal(counters.getLibraryDocuments, 1);
  assert.equal(state.library.folderId, null);
  assert.equal(state.library.q, ' ');
  app.onInput({ target: searchTarget('[data-search="library"]', '  ') });
  assert.equal(counters.updateHTML, 1);
  assert.equal(counters.getLibraryDocuments, 1);
  assert.equal(state.library.q, '  ');
});

test('filtros repetidos con el mismo valor no reconstruyen HTML y al cambiar sí refrescan', () => {
  const { app, state, counters } = loadApp();
  resetCounters(counters);
  for (let i = 0; i < 4; i++) app.applyFilter('board-assignee', 'all');
  assert.equal(counters.updateHTML, 0);
  assert.equal(counters.getTasks, 0);
  app.applyFilter('board-assignee', 'u1');
  app.applyFilter('board-assignee', 'u1');
  app.applyFilter('board-assignee', 'u1');
  assert.equal(counters.updateHTML, 1);
  assert.equal(counters.getTasks, 2);
  assert.equal(state.board.assignee, 'u1');

  resetCounters(counters);
  state.resources.category = 'all';
  app.applyFilter('resources-category', 'all');
  app.applyFilter('resources-category', 'all');
  assert.equal(counters.updateHTML, 0);
  assert.equal(counters.getResources, 0);
  app.applyFilter('resources-category', 'General');
  app.applyFilter('resources-category', 'General');
  assert.equal(counters.updateHTML, 1);
  assert.equal(counters.getResources, 1);
  assert.equal(state.resources.category, 'General');

  resetCounters(counters);
  state.list.sort = 'newest';
  app.applyFilter('list-sort', 'newest');
  assert.equal(counters.updateHTML, 0);
  assert.equal(counters.getTasks, 0);
  app.applyFilter('list-sort', 'title');
  app.applyFilter('list-sort', 'title');
  assert.equal(counters.updateHTML, 1);
  assert.equal(counters.getTasks, 2);
  assert.equal(state.list.sort, 'title');
});

test('Recursos resuelve favoritos una vez por render y conserva orden y estado', () => {
  const { app, state, counters, elements } = loadApp();
  state.resources = { q: '', category: 'all', favoritesOnly: false };
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  const html = elements['resources-results'].innerHTML;
  assert.ok(html.includes('<p class="results-hint">12 de 12 recursos</p>'));
  assert.deepEqual(favoriteOrder(html), ['r2', 'r5', 'r7', 'r11', 'r1', 'r3', 'r4', 'r6', 'r8', 'r9', 'r10', 'r12']);
  assert.ok(html.includes('class="icon-btn favorite-btn is-favorite" data-action="toggle-resource-favorite" data-id="r2"'));
  assert.ok(!html.includes('class="icon-btn favorite-btn is-favorite" data-action="toggle-resource-favorite" data-id="r1"'));

  state.resources.favoritesOnly = true;
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  const favoritesHtml = elements['resources-results'].innerHTML;
  assert.ok(favoritesHtml.includes('<p class="results-hint">4 de 12 recursos</p>'));
  assert.deepEqual(favoriteOrder(favoritesHtml), ['r2', 'r5', 'r7', 'r11']);
});

test('favoritos de Recursos se actualizan en derivaciones sucesivas sin caché persistente', () => {
  const { app, state, counters, elements, favorites } = loadApp();
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);

  favorites.length = 0;
  favorites.push('r1', 'r4', 'r9');
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  const html = elements['resources-results'].innerHTML;
  assert.deepEqual(favoriteOrder(html), ['r1', 'r4', 'r9', 'r2', 'r3', 'r5', 'r6', 'r7', 'r8', 'r10', 'r11', 'r12']);
  assert.ok(html.includes('is-favorite" data-action="toggle-resource-favorite" data-id="r1"'));
  assert.ok(!html.includes('is-favorite" data-action="toggle-resource-favorite" data-id="r2"'));

  state.resources.favoritesOnly = true;
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  assert.deepEqual(favoriteOrder(elements['resources-results'].innerHTML), ['r1', 'r4', 'r9']);
});

test('cambios de permisos se aplican en cada derivación de Recursos', () => {
  const { app, state, counters, elements } = loadApp();
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  assert.equal(favoriteOrder(elements['resources-results'].innerHTML).length, 12);

  state.user = { id: 'u1', name: 'Ana', role: 'member', department: 'general', active: true };
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  let html = elements['resources-results'].innerHTML;
  assert.ok(html.includes('<p class="results-hint">6 de 6 recursos</p>'));
  assert.deepEqual(favoriteOrder(html), ['r5', 'r1', 'r4', 'r8', 'r9', 'r12']);

  state.user = { id: 'u1', name: 'Ana', role: 'member', department: 'hr', active: true };
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getResourceFavorites, 1);
  assert.equal(counters.isResourceFavorite, 0);
  html = elements['resources-results'].innerHTML;
  assert.ok(html.includes('<p class="results-hint">9 de 9 recursos</p>'));
  assert.deepEqual(favoriteOrder(html), ['r2', 'r5', 'r1', 'r4', 'r6', 'r8', 'r9', 'r10', 'r12']);
});
