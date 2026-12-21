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
    u1: { id: 'u1', name: 'Ana', role: 'member', department: 'general', active: true, color: '#0066f9', avatar: null, avatarPreset: null },
    u2: { id: 'u2', name: 'Beto', role: 'admin', department: 'it', active: true, color: '#0891b2', avatar: null, avatarPreset: null }
  };
  const tasks = [
    { id: 't1', title: 'Informe mensual', description: 'Preparar informe', status: 'todo', priority: 'high', department: 'general', createdBy: 'u1', assigneeIds: ['u1'], createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', comments: [] },
    { id: 't2', title: 'Plan de trabajo', description: 'Revisar plan', status: 'doing', priority: 'medium', department: 'general', createdBy: 'u1', assigneeIds: ['u2'], createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z', comments: [{ id: 'ct2', userId: 'u2', body: 'Comentario de prueba', createdAt: '2026-12-05T10:00:00.000Z' }] },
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
    d1: [
      { id: 'v1a', documentId: 'd1', versionNumber: 1, fileName: 'guia-ingreso-v1.pdf', mimeType: 'application/pdf', sizeBytes: 1000 },
      { id: 'v1', documentId: 'd1', versionNumber: 2, fileName: 'guia-ingreso.pdf', mimeType: 'application/pdf', sizeBytes: 2048 }
    ],
    d2: [{ id: 'v2', documentId: 'd2', versionNumber: 1, fileName: 'plan.docx', mimeType: 'application/msword', sizeBytes: 1024 }],
    d3: [{ id: 'v3', documentId: 'd3', versionNumber: 1, fileName: 'manual.pdf', mimeType: 'application/pdf', sizeBytes: 4096 }]
  };

  const counters = {
    updateHTML: 0,
    getUser: 0,
    getUsers: 0,
    userIds: [],
    getTasks: 0,
    getResources: 0,
    getResourceFavorites: 0,
    isResourceFavorite: 0,
    getLibraryDocuments: 0,
    getCurrentLibraryVersion: 0,
    getLibraryFolder: 0,
    getLibraryCategory: 0,
    getLibraryFolders: 0,
    versionDocIds: []
  };

  const DB = {
    escapeHtml,
    STATUSES,
    PRIORITIES,
    AVATAR_COLORS: [],
    getSessionUser() { return null; },
    getUser(id) { counters.getUser += 1; counters.userIds.push(id); return users[id] || null; },
    getUsers() { counters.getUsers += 1; return Object.values(users); },
    getTasks() { counters.getTasks += 1; return tasks; },
    getResources() { counters.getResources += 1; return resources; },
    getResourceFavorites() { counters.getResourceFavorites += 1; return favorites; },
    isResourceFavorite(id) { counters.isResourceFavorite += 1; return favorites.indexOf(id) !== -1; },
    getLibraryCategories() { return categories; },
    getLibraryCategory(id) { counters.getLibraryCategory += 1; return categories.find((category) => category.id === id) || null; },
    getLibraryFolders(department, categoryId) {
      counters.getLibraryFolders += 1;
      return folders
        .filter((folder) => (!department || folder.department === department) && (!categoryId || folder.categoryId === categoryId))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    },
    getLibraryFolder(id) { counters.getLibraryFolder += 1; return folders.find((folder) => folder.id === id) || null; },
    getLibraryDocuments() { counters.getLibraryDocuments += 1; return documents; },
    getCurrentLibraryVersion(documentId) {
      counters.getCurrentLibraryVersion += 1;
      counters.versionDocIds.push(documentId);
      const list = versions[documentId] || [];
      return list.slice().sort((a, b) => b.versionNumber - a.versionNumber)[0] || null;
    },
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
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/library-model.js'), 'utf8'), sandbox);
  const appSource = fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
  const testableSource = appSource.replace(
    /\}\)\(\);\s*$/,
    '\n  window.__appTest = { onInput, applyFilter, refreshBoard, refreshList, refreshResources, refreshLibrary, viewResources, libraryFolderOptionsHTML, viewDashboard, dashboardRecentEvents, dashboardTopTasks, dashboardTaskStats, renderShell, routeMotionFor, advanceMotionSession: () => { routeDataSession += 1; }, prepareTaskSharedElement, playTaskSharedElement, cancelTaskSharedElementAnimation, resetTaskSharedMotion, taskSharedMotion, viewTaskDetail, privateSpaceReplyHTML, privateSpaceEntryHTML, onKeyDown, state };\n})();\n'
  );
  vm.runInContext(testableSource, sandbox);
  const app = sandbox.window.__appTest;
  app.state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' };
  return { app, document, state: app.state, window: windowObj, counters, elements, favorites, documents, folders, categories, versions, tasks, users, resources };
}

