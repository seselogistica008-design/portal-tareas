'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const InventoryLoaderSrc = require('../assets/inventory-loader.js');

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
const flush = () => new Promise((resolve) => setImmediate(resolve));

function makeElement(id) {
  const el = {
    id,
    isConnected: true,
    hidden: false,
    offsetParent: null,
    dataset: {},
    children: [],
    textContent: '',
    innerHTML: '',
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: { setProperty() {} },
    setAttribute() {},
    removeAttribute() {},
    getAttribute() { return null; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    append() {},
    appendChild() {},
    replaceChildren() {},
    remove() { this.isConnected = false; },
    replaceWith(node) { this.replacedWith = node; },
    focus() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 1, height: 1 }; }
  };
  return el;
}

function makeWorkspace(events) {
  return {
    calls: events,
    mount(host, user, route, api, options) {
      events.mount.push({ host, user, route, api, options });
      host.innerHTML = '<section class="inventory-test-mounted" data-route="' + route + '">Inventario montado</section>';
      return { destroy() { host.innerHTML = ''; }, refresh() { events.refresh = (events.refresh || 0) + 1; } };
    },
    contextKey(user, route, assetId = null, assetFilter = null) {
      const read = !!(user && user.active === true && (user.role === 'admin' || user.role === 'member') &&
        (user.department === 'it' || (user.role === 'admin' && user.isSuperAdmin === true)));
      if (!read || !user.id || ['dashboard', 'assets', 'people', 'stock', 'catalogs', 'import'].indexOf(route) === -1) return null;
      if ((route === 'catalogs' || route === 'import') && user.role !== 'admin') return null;
      if (assetId !== null && route !== 'assets') return null;
      if (assetFilter !== null && route !== 'assets') return null;
      return JSON.stringify([user.id, route, assetId, assetFilter && assetFilter.kind, assetFilter && assetFilter.value]);
    },
    decodeAssetFilter(kind, value) {
      if (typeof value !== 'string') return null;
      if (kind === 'estado' && ['available', 'in_custody', 'unknown', 'operational', 'in_storage', 'repair', 'warranty', 'damaged', 'return_to_puebla', 'retired', 'lost'].includes(value)) {
        return Object.freeze({ kind, value });
      }
      if (kind === 'categoria' && /^[a-z][a-z0-9_]{1,39}$/.test(value)) return Object.freeze({ kind, value });
      return null;
    },
    mountTaskAssetPanel(host, api, taskId, actions) {
      events.panel.push({ host, api, taskId, actions });
      host.innerHTML = '<div class="task-assets-mounted">Activos relacionados</div>';
      return { destroy() { host.innerHTML = ''; }, refresh() {} };
    }
  };
}

function makeLoader() {
  const calls = [];
  return {
    calls,
    load() {
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      calls.push({ resolve, reject, promise });
      return promise;
    },
    isReady() { return false; }
  };
}