function dashboardTask(id, fields) {
  return Object.assign({
    id,
    title: 'Tarea ' + id,
    description: '',
    status: 'todo',
    priority: 'medium',
    department: 'general',
    createdBy: 'u1',
    assigneeIds: ['u1'],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    completedAt: null,
    comments: []
  }, fields);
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
  for (const key of Object.keys(counters)) {
    if (Array.isArray(counters[key])) counters[key].length = 0;
    else counters[key] = 0;
  }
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
  assert.equal(counters.getCurrentLibraryVersion, 6);
  assert.equal(counters.versionDocIds.length, 6);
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

test('Biblioteca reutiliza versiones, categorías y carpetas en búsqueda y tarjetas', () => {
  const { app, state, counters, elements, documents, versions } = loadApp();
  documents.push({
    id: 'd4', title: 'Anexo de guía', description: 'Anexo', categoryId: 'c1', department: 'general', folderId: 'f1',
    createdBy: 'u2', createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-09T10:00:00.000Z'
  });
  versions.d4 = [
    { id: 'v4a', documentId: 'd4', versionNumber: 1, fileName: 'guia-anexo-v1.pdf', mimeType: 'application/pdf', sizeBytes: 700 },
    { id: 'v4b', documentId: 'd4', versionNumber: 2, fileName: 'guia-anexo-2027.pdf', mimeType: 'application/pdf', sizeBytes: 800 }
  ];
  state.library = { q: 'guia', category: 'all', department: '', folderId: null };
  resetCounters(counters);
  app.refreshLibrary();
  assert.equal(counters.getLibraryDocuments, 1);
  assert.equal(counters.getCurrentLibraryVersion, 4);
  assert.equal(counters.versionDocIds.length, 4);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d1', 'd2', 'd3', 'd4']);
  assert.equal(counters.getLibraryCategory, 1);
  assert.equal(counters.getLibraryFolder, 1);
  assert.equal(counters.getLibraryFolders, 0);
  const html = elements['library-browser'].innerHTML;
  assert.ok(html.includes('guia-ingreso.pdf'));
  assert.ok(html.includes('guia-anexo-2027.pdf'));
  assert.ok(!html.includes('guia-anexo-v1.pdf'));
  assert.ok(html.indexOf('Anexo de guía') < html.indexOf('Guía de ingreso'));
  assert.ok(html.includes('Manuales'));
});

test('Biblioteca cuenta carpetas y resuelve rutas anidadas una vez por render', () => {
  const { app, state, counters, elements, documents, folders, versions } = loadApp();
  folders.push(
    { id: 'f3', name: 'Suboperaciones', department: 'general', categoryId: 'c1', parentId: 'f1' },
    { id: 'f4', name: 'Detalle', department: 'general', categoryId: 'c1', parentId: 'f3' },
    { id: 'f5', name: 'Archivo', department: 'general', categoryId: 'c1', parentId: 'f4' }
  );
  documents.push(
    { id: 'd4', title: 'Procedimiento anexo', description: 'Anexo', categoryId: 'c1', department: 'general', folderId: 'f4', createdBy: 'u2', createdAt: '2026-12-07T10:00:00.000Z', updatedAt: '2026-12-08T10:00:00.000Z' },
    { id: 'd5', title: 'Guía interna profunda', description: 'Detalle', categoryId: 'c1', department: 'general', folderId: 'f4', createdBy: 'u1', createdAt: '2026-12-08T10:00:00.000Z', updatedAt: '2026-12-07T10:00:00.000Z' }
  );
  versions.d4 = [{ id: 'v4', documentId: 'd4', versionNumber: 1, fileName: 'anexo.txt', mimeType: 'text/plain', sizeBytes: 512 }];
  versions.d5 = [{ id: 'v5', documentId: 'd5', versionNumber: 1, fileName: 'guia-interna.pdf', mimeType: 'application/pdf', sizeBytes: 2048 }];

  state.library = { q: '', category: 'c1', department: 'general', folderId: null };
  resetCounters(counters);
  app.refreshLibrary();
  const htmlRoot = elements['library-browser'].innerHTML;
  assert.equal(counters.getLibraryDocuments, 1);
  assert.equal(counters.getLibraryFolders, 1);
  assert.equal(counters.getLibraryFolder, 0);
  assert.equal(counters.getLibraryCategory, 1);
  assert.equal(counters.getCurrentLibraryVersion, 0);
  assert.equal((htmlRoot.match(/class="library-folder-card"/g) || []).length, 2);
  assert.equal((htmlRoot.match(/class="count-pill">1</g) || []).length, 2);
  assert.ok(!htmlRoot.includes('<article class="card library-doc">'));

  state.library.folderId = 'f4';
  resetCounters(counters);
  app.refreshLibrary();
  const htmlNested = elements['library-browser'].innerHTML;
  assert.equal(counters.getLibraryDocuments, 1);
  assert.equal(counters.getLibraryFolders, 1);
  assert.equal(counters.getCurrentLibraryVersion, 2);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d4', 'd5']);
  assert.equal(counters.getLibraryCategory, 1);
  assert.equal(counters.getLibraryFolder, 3);
  assert.ok(htmlNested.includes('Suboperaciones'));
  assert.ok(htmlNested.includes('Detalle'));
  assert.ok(htmlNested.includes('Operaciones'));
  assert.ok(htmlNested.includes('Procedimiento anexo'));
  assert.ok(htmlNested.includes('Guía interna profunda'));
  assert.ok(htmlNested.indexOf('Procedimiento anexo') < htmlNested.indexOf('Guía interna profunda'));
  assert.equal((htmlNested.match(/class="library-folder-card"/g) || []).length, 1);
});

test('Biblioteca respeta permisos General, IT y RH sin leer versiones excluidas', () => {
  const { app, state, counters, elements, documents, versions } = loadApp();
  documents.push({
    id: 'dhr', title: 'Guía de RH', description: 'Manual RH', categoryId: 'c1', department: 'hr', folderId: null,
    createdBy: 'u2', createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z'
  });
  versions.dhr = [{ id: 'vh', documentId: 'dhr', versionNumber: 1, fileName: 'guia-rh.pdf', mimeType: 'application/pdf', sizeBytes: 2048 }];
  state.library = { q: 'guia', category: 'all', department: '', folderId: null };

  state.user = { id: 'u1', name: 'Ana', role: 'member', department: 'general', active: true };
  resetCounters(counters);
  app.refreshLibrary();
  let html = elements['library-browser'].innerHTML;
  assert.equal(counters.getLibraryDocuments, 1);
  assert.equal(counters.getCurrentLibraryVersion, 2);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d1', 'd2']);
  assert.equal(counters.getLibraryCategory, 1);
  assert.equal(counters.getLibraryFolder, 1);
  assert.ok(html.includes('Guía de ingreso'));
  assert.ok(!html.includes('Manual de sistemas'));
  assert.ok(!html.includes('Guía de RH'));

  state.user = { id: 'u1', name: 'Ana', role: 'member', department: 'it', active: true };
  resetCounters(counters);
  app.refreshLibrary();
  html = elements['library-browser'].innerHTML;
  assert.equal(counters.getCurrentLibraryVersion, 3);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d1', 'd2', 'd3']);
  assert.ok(html.includes('Guía de ingreso'));
  assert.ok(!html.includes('Manual de sistemas'));
  assert.ok(!html.includes('Guía de RH'));

  state.user = { id: 'u1', name: 'Ana', role: 'member', department: 'hr', active: true };
  resetCounters(counters);
  app.refreshLibrary();
  html = elements['library-browser'].innerHTML;
  assert.equal(counters.getCurrentLibraryVersion, 3);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d1', 'd2', 'dhr']);
  assert.ok(html.includes('Guía de ingreso'));
  assert.ok(html.includes('Guía de RH'));
  assert.ok(!html.includes('Manual de sistemas'));
  assert.equal(counters.getLibraryCategory, 1);
  assert.equal(counters.getLibraryFolder, 1);
});

test('Biblioteca refleja mutaciones de versión, carpeta y categoría entre renders', () => {
  const { app, state, counters, elements, folders, categories, versions } = loadApp();
  state.library = { q: 'guia', category: 'all', department: '', folderId: null };
  resetCounters(counters);
  app.refreshLibrary();
  assert.equal(counters.getCurrentLibraryVersion, 3);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d1', 'd2', 'd3']);
  let html = elements['library-browser'].innerHTML;
  assert.ok(html.includes('guia-ingreso.pdf'));
  assert.ok(html.includes('Operaciones'));
  assert.ok(html.includes('Manuales'));
  assert.ok(!html.includes('guia-ingreso-2028.pdf'));

  versions.d1.push({ id: 'v1c', documentId: 'd1', versionNumber: 3, fileName: 'guia-ingreso-2028.pdf', mimeType: 'application/pdf', sizeBytes: 9000 });
  folders.find((folder) => folder.id === 'f1').name = 'Operaciones 2027';
  categories.find((category) => category.id === 'c1').name = 'Manuales 2027';
  resetCounters(counters);
  app.refreshLibrary();
  assert.equal(counters.getCurrentLibraryVersion, 3);
  assert.deepEqual([...counters.versionDocIds].sort(), ['d1', 'd2', 'd3']);
  html = elements['library-browser'].innerHTML;
  assert.ok(html.includes('guia-ingreso-2028.pdf'));
  assert.ok(html.includes('Operaciones 2027'));
  assert.ok(html.includes('Manuales 2027'));
});

test('Tablero y Lista resuelven cada usuario responsable una vez por render', () => {
  const { app, state, counters, elements, tasks } = loadApp();
  const repeated = [['u1'], ['u2'], ['u1', 'u2'], ['u1', 'u2'], ['u1'], ['u2'], ['u1', 'u2'], ['u1'], ['u2'], ['u1', 'u2']];
  repeated.forEach(function (assigneeIds, index) {
    tasks.push({
      id: 'tx' + (index + 1),
      title: 'Tarea extra ' + (index + 1),
      description: '',
      status: index % 2 ? 'todo' : 'doing',
      priority: index % 2 ? 'medium' : 'high',
      department: 'general',
      createdBy: 'u1',
      assigneeIds: assigneeIds,
      createdAt: '2026-12-' + String(10 + index).padStart(2, '0') + 'T10:00:00.000Z',
      updatedAt: '2026-12-' + String(10 + index).padStart(2, '0') + 'T12:00:00.000Z',
      comments: []
    });
  });

  resetCounters(counters);
  app.refreshBoard();
  assert.equal(counters.getUser, 2);
  assert.equal(counters.userIds.length, 2);
  assert.deepEqual([...counters.userIds].sort(), ['u1', 'u2']);
  const boardHtml = elements['board-results'].innerHTML;
  assert.ok(boardHtml.includes('Ana'));
  assert.ok(boardHtml.includes('Beto'));
  assert.ok(boardHtml.includes('Tarea extra 10'));

  state.list.status = 'all';
  resetCounters(counters);
  app.refreshList();
  assert.equal(counters.getUser, 2);
  assert.equal(counters.userIds.length, 2);
  assert.deepEqual([...counters.userIds].sort(), ['u1', 'u2']);
  const listHtml = elements['list-results'].innerHTML;
  assert.ok(listHtml.includes('Ana'));
  assert.ok(listHtml.includes('Beto'));
  assert.ok(listHtml.includes('Tarea extra 10'));
});

test('mutaciones de usuarios y responsables se reflejan sin caché persistente', () => {
  const { app, state, counters, elements, tasks, users } = loadApp();
  resetCounters(counters);
  app.refreshBoard();
  assert.equal(counters.getUser, 2);
  assert.ok(elements['board-results'].innerHTML.includes('Ana'));
  assert.ok(elements['board-results'].innerHTML.includes('Beto'));

  users.u1.name = 'Ana Nueva';
  users.u3 = { id: 'u3', name: 'Carla', role: 'member', department: 'general', active: true, avatar: null, avatarPreset: null };
  tasks.find(function (task) { return task.id === 't3'; }).assigneeIds = ['u1', 'u3'];
  resetCounters(counters);
  app.refreshBoard();
  assert.equal(counters.getUser, 3);
  assert.deepEqual([...counters.userIds].sort(), ['u1', 'u2', 'u3']);
  let boardHtml = elements['board-results'].innerHTML;
  assert.ok(boardHtml.includes('Ana Nueva'));
  assert.ok(boardHtml.includes('Carla'));
  assert.ok(boardHtml.includes('Beto'));

  delete users.u2;
  resetCounters(counters);
  app.refreshBoard();
  assert.equal(counters.getUser, 3);
  boardHtml = elements['board-results'].innerHTML;
  assert.ok(boardHtml.includes('Ana Nueva'));
  assert.ok(boardHtml.includes('Carla'));
  assert.ok(!boardHtml.includes('Beto'));
  assert.equal(boardHtml.match(/<span>Sin responsable<\/span>/g).length, 1);

  state.list.status = 'all';
  resetCounters(counters);
  app.refreshList();
  assert.equal(counters.getUser, 3);
  const listHtml = elements['list-results'].innerHTML;
  assert.ok(listHtml.includes('Ana Nueva'));
  assert.ok(listHtml.includes('Carla'));
  assert.ok(!listHtml.includes('Beto'));
});

test('los permisos de Lista se conservan con el resolvedor local de usuarios', () => {
  const { app, state, counters, elements } = loadApp();
  state.list.status = 'all';
  state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true };
  resetCounters(counters);
  app.refreshList();
  assert.equal(counters.getUser, 2);
  assert.equal((elements['list-results'].innerHTML.match(/class="row-delete"/g) || []).length, 3);

  state.user = { id: 'u1', name: 'Ana', role: 'member', department: 'general', active: true };
  resetCounters(counters);
  app.refreshList();
  assert.equal(counters.getUser, 2);
  const html = elements['list-results'].innerHTML;
  assert.equal((html.match(/class="row-delete"/g) || []).length, 1);
  assert.ok(html.includes('Ana'));
  assert.ok(html.includes('Beto'));

  resetCounters(counters);
  app.refreshBoard();
  assert.equal(counters.getUser, 2);
  assert.ok(elements['board-results'].innerHTML.includes('Ana'));
  assert.ok(elements['board-results'].innerHTML.includes('Beto'));
});

test('Resumen general resuelve usuarios y equipo una vez por render según el rol', () => {
  const { app, state, counters, tasks, users } = loadApp();
  users.u3 = { id: 'u3', name: 'Carla', role: 'admin', department: 'hr', active: true, color: '#65a30d', avatar: null, avatarPreset: null };
  users.u6 = { id: 'u6', name: 'Inactiva', role: 'member', department: 'general', active: false, color: '#64748b', avatar: null, avatarPreset: null };
  tasks.length = 0;
  [
    dashboardTask('b1', { department: 'hr', status: 'doing', createdBy: 'u1', assigneeIds: ['u1', 'u2'], createdAt: '2026-12-01T10:00:00.000Z', comments: [{ id: 'c1', userId: 'u1', body: 'Comentario b1', createdAt: '2026-12-10T10:00:00.000Z' }] }),
    dashboardTask('b2', { createdBy: 'u2', assigneeIds: ['u2'], createdAt: '2026-12-02T10:00:00.000Z', comments: [{ id: 'c2', userId: 'u2', body: 'Comentario b2', createdAt: '2026-12-11T10:00:00.000Z' }] }),
    dashboardTask('b3', { status: 'done', createdBy: 'u1', assigneeIds: ['u1', 'u2'], createdAt: '2026-12-03T10:00:00.000Z', completedAt: '2026-12-12T10:00:00.000Z', comments: [{ id: 'c3', userId: 'u1', body: 'Comentario b3', createdAt: '2026-12-09T10:00:00.000Z' }] }),
    dashboardTask('b4', { status: 'review', createdBy: 'u2', assigneeIds: ['u1'], createdAt: '2026-12-04T10:00:00.000Z' }),
    dashboardTask('b5', { department: 'hr', status: 'doing', createdBy: 'u1', assigneeIds: ['u2'], createdAt: '2026-12-05T10:00:00.000Z', comments: [{ id: 'c5', userId: 'u2', body: 'Comentario b5', createdAt: '2026-12-08T10:00:00.000Z' }] }),
    dashboardTask('b6', { assigneeIds: ['u1'], createdAt: '2026-12-06T10:00:00.000Z' }),
    dashboardTask('b7', { department: 'it', createdBy: 'u2', assigneeIds: ['u2'], createdAt: '2026-12-07T10:00:00.000Z' }),
    dashboardTask('b8', { assigneeIds: [], createdAt: '2026-12-08T10:00:00.000Z' })
  ].forEach(function (task) { tasks.push(task); });

  state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' };
  state.dashboardScope = 'all';
  resetCounters(counters);
  let html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 4);
  assert.deepEqual([...new Set(counters.userIds)].sort(), ['u1', 'u2']);
  assert.equal((html.match(/class="team-mini"/g) || []).length, 3);
  assert.equal((html.match(/class="activity-row"/g) || []).length, 7);
  assert.ok(html.includes('Equipo'));
  assert.ok(html.includes('completó'));
  assert.ok(html.includes('comentó'));
  assert.ok(html.includes('creó'));
  assert.ok(html.includes('team-mini-count">4'));
  assert.ok(html.includes('Tarea b3'));
  assert.ok(html.includes('Tarea b8'));
  assert.ok(!html.includes('Inactiva'));

  state.user = { id: 'u2', name: 'Beto', role: 'member', department: 'general', active: true, color: '#0891b2' };
  state.dashboardScope = 'mine';
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 0);
  assert.equal(counters.getUser, 4);
  assert.ok(html.includes('Mis tareas'));
  assert.ok(!html.includes('<h2>Equipo</h2>'));
  assert.equal((html.match(/class="activity-row"/g) || []).length, 7);

  state.user = { id: 'u3', name: 'Carla', role: 'admin', department: 'hr', active: true, color: '#65a30d' };
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 0);
  assert.equal(counters.getUser, 2);
  assert.ok(html.includes('Recursos Humanos'));
  assert.ok(html.includes('Tareas del área'));
  assert.ok(html.includes('Recursos de RH'));

  state.user = { id: 'u2', name: 'Beto', role: 'member', department: 'it', active: true, color: '#0891b2' };
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 0);
  assert.equal(counters.getUser, 1);
  assert.ok(html.includes('Sistemas'));
  assert.ok(html.includes('Recursos de IT'));
  assert.ok(html.includes('Mis tareas'));
});