function loadApp(options = {}) {
  const roots = { inventory: null, taskAssets: null };
  let appHtml = '';
  const appEl = makeElement('app');
  Object.defineProperty(appEl, 'innerHTML', {
    get() { return appHtml; },
    set(value) {
      appHtml = String(value);
      roots.inventory = appHtml.includes('id="inventory-workspace-root"') ? makeElement('inventory-workspace-root') : null;
      roots.taskAssets = appHtml.includes('id="task-asset-links-root"') ? makeElement('task-asset-links-root') : null;
    }
  });
  const modalRoot = makeElement('modal-root');
  Object.defineProperty(modalRoot, 'firstElementChild', { get() { return null; } });
  const toastRoot = makeElement('toast-root');
  const document = {
    readyState: 'loading',
    documentElement: makeElement('html'),
    body: makeElement('body'),
    head: makeElement('head'),
    title: '',
    hidden: false,
    activeElement: null,
    getElementById(id) {
      if (id === 'app') return appEl;
      if (id === 'modal-root') return modalRoot;
      if (id === 'toast-root') return toastRoot;
      if (id === 'inventory-workspace-root') return roots.inventory;
      if (id === 'task-asset-links-root') return roots.taskAssets;
      return null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) { return makeElement(tag); },
    addEventListener() {},
    removeEventListener() {}
  };
  const location = { hash: options.hash || '#/', origin: 'http://localhost', pathname: '/' };
  const users = options.users || {
    u1: { id: 'u1', name: 'Ana', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9', email: 'ana@example.invalid' },
    u2: { id: 'u2', name: 'Beto', role: 'admin', department: 'it', active: true, color: '#0891b2', email: 'beto@example.invalid' },
    u3: { id: 'u3', name: 'Carla', role: 'member', department: 'it', active: true, color: '#65a30d', email: 'carla@example.invalid' },
    u4: { id: 'u4', name: 'Dani', role: 'member', department: 'general', active: true, color: '#7c3aed', email: 'dani@example.invalid' },
    u5: { id: 'u5', name: 'Inactivo', role: 'member', department: 'it', active: false, color: '#64748b', email: 'inactivo@example.invalid' }
  };
  let currentUser = options.user === undefined ? users.u1 : options.user;
  const tasks = Object.assign({}, options.tasks || {});
  const DB = {
    escapeHtml,
    STATUSES,
    PRIORITIES,
    AVATAR_COLORS: [],
    getSessionUser() { return currentUser; },
    isAuthenticated() { return !!currentUser; },
    isReady() { return true; },
    hasData() { return true; },
    ensureData() { return Promise.resolve(); },
    refreshData() { return Promise.resolve({ status: 'ready', changed: false }); },
    getTasks() { return Object.values(tasks); },
    getTask(id) { return tasks[id] || null; },
    getUser(id) { return users[id] || null; },
    getUsers() { return Object.values(users); },
    getResources() { return []; },
    getResourceFavorites() { return []; },
    isResourceFavorite() { return false; },
    portalNotificationCount() { return Promise.resolve(0); },
    getTaskHistory() { return []; },
    getAttachments() { return []; },
    inventoryAccess(owner) { return { owner }; },
    getSpecialMessagePair() { return Promise.resolve(null); }
  };
  const loader = options.loader || makeLoader();
  const windowObj = {
    location,
    navigator: {},
    matchMedia() { return { matches: false, addEventListener() {} }; },
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    setTimeout() {},
    clearTimeout() {},
    requestAnimationFrame() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    EMOJI_GROUPS: [],
    DB,
    InventoryLoader: loader,
    URL
  };
  if (options.workspace) windowObj.InventoryWorkspace = options.workspace;
  const sandbox = {
    window: windowObj,
    document,
    location,
    navigator: windowObj.navigator,
    console,
    URL,
    setTimeout() {},
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    localStorage: windowObj.localStorage,
    requestAnimationFrame() {}
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  vm.createContext(sandbox);
  for (const file of ['assets/icons.js', 'assets/format.js', 'assets/color.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox);
  }
  sandbox.window.CvCore = { canManageCv() { return false; }, canAccessCv() { return false; } };
  sandbox.window.RichText = {
    preview: (text) => String(text || '').replace(/<[^>]*>/g, ''),
    sourceFor() { return null; },
    render: (text) => '<p>' + String(text || '') + '</p>',
    toolbarHTML: () => ''
  };
  sandbox.window.SplanTool = { reset() {}, mount() {} };
  sandbox.window.QRTool = { mount() {} };
  sandbox.window.DB = DB;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/view-components.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/library-model.js'), 'utf8'), sandbox);
  const appSource = fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
  const testableSource = appSource.replace(
    /\}\)\(\);\s*$/,
    '\n  window.__appTest = { render, renderAuth, parseRoute, retryInventoryModule, refreshPortalData, onClick, state, inventoryReadAllowed, inventoryRoutePermitted, canShowTaskAssets };\n})();\n'
  );
  vm.runInContext(testableSource, sandbox);
  const app = sandbox.window.__appTest;
  app.state.user = currentUser;
  return {
    app,
    state: app.state,
    window: windowObj,
    document,
    location,
    loader,
    roots,
    get appHtml() { return appHtml; },
    getRoot(kind) { return roots[kind]; },
    setUser(user) { currentUser = user; },
    setUserAndState(user) { currentUser = user; },
    setWorkspace(workspace) { windowObj.InventoryWorkspace = workspace; }
  };
}

function createTask(overrides = {}) {
  return Object.assign({
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Tarea sintética IT',
    description: 'Detalle sintético',
    status: 'todo',
    priority: 'medium',
    department: 'it',
    createdBy: 'u1',
    assigneeIds: ['u1'],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    comments: []
  }, overrides);
}

test('rutas fuera de Inventarios no cargan el módulo y el enlace respeta el permiso', () => {
  const h = loadApp({ hash: '#/' });
  h.app.render();
  assert.equal(h.loader.calls.length, 0);
  assert.ok(h.appHtml.includes('href="#/inventarios"'));
  assert.equal(h.getRoot('inventory'), null);

  h.location.hash = '#/inventarios';
  h.setUser(h.window.DB.getUser('u4'));
  h.app.render();
  assert.equal(h.loader.calls.length, 0);
  assert.equal(h.location.hash, '#/');

  h.location.hash = '#/';
  h.app.render();
  assert.ok(!h.appHtml.includes('href="#/inventarios"'));
});

test('enlace directo a Inventarios muestra carga accesible, deduplica y monta el filtro decodificado', async () => {
  const h = loadApp({ hash: '#/inventarios/activos/estado/available' });
  const workspace = makeWorkspace({ mount: [], panel: [] });
  h.app.render();
  assert.equal(h.loader.calls.length, 1);
  let host = h.getRoot('inventory');
  assert.ok(host.innerHTML.includes('role="status"'));
  assert.ok(host.innerHTML.includes('Cargando módulo de inventarios'));
  assert.ok(host.innerHTML.includes('aria-busy="true"'));

  h.app.render();
  assert.equal(h.loader.calls.length, 1, 'llamadas concurrentes comparten la carga de la app');

  h.setWorkspace(workspace);
  h.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.mount.length, 1);
  assert.equal(workspace.calls.mount[0].route, 'assets');
  assert.deepEqual(workspace.calls.mount[0].options.assetFilter, { kind: 'estado', value: 'available' });
  host = h.getRoot('inventory');
  assert.ok(host.innerHTML.includes('inventory-test-mounted'));

  h.app.render();
  assert.equal(workspace.calls.mount.length, 1, 'reentrada reutiliza el montaje');
  assert.equal(workspace.calls.refresh, 1);

  h.location.hash = '#/';
  h.app.render();
  h.location.hash = '#/inventarios';
  h.app.render();
  assert.equal(workspace.calls.mount.length, 2, 'reingreso posterior vuelve a montar');
  assert.equal(workspace.calls.mount[1].route, 'dashboard');
  assert.equal(h.loader.calls.length, 1, 'el módulo ya cargado no vuelve a pedirse');
});