test('Resumen general con usuario ausente muestra Alguien y Sin responsable sin lecturas duplicadas', () => {
  const { app, state, counters, tasks } = loadApp();
  tasks.length = 0;
  tasks.push(
    dashboardTask('g1', {
      title: 'Huérfana abierta', status: 'doing', createdBy: 'ghost', assigneeIds: ['ghost'],
      createdAt: '2026-12-01T10:00:00.000Z',
      comments: [{ id: 'gc1', userId: 'ghost', body: 'Comentario fantasma', createdAt: '2026-12-10T10:00:00.000Z' }]
    }),
    dashboardTask('g2', {
      title: 'Completada huérfana', status: 'done', createdBy: 'u1', assigneeIds: ['ghost'],
      createdAt: '2026-12-02T10:00:00.000Z', completedAt: '2026-12-11T10:00:00.000Z'
    })
  );
  state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' };
  state.dashboardScope = 'all';
  resetCounters(counters);
  const html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 3);
  assert.deepEqual([...counters.userIds].sort(), ['ghost', 'ghost', 'u1']);
  assert.ok(html.includes('Huérfana abierta'));
  assert.ok(html.includes('Completada huérfana'));
  assert.ok(html.includes('Alguien'));
  assert.ok(html.includes('title="Sin responsable"'));
  assert.ok(!html.includes('ghost'));
});

test('mutaciones de datos y usuarios se reflejan en Resumen sin caché persistente', () => {
  const { app, state, counters, tasks, users } = loadApp();
  tasks.length = 0;
  tasks.push(dashboardTask('m1', { title: 'Original', status: 'doing', createdBy: 'u1', assigneeIds: ['u1'], createdAt: '2026-12-05T10:00:00.000Z' }));
  state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' };
  state.dashboardScope = 'all';
  resetCounters(counters);
  let html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 2);
  assert.ok(html.includes('Ana'));
  assert.ok(html.includes('Original'));

  users.u1.name = 'Ana Nueva';
  tasks[0].title = 'Mutada';
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 2);
  assert.ok(html.includes('Ana Nueva'));
  assert.ok(html.includes('Mutada'));
  assert.ok(!html.includes('Original'));

  delete users.u1;
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 2);
  assert.ok(html.includes('Alguien'));
  assert.ok(html.includes('Sin responsable'));
  assert.ok(html.includes('Mutada'));
  assert.ok(!html.includes('Ana Nueva'));
});

test('Resumen general con conjuntos vacíos conserva estados y evita lecturas innecesarias', () => {
  const { app, state, counters, tasks, users, resources } = loadApp();
  tasks.length = 0;
  state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' };
  state.dashboardScope = 'all';
  resetCounters(counters);
  let html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 0);
  assert.ok(html.includes('Sin tareas abiertas'));
  assert.ok(html.includes('No hay tareas sin responsable.'));
  assert.ok(html.includes('Aún no hay actividad'));
  assert.ok(html.includes('Sin tareas todavía.'));
  assert.equal((html.match(/class="team-mini"/g) || []).length, 2);

  state.user = { id: 'u2', name: 'Beto', role: 'member', department: 'general', active: true, color: '#0891b2' };
  state.dashboardScope = 'mine';
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 0);
  assert.equal(counters.getUser, 0);
  assert.ok(html.includes('Todo al día'));
  assert.ok(html.includes('Aún no hay actividad'));
  assert.ok(!html.includes('<h2>Equipo</h2>'));

  resources.length = 0;
  state.user = { id: 'u3', name: 'Carla', role: 'admin', department: 'hr', active: true, color: '#65a30d' };
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 0);
  assert.equal(counters.getUser, 0);
  assert.equal(counters.getResources, 1);
  assert.ok(html.includes('Sin tareas abiertas en el área'));
  assert.ok(html.includes('Sin recursos asignados'));

  Object.keys(users).forEach(function (id) { delete users[id]; });
  state.user = { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' };
  state.dashboardScope = 'all';
  resetCounters(counters);
  html = app.viewDashboard();
  assert.equal(counters.getUsers, 1);
  assert.equal(counters.getUser, 0);
  assert.ok(html.includes('0 personas activas'));
  assert.ok(html.includes('Todavía no hay personas en el equipo.'));
});

test('Resumen conserva top-7 estable de actividad con fechas empatadas y datos mutados', () => {
  const { app, tasks } = loadApp();
  tasks.length = 0;
  for (let i = 0; i < 5000; i += 1) {
    const at = '2026-12-' + String((i * 17) % 28 + 1).padStart(2, '0') + 'T10:00:00.000Z';
    tasks.push(dashboardTask('evt' + i, {
      createdAt: at,
      completedAt: i % 3 === 0 ? at : null,
      comments: [{ userId: 'u2', createdAt: at, body: 'Comentario ' + i }]
    }));
  }
  function reference() {
    const events = [];
    tasks.forEach(t => {
      events.push({ at: t.createdAt, kind: 'created', actorId: t.createdBy, task: t });
      if (t.completedAt) events.push({ at: t.completedAt, kind: 'done', task: t });
      t.comments.forEach(c => events.push({ at: c.createdAt, kind: 'comment', actorId: c.userId, task: t, body: c.body }));
    });
    return events.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 7);
  }
  const signature = events => Array.from(events, e => [e.at, e.kind, e.task.id, e.actorId || null, e.body || null]);
  assert.deepEqual(signature(app.dashboardRecentEvents(tasks)), signature(reference()));
  tasks[4999].comments[0].createdAt = '2026-12-31T10:00:00.000Z';
  assert.deepEqual(signature(app.dashboardRecentEvents(tasks)), signature(reference()));
  assert.equal(app.dashboardRecentEvents(tasks)[0].task.id, 'evt4999');
  assert.equal(app.dashboardRecentEvents([]).length, 0);
});

test('Resumen conserva orden del top de tareas, incluidos empates y prioridades desconocidas', () => {
  const { app } = loadApp();
  const weights = { low: 1, medium: 2, high: 3, urgent: 4 };
  const tasks = Array.from({ length: 5000 }, (_, i) => dashboardTask('top' + i, {
    priority: PRIORITIES[(i * 7) % 4].id,
    createdAt: '2026-12-' + String(i % 28 + 1).padStart(2, '0')
  }));
  const reference = limit => tasks.slice().sort((a, b) =>
    (weights[b.priority] - weights[a.priority]) || String(b.createdAt).localeCompare(String(a.createdAt))
  ).slice(0, limit).map(t => t.id);
  for (const limit of [5, 6]) {
    assert.deepEqual(Array.from(app.dashboardTopTasks(tasks, limit), t => t.id), reference(limit));
  }
  tasks[1].priority = 'desconocida';
  assert.deepEqual(Array.from(app.dashboardTopTasks(tasks, 6), t => t.id), reference(6));
  assert.equal(app.dashboardTopTasks([], 6).length, 0);
});