test('error de red muestra alerta accesible y el reintento controlado vuelve a cargar', async () => {
  const h = loadApp({ hash: '#/inventarios' });
  h.app.render();
  assert.equal(h.loader.calls.length, 1);
  h.loader.calls[0].reject(new Error('network'));
  await flush();
  let host = h.getRoot('inventory');
  assert.ok(host.innerHTML.includes('role="alert"'));
  assert.ok(host.innerHTML.includes('No se pudo cargar el módulo de inventarios'));
  assert.ok(host.innerHTML.includes('data-action="retry-inventory-module"'));
  assert.ok(host.innerHTML.includes('Reintentar'));

  h.app.render();
  assert.equal(h.loader.calls.length, 1, 'un render normal no reintenta automáticamente');
  assert.ok(h.getRoot('inventory').innerHTML.includes('role="alert"'));

  const retryButton = { dataset: { action: 'retry-inventory-module' }, classList: { contains() { return false; } } };
  retryButton.closest = function (selector) { return selector === '[data-action]' ? this : null; };
  await h.app.onClick({ target: retryButton, preventDefault() {}, stopPropagation() {} });
  assert.equal(h.loader.calls.length, 2);
  host = h.getRoot('inventory');
  assert.ok(host.innerHTML.includes('role="status"'));
  const workspace = makeWorkspace({ mount: [], panel: [] });
  h.setWorkspace(workspace);
  h.loader.calls[1].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.mount.length, 1);
  assert.ok(h.getRoot('inventory').innerHTML.includes('inventory-test-mounted'));
});

test('navegación rápida y cambio de sesión durante la carga no montan vistas obsoletas', async () => {
  const h = loadApp({ hash: '#/inventarios' });
  const workspace = makeWorkspace({ mount: [], panel: [] });
  h.app.render();
  assert.equal(h.loader.calls.length, 1);
  h.location.hash = '#/';
  h.app.render();
  h.setWorkspace(workspace);
  h.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.mount.length, 0, 'no monta si la ruta cambió');
  assert.ok(h.appHtml.includes('Resumen') || h.appHtml.includes('dashboard'));

  h.location.hash = '#/inventarios';
  h.app.render();
  assert.equal(workspace.calls.mount.length, 1);
  assert.equal(h.loader.calls.length, 1);

  const h2 = loadApp({ hash: '#/inventarios' });
  const workspace2 = makeWorkspace({ mount: [], panel: [] });
  h2.app.render();
  assert.equal(h2.loader.calls.length, 1);
  h2.setUser(h2.window.DB.getUser('u2'));
  h2.setWorkspace(workspace2);
  h2.app.render();
  assert.equal(h2.loader.calls.length, 1, 'el cambio de usuario reutiliza la carga en curso');
  h2.loader.calls[0].resolve(workspace2);
  await flush();
  assert.equal(workspace2.calls.mount.length, 1);
  assert.equal(workspace2.calls.mount[0].user.id, 'u2');

  const h3 = loadApp({ hash: '#/inventarios' });
  h3.app.render();
  h3.setUser(null);
  h3.app.render();
  assert.ok(h3.appHtml.includes('Inicia sesión'));
  h3.setWorkspace(makeWorkspace({ mount: [], panel: [] }));
  h3.loader.calls[0].resolve(h3.window.InventoryWorkspace);
  await flush();
  assert.ok(h3.appHtml.includes('Inicia sesión'), 'un cierre de sesión no publica la vista de inventarios');
});