test('Resumen conserva totales, prioridades y responsables heredados fuera del top inicial', () => {
  const { app, state, tasks } = loadApp();
  tasks.length = 0;
  for (let i = 0; i < 100; i += 1) {
    tasks.push(dashboardTask('bulk' + i, {
      status: i < 40 ? 'doing' : i < 70 ? 'review' : 'done',
      priority: i < 50 ? 'high' : 'low',
      assigneeIds: i % 2 ? ['u1', 'u1'] : [],
      assigneeId: i % 2 ? null : 'u2'
    }));
  }
  tasks.push(dashboardTask('sin', { assigneeIds: [], assigneeId: null }));
  state.dashboardScope = 'all';
  let html = app.viewDashboard();
  assert.ok(html.includes('stat-value">71</span>'));
  assert.ok(html.includes('stat-value">40</span>'));
  assert.ok(html.includes('stat-value">30</span>'));
  assert.equal((html.match(/class="team-mini-count">35</g) || []).length, 2);
  assert.ok(html.includes('count-pill">1</span>'));
  state.dashboardScope = 'mine';
  html = app.viewDashboard();
  assert.ok(html.includes('stat-value">35</span>'));
  state.user = { id: 'u2', name: 'Beto', role: 'member', department: 'general', active: true, color: '#0891b2' };
  html = app.viewDashboard();
  assert.ok(html.includes('stat-value">35</span>'));
  assert.ok(!html.includes('<h2>Equipo</h2>'));
});

test('Recursos comparte datos autorizados entre toolbar y tarjetas y resuelve solo creadores visibles', () => {
  const { app, state, counters, resources } = loadApp();
  const roles = [
    [{ id: 'u1', role: 'admin', department: 'general', isSuperAdmin: true, active: true }, 12, ['u1', 'u2']],
    [{ id: 'u1', role: 'member', department: 'general', active: true }, 6, ['u1', 'u2']],
    [{ id: 'u1', role: 'member', department: 'it', active: true }, 6, ['u1']],
    [{ id: 'u1', role: 'member', department: 'hr', active: true }, 9, ['u1', 'u2']]
  ];
  for (const [user, total, creators] of roles) {
    state.user = user;
    resetCounters(counters);
    const html = app.viewResources();
    assert.equal(counters.getResources, 1);
    assert.equal(counters.getUser, creators.length);
    assert.deepEqual([...counters.userIds].sort(), creators);
    assert.equal(favoriteOrder(html).length, total);
    assert.ok(html.includes(total + ' de ' + total + ' recursos'));
  }
  resources.length = 0;
  resetCounters(counters);
  assert.ok(app.viewResources().includes('Sin recursos de RH'));
  assert.equal(counters.getResources, 1);
  assert.equal(counters.getUser, 0);
});

test('Recursos vuelve a resolver creadores faltantes y renombrados después de filtros y mutaciones', () => {
  const { app, state, counters, elements, resources, users } = loadApp();
  resources.forEach((r) => { r.createdBy = 'missing'; });
  resetCounters(counters);
  app.refreshResources();
  assert.deepEqual(counters.userIds, ['missing']);
  assert.ok(elements['resources-results'].innerHTML.includes('Alguien'));
  users.missing = { id: 'missing', name: 'Nuevo autor' };
  state.resources.favoritesOnly = true;
  resetCounters(counters);
  app.refreshResources();
  assert.deepEqual(counters.userIds, ['missing']);
  assert.ok(elements['resources-results'].innerHTML.includes('Nuevo autor'));
  state.resources.q = 'inexistente';
  resetCounters(counters);
  app.refreshResources();
  assert.equal(counters.getUser, 0);
  assert.ok(elements['resources-results'].innerHTML.includes('Sin resultados'));
});

test('Biblioteca resuelve autores visibles una vez y refleja bajas y cambios de rol', () => {
  const { app, state, counters, elements, documents, users } = loadApp();
  documents.push({ ...documents[0], id: 'd4', title: 'Anexo', createdBy: 'u1' },
    { ...documents[2], id: 'd5', createdBy: 'it-only' },
    { ...documents[0], id: 'd6', createdBy: 'missing' },
    { ...documents[0], id: 'd7', createdBy: 'missing' },
    { ...documents[0], id: 'd8', createdBy: null });
  state.user = { id: 'u1', role: 'member', department: 'general', active: true };
  resetCounters(counters);
  app.refreshLibrary();
  assert.deepEqual([...counters.userIds].sort(), ['missing', 'u1', 'u2']);
  assert.equal(counters.getUser, 3);
  assert.ok(elements['library-browser'].innerHTML.includes('Alguien'));
  users.u1.name = 'Autora renombrada';
  delete users.u2;
  state.user = { id: 'u1', role: 'admin', department: 'general', isSuperAdmin: true, active: true };
  resetCounters(counters);
  app.refreshLibrary();
  assert.deepEqual([...counters.userIds].sort(), ['it-only', 'missing', 'u1', 'u2']);
  assert.ok(elements['library-browser'].innerHTML.includes('Autora renombrada'));
  assert.ok(!elements['library-browser'].innerHTML.includes('Beto'));
});

test('Opciones de Biblioteca indexan parentId una vez, preservan orden, selección y ámbito', () => {
  const { app, counters, folders } = loadApp();
  folders.push(
    { id: 'f3', name: 'A & B', department: 'general', categoryId: 'c1', parentId: 'f1' },
    { id: 'f4', name: 'Zeta', department: 'general', categoryId: 'c1', parentId: 'f3' },
    { id: 'f5', name: 'Huérfana', department: 'general', categoryId: 'c1', parentId: 'absent' },
    { id: 'f6', name: 'Privada IT', department: 'it', categoryId: 'c1', parentId: null },
    { id: 'f7', name: 'Otra categoría', department: 'general', categoryId: 'c2', parentId: null });
  let reads = 0;
  for (const folder of folders) {
    let parent = folder.parentId;
    Object.defineProperty(folder, 'parentId', { get() { reads++; return parent; }, set(value) { parent = value; } });
  }
  assert.equal(app.libraryFolderOptionsHTML('general', 'c1', 'f4', 'Raíz'),
    '<option value="">Raíz</option><option value="f2">Guias</option><option value="f1">Operaciones</option><option value="f3">— A &amp; B</option><option value="f4" selected>— — Zeta</option>');
  assert.equal(reads, 5);
  assert.equal(counters.getLibraryFolders, 1);
  folders[2].parentId = null;
  folders[2].name = 'Renombrada';
  reads = 0;
  const updated = app.libraryFolderOptionsHTML('general', 'c1', 'f3', 'Raíz');
  assert.ok(updated.includes('<option value="f3" selected>Renombrada</option><option value="f4">— Zeta</option>'));
  assert.equal(reads, 5);
  assert.equal(app.libraryFolderOptionsHTML('hr', 'c1', null, 'Raíz'), '<option value="">Raíz</option>');
});

test('route motion only marks changes between ready main views', () => {
  const { app, state } = loadApp();
  const enter = (name, ready = true) => app.routeMotionFor({ name }, state.user, ready);
  assert.equal(enter('dashboard'), false);
  assert.equal(enter('board'), true);
  assert.equal(enter('board'), false);
  assert.equal(enter('tasks'), true);
  assert.equal(enter('library', false), false);
  assert.equal(enter('library'), false);
  assert.equal(enter('resources'), true);
  assert.equal(enter('task'), false);
  assert.equal(enter('tasks'), false);
  assert.equal(enter('inventory'), false);
  assert.equal(enter('dashboard'), false);
});

test('route motion never crosses owner, permission or session changes', () => {
  const { app, state } = loadApp();
  const enter = (name, user = state.user) => app.routeMotionFor({ name }, user, true);
  assert.equal(enter('dashboard'), false);
  state.user = { ...state.user, department: 'it' };
  assert.equal(enter('board'), false);
  state.user = { ...state.user, isSuperAdmin: false };
  assert.equal(enter('tasks'), false);
  state.user = { ...state.user, role: 'member' };
  assert.equal(enter('resources'), false);
  state.user = { ...state.user, id: 'u3' };
  assert.equal(enter('library'), false);
  app.advanceMotionSession();
  assert.equal(enter('dashboard'), false);
  assert.equal(enter('tasks'), true);
  assert.equal(enter('board', null), false);
  assert.equal(enter('dashboard'), false);
});

test('route animation is opacity-only, scoped and respects reduced motion', () => {
  const css = fs.readFileSync(path.join(ROOT, 'assets/styles.css'), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.content\.portal-route-enter \{ animation: portal-route-enter 150ms ease-out; \}\s*@keyframes portal-route-enter \{ from \{ opacity: \.9; \} to \{ opacity: 1; \} \}/);
  assert.doesNotMatch(css, /aurora-rise/);
});

test('renderShell marks only main content on navigation and clears it on refresh/loading', () => {
  const { app, elements } = loadApp();
  const render = (name, options) => {
    app.renderShell({ name }, options);
    return elements.app.innerHTML;
  };
  assert.doesNotMatch(render('dashboard'), /portal-route-enter/);
  const board = render('board');
  assert.equal((board.match(/portal-route-enter/g) || []).length, 1);
  assert.match(board, /<main class="[^"]* portal-route-enter" id="content">/);
  assert.doesNotMatch(render('board'), /portal-route-enter/);
  assert.doesNotMatch(render('tasks', { content: '<p>Cargando</p>' }), /portal-route-enter/);
  assert.doesNotMatch(render('tasks'), /portal-route-enter/);
  assert.match(render('resources'), /<main class="[^"]* portal-route-enter" id="content">/);
});

function motionRect(left, top, width, height) {
  return { left, top, width, height };
}

function motionTitle(rect, fontSize) {
  return {
    style: {},
    _fontSize: fontSize,
    getBoundingClientRect() { return rect; }
  };
}

function motionSourceCard(id, rect, fontSize, options = {}) {
  const title = motionTitle(rect, fontSize);
  const card = {
    dataset: { taskId: id },
    classList: { contains(name) { return options.dragging === true && name === 'dragging'; } },
    closest(selector) { return selector === '.task-card[data-task-id]' ? card : null; },
    querySelector(selector) { return selector === '.task-card-title' ? title : null; }
  };
  return card;
}

function motionSourceRow(id, rect, fontSize) {
  const title = motionTitle(rect, fontSize);
  const row = {
    getAttribute(name) { return name === 'href' ? '#/tarea/' + id : null; },
    closest(selector) { return selector === 'a.task-row[href]' ? row : null; },
    querySelector(selector) { return selector === '.row-title' ? title : null; }
  };
  return row;
}

function motionTarget(rect, fontSize, supported = true) {
  const target = {
    style: {},
    _fontSize: fontSize,
    animations: [],
    getBoundingClientRect() { return rect; },
    animate(keyframes, options) {
      if (!supported) throw new Error('unsupported');
      const animation = {
        keyframes,
        options,
        canceled: 0,
        onfinish: null,
        oncancel: null,
        cancel() { this.canceled += 1; if (this.oncancel) this.oncancel(); }
      };
      this.animations.push(animation);
      return animation;
    }
  };
  return target;
}

test('shared task element captures board card and list row title geometry only', () => {
  const h = loadApp();
  h.window.getComputedStyle = (element) => ({ fontSize: (element._fontSize || 26) + 'px' });
  const card = motionSourceCard('t1', motionRect(120, 240, 140, 18), 12.5);
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  const pending = h.app.taskSharedMotion.pending;
  assert.equal(pending.taskId, 't1');
  assert.equal(pending.owner, 'u1');
  assert.equal(pending.role, 'admin');
  assert.equal(pending.department, 'general');
  assert.equal(pending.superAdmin, true);
  assert.equal(pending.session, 0);
  assert.equal(pending.left, 120);
  assert.equal(pending.top, 240);
  assert.equal(pending.fontSize, 12.5);

  const row = motionSourceRow('t2', motionRect(80, 320, 180, 16), 12.5);
  assert.equal(h.app.prepareTaskSharedElement(row, 't2'), true);
  assert.equal(h.app.taskSharedMotion.pending.taskId, 't2');
  assert.equal(h.app.taskSharedMotion.pending.left, 80);

  assert.equal(h.app.prepareTaskSharedElement(motionSourceCard('t1', motionRect(120, 240, 140, 18), 12.5), 't2'), false);
  assert.equal(h.app.taskSharedMotion.pending, null);
  assert.equal(h.app.prepareTaskSharedElement(motionSourceCard('t1', motionRect(120, 240, 140, 18), 12.5, { dragging: true }), 't1'), false);
  assert.equal(h.app.prepareTaskSharedElement(motionSourceCard('t1', motionRect(0, 0, 0, 0), 12.5), 't1'), false);
  assert.equal(h.app.prepareTaskSharedElement({ closest() { return null; } }, 't1'), false);
  h.state.user = { ...h.state.user, active: false };
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), false);
  h.state.user = { ...h.state.user, active: true };
  h.window.matchMedia = () => ({ matches: true });
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), false);
  assert.equal(h.app.taskSharedMotion.pending, null);
});

test('shared task element morphs detail title with transform and opacity, then restores styles', () => {
  const h = loadApp();
  h.window.getComputedStyle = (element) => ({ fontSize: (element._fontSize || 26) + 'px' });
  const card = motionSourceCard('t1', motionRect(120, 240, 140, 18), 12.5);
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  const target = motionTarget(motionRect(40, 100, 420, 31), 26);
  h.elements.app.querySelector = (selector) => selector === '.detail-title' ? target : null;
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), true);
  assert.equal(h.app.taskSharedMotion.pending, null);
  assert.equal(target.animations.length, 1);
  const animation = target.animations[0];
  assert.equal(animation.options.duration, 200);
  assert.equal(animation.options.easing, 'cubic-bezier(0.23, 1, 0.32, 1)');
  assert.equal(animation.options.fill, 'none');
  assert.equal(animation.keyframes.length, 2);
  assert.equal(animation.keyframes[0].transform, 'translate3d(80.00px, 140.00px, 0) scale(0.481)');
  assert.equal(animation.keyframes[0].opacity, 0.7);
  assert.equal(animation.keyframes[1].transform, 'translate3d(0, 0, 0) scale(1)');
  assert.equal(animation.keyframes[1].opacity, 1);
  assert.equal(target.style.transformOrigin, 'left top');
  animation.onfinish();
  assert.equal(target.style.transformOrigin, '');
  assert.equal(h.app.taskSharedMotion.animation, null);
  assert.equal(h.app.taskSharedMotion.target, null);
});