test('permisos, secciones de administración y filtros inválidos se conservan antes y después de cargar', async () => {
  const hr = loadApp({ hash: '#/inventarios', user: { id: 'u4', name: 'Dani', role: 'member', department: 'general', active: true } });
  hr.app.render();
  assert.equal(hr.loader.calls.length, 0);
  assert.equal(hr.location.hash, '#/');

  const memberImport = loadApp({ hash: '#/inventarios/importar', user: { id: 'u3', name: 'Carla', role: 'member', department: 'it', active: true } });
  memberImport.app.render();
  assert.equal(memberImport.loader.calls.length, 0);
  assert.equal(memberImport.location.hash, '#/');

  const inactive = loadApp({ hash: '#/inventarios', user: { id: 'u5', name: 'Inactivo', role: 'member', department: 'it', active: false } });
  inactive.app.render();
  assert.equal(inactive.loader.calls.length, 0);

  const adminImport = loadApp({ hash: '#/inventarios/importar', user: { id: 'u2', name: 'Beto', role: 'admin', department: 'it', active: true } });
  const workspace = makeWorkspace({ mount: [], panel: [] });
  adminImport.app.render();
  adminImport.setWorkspace(workspace);
  adminImport.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.mount.length, 1);
  assert.equal(workspace.calls.mount[0].route, 'import');

  const invalidFilter = loadApp({ hash: '#/inventarios/activos/estado/desconocido' });
  invalidFilter.app.render();
  invalidFilter.setWorkspace(workspace);
  invalidFilter.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(invalidFilter.location.hash, '#/');
  assert.equal(workspace.calls.mount.length, 1, 'no monta un filtro inválido');
});

test('Activos relacionados del detalle IT se cargan bajo demanda, con error y reintento', async () => {
  const task = createTask();
  const h = loadApp({ hash: '#/tarea/' + task.id, tasks: { [task.id]: task } });
  const workspace = makeWorkspace({ mount: [], panel: [] });
  h.app.render();
  assert.ok(h.appHtml.includes('id="task-asset-links-root"'));
  assert.equal(h.loader.calls.length, 1);
  assert.ok(h.getRoot('taskAssets').innerHTML.includes('role="status"'));
  h.setWorkspace(workspace);
  h.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.panel.length, 1);
  assert.equal(workspace.calls.panel[0].taskId, task.id);
  assert.ok(h.getRoot('taskAssets').innerHTML.includes('task-assets-mounted'));

  const failed = loadApp({ hash: '#/tarea/' + task.id, tasks: { [task.id]: task } });
  failed.app.render();
  failed.loader.calls[0].reject(new Error('network'));
  await flush();
  const errorHost = failed.getRoot('taskAssets');
  assert.ok(errorHost.innerHTML.includes('role="alert"'));
  assert.ok(errorHost.innerHTML.includes('No se pudieron cargar los activos relacionados'));
  assert.ok(errorHost.innerHTML.includes('data-action="retry-inventory-module"'));
  failed.app.retryInventoryModule();
  assert.equal(failed.loader.calls.length, 2);
  const workspace2 = makeWorkspace({ mount: [], panel: [] });
  failed.setWorkspace(workspace2);
  failed.loader.calls[1].resolve(workspace2);
  await flush();
  assert.equal(workspace2.calls.panel.length, 1);

  const noInventory = createTask();
  const plainTask = loadApp({ hash: '#/tarea/' + noInventory.id, tasks: { [noInventory.id]: createTask({ department: 'general' }) } });
  plainTask.app.render();
  assert.ok(!plainTask.appHtml.includes('id="task-asset-links-root"'));
  assert.equal(plainTask.loader.calls.length, 0);

  const unauthorizedTask = loadApp({
    hash: '#/tarea/' + noInventory.id,
    user: { id: 'u4', name: 'Dani', role: 'member', department: 'general', active: true },
    tasks: { [noInventory.id]: createTask() }
  });
  unauthorizedTask.app.render();
  assert.ok(!unauthorizedTask.appHtml.includes('id="task-asset-links-root"'));
  assert.equal(unauthorizedTask.loader.calls.length, 0);
});