test('shared task element falls back, respects reduced motion/session and cleans on rapid navigation', () => {
  const h = loadApp();
  h.window.getComputedStyle = (element) => ({ fontSize: (element._fontSize || 26) + 'px' });
  const card = motionSourceCard('t1', motionRect(120, 240, 140, 18), 12.5);
  const target = motionTarget(motionRect(40, 100, 420, 31), 26);
  h.elements.app.querySelector = (selector) => selector === '.detail-title' ? target : null;

  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  assert.equal(h.app.playTaskSharedElement({ name: 'board' }), false);
  assert.equal(h.app.taskSharedMotion.pending, null);
  assert.equal(target.animations.length, 0);

  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  const unsupported = { style: {}, getBoundingClientRect() { return motionRect(40, 100, 420, 31); } };
  h.elements.app.querySelector = () => unsupported;
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), false);
  assert.equal(unsupported.style.transformOrigin, undefined);
  assert.equal(h.app.taskSharedMotion.pending, null);

  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  const throwing = motionTarget(motionRect(40, 100, 420, 31), 26, false);
  h.elements.app.querySelector = () => throwing;
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), false);
  assert.equal(throwing.style.transformOrigin, '');

  h.elements.app.querySelector = () => target;
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  h.window.matchMedia = () => ({ matches: true });
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), false);
  assert.equal(target.animations.length, 0);
  h.window.matchMedia = () => ({ matches: false });

  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  const originalUser = h.state.user;
  h.state.user = { ...originalUser, role: 'member' };
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), false);
  h.state.user = originalUser;
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  h.app.advanceMotionSession();
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), false);
  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), true);
  assert.equal(target.animations.length, 1);
  const firstAnimation = target.animations[0];
  assert.equal(target.style.transformOrigin, 'left top');

  assert.equal(h.app.prepareTaskSharedElement(card, 't1'), true);
  assert.equal(h.app.playTaskSharedElement({ name: 'task', id: 't1' }), true);
  assert.equal(firstAnimation.canceled, 1);
  assert.equal(target.animations.length, 2);
  const secondAnimation = target.animations[1];
  h.app.resetTaskSharedMotion();
  assert.equal(secondAnimation.canceled, 1);
  assert.equal(target.style.transformOrigin, '');
  assert.equal(h.app.taskSharedMotion.pending, null);
  assert.equal(h.app.taskSharedMotion.animation, null);
});