test('un refresco fallido bloquea la vista y la carga tardía no la sobrescribe; el siguiente refresco válido recupera', async () => {
  const h = loadApp({ hash: '#/inventarios' });
  const workspace = makeWorkspace({ mount: [], panel: [] });
  h.app.render();
  assert.equal(h.loader.calls.length, 1);
  const loadingHost = h.getRoot('inventory');
  h.window.DB.refreshData = async () => ({ status: 'error', message: 'sesión no verificada' });
  await h.app.refreshPortalData();
  assert.ok(loadingHost.textContent.includes('No se pudo verificar el acceso a inventarios'));

  // Un render intermedio en la misma ruta o tras ir y volver debe conservar el bloqueo.
  h.app.render();
  assert.equal(h.loader.calls.length, 1, 'el bloqueo no inicia una nueva carga');
  assert.ok(h.getRoot('inventory').textContent.includes('No se pudo verificar el acceso a inventarios'));
  h.location.hash = '#/perfil';
  h.app.render();
  h.location.hash = '#/inventarios';
  h.app.render();
  assert.ok(h.getRoot('inventory').textContent.includes('No se pudo verificar el acceso a inventarios'));

  h.setWorkspace(workspace);
  h.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.mount.length, 0, 'la carga tardía no monta sobre el bloqueo');
  assert.ok(h.getRoot('inventory').textContent.includes('No se pudo verificar el acceso a inventarios'));

  h.window.DB.refreshData = async () => ({ status: 'ready', changed: false });
  await h.app.refreshPortalData();
  assert.equal(workspace.calls.mount.length, 1, 'un refresco válido vuelve a montar el módulo');
  assert.ok(h.getRoot('inventory').innerHTML.includes('inventory-test-mounted'));
});

test('un refresco fallido bloquea los activos relacionados y un refresco válido los recupera', async () => {
  const task = createTask();
  const h = loadApp({ hash: '#/tarea/' + task.id, tasks: { [task.id]: task } });
  const workspace = makeWorkspace({ mount: [], panel: [] });
  h.app.render();
  assert.equal(h.loader.calls.length, 1);
  h.window.DB.refreshData = async () => ({ status: 'error', message: 'sesión no verificada' });
  await h.app.refreshPortalData();
  assert.ok(h.getRoot('taskAssets').textContent.includes('No se pudo verificar la sesión'));
  h.app.render();
  assert.ok(h.getRoot('taskAssets').textContent.includes('No se pudo verificar la sesión'));
  h.setWorkspace(workspace);
  h.loader.calls[0].resolve(workspace);
  await flush();
  assert.equal(workspace.calls.panel.length, 0, 'la carga tardía no monta sobre el bloqueo');
  assert.ok(h.getRoot('taskAssets').textContent.includes('No se pudo verificar la sesión'));
  h.window.DB.refreshData = async () => ({ status: 'ready', changed: false });
  await h.app.refreshPortalData();
  assert.equal(workspace.calls.panel.length, 1, 'un refresco válido recupera el panel');
  assert.ok(h.getRoot('taskAssets').innerHTML.includes('task-assets-mounted'));
});

test('precache PWA conserva los scripts diferidos y el arranque también excluye Inventarios', () => {
  const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const bootstrap = fs.readFileSync(path.join(ROOT, 'assets/test-bootstrap.js'), 'utf8');
  assert.ok(index.includes('assets/inventory-loader.js'));
  assert.ok(index.includes('assets/view-components.js'));
  assert.ok(bootstrap.includes('assets/inventory-loader.js'));
  assert.equal(bootstrap.includes('assets/inventory-workspace.js'), false);
  for (const entry of InventoryLoaderSrc.SCRIPTS) {
    assert.equal(index.includes('src="' + entry.src + '"'), false, 'no debe declarar ' + entry.src);
    assert.ok(sw.includes("'./" + entry.src + "'"), 'precache debe conservar ' + entry.src);
    assert.equal(bootstrap.includes(entry.src), false);
  }
  assert.ok(sw.includes("'./assets/inventory-loader.js'"));
  assert.ok(sw.includes("'./assets/inventory-import-view.css'"));
  const cacheVersion = sw.match(/CACHE_VERSION = 'portal-tareas-v(\d+)'/);
  assert.ok(cacheVersion && Number(cacheVersion[1]) >= 199);
  assert.equal(index.includes('inventory-import-view.css'), true);
});