test('shared task element wiring stays limited to board cards and task rows', () => {
  const source = fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
  assert.match(source, /const rowTaskLink = event\.target\.closest \? event\.target\.closest\('a\.task-row\[href\]'\) : null;/);
  assert.match(source, /prepareTaskSharedElement\(rowTaskLink, rowTaskId\)/);
  assert.match(source, /case 'open-task':\s*if \(Date\.now\(\) < suppressOpenUntil\) break;\s*prepareTaskSharedElement\(target, target\.dataset\.taskId\);\s*go\('#\/tarea\/' \+ target\.dataset\.taskId\);/);
  assert.match(source, /const card = event\.target\.closest\('\.task-card'\);\s*if \(card && event\.target===card && \(event\.key === 'Enter' \|\| event\.key === ' '\)\) \{\s*event\.preventDefault\(\);\s*prepareTaskSharedElement\(card, card\.dataset\.taskId\);\s*go\('#\/tarea\/' \+ card\.dataset\.taskId\);/);
  assert.match(source, /if \(location\.hash !== lastRenderedHash\) \{\s*lastRenderedHash = location\.hash;\s*window\.scrollTo\(0, 0\);\s*\}\s*playTaskSharedElement\(route\);/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(source, /const motionRoutes = new Set\(\[[^\]]*'task'/);
});

test('Solo el autor ve la papelera de comentarios, entradas y respuestas, incluso como superadmin', () => {
  const { app, window, tasks } = loadApp();
  const task = tasks[1];
  task.comments[0].userId = 'u1';
  task.comments.push({ ...task.comments[0], id: 'other', userId: 'u2' });
  Object.assign(window.DB, { getTask: () => task, getTaskHistory: () => [], getAttachments: () => [],
    getPrivateSpaceUser: () => null, getPrivateSpaceImages: () => [], getPrivateSpaceReactions: () => [],
    hasPrivateSpaceReaction: () => false, getPrivateSpaceReplies: () => [] });
  window.RichText.render = () => '';
  window.RichText.toolbarHTML = () => '';
  const detail = app.viewTaskDetail(task.id);
  assert.equal((detail.match(/data-action="delete-comment"/g) || []).length, 1);
  assert.match(detail, /data-action="delete-comment" data-task-id="t2" data-id="ct2"/);
  for (const authorId of ['u1','u2',null]) {
    const item = { id: 'item', authorId, title: 'Nota', body: 'Texto', createdAt: task.createdAt };
    assert.equal(app.privateSpaceEntryHTML(item).includes('edit-space-entry'), authorId === 'u1');
    assert.equal(app.privateSpaceReplyHTML(item).includes('edit-space-reply'), authorId === 'u1');
    assert.equal(app.privateSpaceEntryHTML(item).includes('delete-space-entry'), authorId === 'u1');
    assert.equal(app.privateSpaceReplyHTML(item).includes('delete-space-reply'), authorId === 'u1');
  }
});

test('Enter en lista y Shift+Enter no envían el comentario', () => {
  const { app, window } = loadApp();
  let list = true, sent = 0;
  window.RichText.sourceFor = () => ({ matches: () => true });
  window.RichText.inList = () => list;
  const target = { closest: s => s === 'form' ? { requestSubmit() { sent++; } } : null, matches: () => false };
  const key = { target, key: 'Enter', preventDefault() {} };
  app.onKeyDown(key);
  list = false;
  app.onKeyDown({ ...key, shiftKey: true });
  app.onKeyDown({ ...key, isComposing: true });
  assert.equal(sent, 0);
  app.onKeyDown(key);
  assert.equal(sent, 1);
});

test('Editor conserva los saltos internos y el siguiente elemento vacío con texto en negrita', () => {
  const sandbox = { window: {}, document: { readyState: 'loading', addEventListener() {} } };
  const source = fs.readFileSync(path.join(ROOT,'assets/rich-text.js'),'utf8')
    .replace('root.RichText={', 'root.RichText={listMarker,documentModel,serializeModel,');
  vm.runInNewContext(source, sandbox);
  const rich = sandbox.window.RichText;
  for (const token of ['1.', '1)']) assert.equal(rich.listMarker(token), 'ol');
  for (const token of ['-', '*', '+', '•']) assert.equal(rich.listMarker(token), 'ul');
  for (const token of ['a-', '1.2', 'a 1.', '']) assert.equal(rich.listMarker(token), '');
  const node = (tagName, ...childNodes) => ({ tagName, nodeType: 1, childNodes, lastChild: childNodes.at(-1),
    getAttribute: () => null, hasAttribute: () => false });
  const text = {nodeType: 3, nodeValue: 'Primero'};
  const br = node('BR');
  const editor = node('DIV', node('OL', node('LI', node('B', text, br, br)), node('LI', br)));
  const value = rich.serializeModel(rich.documentModel(editor));
  assert.equal(value, '1. __Primero__\n  \n2. ');
  assert.equal(rich.render(value), '<ol start="1"><li><strong>Primero</strong><br><br></li><li><br></li></ol>');
  assert.equal(rich.render('- Uno\n  Dos\n- Tres\nFin'), '<ul><li>Uno<br>Dos</li><li>Tres</li></ul><div class="rich-line">Fin</div>');
});

test('La capa de datos rechaza autores ajenos y no cambia la caché si RLS no elimina la fila', async () => {
  let count = 0, accepted = false;
  const client = { from() { count++; return this; }, delete() { return this; }, eq() { return this; },
    select() { return this; }, maybeSingle() { return { data: accepted ? { id: 'mine' } : null }; } };
  const sandbox = { window: { APP_CONFIG: { supabaseUrl: 'https://example.invalid', supabaseKey: 'fixture' },
    supabase: { createClient: () => client } } };
  const src = fs.readFileSync(path.join(ROOT,'assets/cloud.js'),'utf8').replace('  window.DB = {', `
    profile = {id:'a',active:true,role:'admin',isSuperAdmin:true};
    comments = [{id:'mine',userId:'a'}, {id:'theirs',userId:'b'}];
    tasks = [{id:'task',comments:comments.slice()}];
    privateSpaceEntries = privateSpaceReplies = [{id:'theirs',authorId:'b'}];
    privateSpaceImages = [{id:'theirs',uploadedBy:'b'}];
    window.DB = {`);
  vm.runInNewContext(src, sandbox);
  const db = sandbox.window.DB;
  await assert.rejects(db.updatePrivateSpaceEntry('theirs', {title:'Otro'}), /editar tu propio/);
  await assert.rejects(db.updatePrivateSpaceReply('theirs', 'Otro'), /editar tu propio/);
  await assert.rejects(db.uploadPrivateSpaceImage('theirs', {}), /editar tu propio/);
  await assert.rejects(db.deleteComment('task','theirs'), /propio/);
  for (const fn of [db.deletePrivateSpaceEntry,db.deletePrivateSpaceReply,db.deletePrivateSpaceImage]) {
    await assert.rejects(fn('theirs'), /propio/);
  }
  assert.equal(count,0);
  await assert.rejects(db.deleteComment('task','mine'), /No se pudo/);
  assert.equal(db.getTask('task').comments.length,2);
  accepted = true;
  await db.deleteComment('task','mine');
  assert.equal(db.getTask('task').comments.length,1);
  assert.equal(db.getTask('task').comments[0].id,'theirs');
});

test('La ampliación solo afecta al icono y respeta los estados de la campana', () => {
  const css = fs.readFileSync(path.join(ROOT, 'assets/nexus.css'), 'utf8');
  const hover = css.match(/@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/)[1];
  assert.match(hover, /:is\(\.nav-item, \.sidebar-space\):hover > \.icon,\s*\.nexus-app \.portal-global-bar \.portal-notification-button:not\(\.is-sleeping\):not\(\.is-waking\):hover > \.icon \{\s*transform: scale\(1\.10\);\s*\}/);
  assert.doesNotMatch(hover, /\.nav-item:active\s*\{[^}]*transform/);
});

test('El fondo modal conserva el contraste sin depender del desenfoque', () => {
  const css = fs.readFileSync(path.join(ROOT, 'assets/styles.css'), 'utf8');
  const nexus = fs.readFileSync(path.join(ROOT, 'assets/nexus.css'), 'utf8');
  assert.match(css, /\.modal-backdrop \{[^}]*background: rgba/);
  assert.match(css, /@media \(min-width: 769px\).*pointer: fine.*prefers-reduced-motion: no-preference.*prefers-reduced-transparency: reduce.*\{\s*\.modal-backdrop \{\s*-webkit-backdrop-filter: blur\(2px\);\s*backdrop-filter: blur\(2px\);\s*\}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.modal-backdrop, \.modal-backdrop > \.modal \{ animation: none !important/);
  assert.doesNotMatch(nexus, /\.modal-backdrop[^{]*\{[^}]*backdrop-filter/);
});

test('El autor puede guardar una nota y una respuesta propias con filtro de autoría', async () => {
  const filters = [];
  const client = {
    from(table) { this.table = table; return this; },
    update(fields) { this.fields = fields; return this; },
    eq(key, value) { filters.push([this.table,key,value]); return this; },
    select() { return this; },
    single() { return {data:{id:'mine',author_id:'a',...this.fields}}; }
  };
  const sandbox = {window:{APP_CONFIG:{supabaseUrl:'https://example.invalid',supabaseKey:'fixture'},
    supabase:{createClient:()=>client}}};
  const src = fs.readFileSync(path.join(ROOT,'assets/cloud.js'),'utf8').replace('  window.DB = {', `
    profile = {id:'a',active:true};
    privateSpaceEntries = [{id:'mine',authorId:'a'}];
    privateSpaceReplies = [{id:'mine',authorId:'a'}];
    window.DB = {`);
  vm.runInNewContext(src, sandbox);
  const db = sandbox.window.DB;
  assert.equal((await db.updatePrivateSpaceEntry('mine',{title:'Título nuevo'})).title,'Título nuevo');
  assert.equal((await db.updatePrivateSpaceReply('mine','Respuesta propia')).body,'Respuesta propia');
  assert.deepEqual(filters, ['private_space_entries','private_space_replies'].flatMap(table =>
    [[table,'id','mine'],[table,'author_id','a']]));
});

test('Retorno de tarea solo una vez al título visible de origen, tras una apertura completa', () => {
  for (const name of ['board', 'tasks']) {
    for (const mode of ['normal','hidden','session','reduced','rapid','other','role']) {
      const h = loadApp();
      const rect = motionRect(50, 80, 170, 18);
      const source = (name === 'board' ? motionSourceCard : motionSourceRow)('t1', rect, 13);
      const target = motionTarget(rect, 13);
      const detail = motionTarget(motionRect(120, 90, 240, 26), 26);
      target.contains = () => false;
      h.document.elementFromPoint = () => mode === 'hidden' ? null : target;
      h.elements.app.querySelector = selector => selector === '.detail-title' ? detail :
        selector.includes(name === 'board' ? '[data-task-id="t1"] .task-card-title' : '[href="#/tarea/t1"] .row-title') ? target : null;
      assert.ok(h.app.prepareTaskSharedElement(source,'t1'));
      assert.ok(h.app.playTaskSharedElement({name:'task',id:'t1'}));
      if (mode === 'rapid') h.app.cancelTaskSharedElementAnimation();
      else detail.animations[0].onfinish();
      if (mode === 'session') h.app.advanceMotionSession();
      if (mode === 'role') h.state.user.role = 'member';
      if (mode === 'reduced') h.window.matchMedia = () => ({matches:true});
      if (mode === 'other') h.app.playTaskSharedElement({name:'dashboard'});
      assert.equal(h.app.playTaskSharedElement({name}),mode === 'normal',mode);
      assert.equal(target.animations.length,mode === 'normal' ? 1 : 0);
      assert.equal(h.app.taskSharedMotion.back,null);
      assert.equal(h.app.playTaskSharedElement({name}),false);
    }
  }
});

test('Reflejo de bienvenida al entrar en Resumen para cada perfil, sin repetir en refrescos',()=>{
  for(const [role,department,isSuperAdmin] of [['admin','general',true],['member','general',false],['admin','hr',false],['member','it',false]]){
    const {app,elements,state}=loadApp();
    Object.assign(state.user,{role,department,isSuperAdmin});
    const render=(name,options)=>{app.renderShell({name},options);return elements.app.innerHTML;};
    assert.doesNotMatch(render('dashboard',{content:'Cargando'}),/welcome-enter/);
    const html=render('dashboard');
    assert.match(html,/nexus-dashboard welcome-enter/);
    assert.match(html,department==='general'&&!isSuperAdmin?/class="view-head"/:/class="hr-hero[ "]/);
    assert.match(html,/Hola, /);
    assert.doesNotMatch(render('dashboard'),/welcome-enter/);
    assert.doesNotMatch(render('tasks'),/welcome-enter/);
    assert.match(render('dashboard'),/welcome-enter/);
  }
});

test('Brillo decorativo con movimiento opcional y lupas separadas del campo de búsqueda',()=>{
  const css=fs.readFileSync(path.join(ROOT,'assets/nexus.css'),'utf8');
  assert.match(css,/\.search-box > \.icon \{ position: static; transform: none; flex: none;/);
  assert.match(css,/\.search-box \{ display: flex; align-items: center; gap: 8px;/);
  assert.match(css,/\.nexus-dashboard :is\(\.hr-hero, \.dash-nexus > \.view-head\)::after \{[^}]*pointer-events: none; z-index: -1;/);
  assert.match(css,/@media \(prefers-reduced-motion: no-preference\) \{\s*[^{}]*\.welcome-enter [^{}]*\{\s*animation: welcome-glint/);
  assert.match(css,/@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\) \{\s*[^{}]*:hover::after \{[^}]*transition: transform 850ms/);
});
