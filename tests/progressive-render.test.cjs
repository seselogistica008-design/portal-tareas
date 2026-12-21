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
    scrollTop: 0,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {},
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

function makeTasks(count, overrides) {
  const opts = overrides || {};
  const statusFor = opts.status || ((index) => ['todo', 'doing', 'review', 'done'][index % 4]);
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(4, '0');
    const status = statusFor(index);
    const priority = (opts.priority || ((i) => PRIORITIES[i % 4].id))(index);
    return {
      id: 't' + number,
      title: 'Tarea sintética ' + number,
      description: 'Descripción sintética ' + number + ' para probar renderizado progresivo.',
      status,
      priority,
      department: opts.department || 'general',
      createdBy: opts.createdBy || 'u1',
      assigneeIds: opts.assigneeIds || ['u1'],
      createdAt: new Date(base + index * 60000).toISOString(),
      updatedAt: new Date(base + index * 60000 + 30000).toISOString(),
      completedAt: status === 'done' ? new Date(base + index * 60000 + 45000).toISOString() : null,
      comments: index % 2 === 0 ? [{ id: 'c' + number, userId: 'u2', body: 'Comentario sintético', createdAt: base }] : []
    };
  });
}

function createUsers() {
  return {
    admin: { id: 'u1', name: 'Ana Admin', role: 'admin', department: 'general', isSuperAdmin: true, active: true, color: '#0066f9' },
    adminArea: { id: 'u2', name: 'Beto IT', role: 'admin', department: 'it', isSuperAdmin: false, active: true, color: '#0891b2' },
    member: { id: 'u4', name: 'Dani General', role: 'member', department: 'general', isSuperAdmin: false, active: true, color: '#65a30d' },
    inactive: { id: 'u5', name: 'Inactivo', role: 'member', department: 'general', isSuperAdmin: false, active: false, color: '#64748b' }
  };
}

function loadApp(options) {
  const opts = options || {};
  const users = createUsers();
  const currentUser = opts.user || users.admin;
  const tasks = opts.tasks || makeTasks(opts.taskCount || 0);
  const elements = {
    app: fakeElement('app'),
    'modal-root': fakeElement('modal-root'),
    'toast-root': fakeElement('toast-root'),
    'board-results': fakeElement('board-results'),
    'list-results': fakeElement('list-results')
  };
  const dom = {
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  const document = {
    readyState: 'loading',
    documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute() { return null; } },
    getElementById(id) { return elements[id] || null; },
    querySelector(selector) { return dom.querySelector(selector); },
    querySelectorAll(selector) { return dom.querySelectorAll(selector); },
    addEventListener() {},
    removeEventListener() {},
    createElement() { return fakeElement('created'); },
    body: fakeElement('body'),
    title: ''
  };
  const counters = { getTasks: 0, updateTask: 0 };
  const DB = {
    escapeHtml,
    STATUSES,
    PRIORITIES,
    AVATAR_COLORS: [],
    getSessionUser() { return currentUser; },
    getUser(id) { return Object.values(users).find((user) => user.id === id) || null; },
    getUsers() { return Object.values(users); },
    getTaskUser(id) { return Object.values(users).find((user) => user.id === id) || null; },
    getTask(id) { return tasks.find((task) => task.id === id) || null; },
    getTasks() { counters.getTasks += 1; return tasks; },
    getResources() { return []; },
    getResourceFavorites() { return []; },
    isResourceFavorite() { return false; },
    getTaskHistory() { return []; },
    getAttachments() { return []; },
    portalNotificationCount: async () => 0,
    specialMessagePair: async () => null,
    getLibraryCategories: () => [],
    getLibraryFolders: () => [],
    getLibraryDocuments: () => [],
    getLibraryVersions: () => [],
    getPrivateSpaceEntries: () => [],
    getCvDocuments: () => [],
    isReady() { return true; },
    isAuthenticated() { return true; },
    hasData() { return true; },
    ensureData: async () => true,
    refreshData: async () => ({ status: 'ready', changed: false }),
    async updateTask(id, patch) {
      counters.updateTask += 1;
      const task = tasks.find((entry) => entry.id === id);
      if (!task) return null;
      Object.assign(task, patch);
      return task;
    }
  };
  const windowObj = {
    location: { hash: '#/tareas', origin: 'http://localhost', pathname: '/' },
    navigator: {},
    matchMedia: null,
    addEventListener() {},
    removeEventListener() {},
    setTimeout() {},
    clearTimeout() {},
    requestAnimationFrame() {},
    scrollTo() {},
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
    '\n  window.__appTest = { state, listResultsHTML, boardResultsHTML, getListTasks, getBoardTasks, loadMoreList, loadMoreBoard, refreshList, refreshBoard, onInput, applyFilter, resetTaskViewState, onDragStart, onDrop };\n})();\n'
  );
  vm.runInContext(testableSource, sandbox);
  const app = sandbox.window.__appTest;
  app.state.user = currentUser;
  return { app, state: app.state, counters, elements, dom, tasks, users, currentUser, location: windowObj.location };
}

function searchTarget(selector, value) {
  return {
    value,
    matches(candidate) { return candidate === selector; },
    closest() { return null; }
  };
}

function countMatches(text, pattern) {
  return (text.match(pattern) || []).length;
}

function boardColumnHTML(html, status) {
  const marker = '<section class="board-col" data-status="' + status + '">';
  const start = html.indexOf(marker);
  if (start === -1) return '';
  const rest = html.slice(start);
  const next = rest.indexOf('<section class="board-col"', marker.length);
  return next === -1 ? rest : rest.slice(0, next);
}

function boardCardCount(html, status) {
  return countMatches(boardColumnHTML(html, status), /<article class="task-card /g);
}

function focusSpy() {
  return {
    focusCalls: [],
    scrollCalls: [],
    focus(options) { this.focusCalls.push(options); },
    scrollIntoView(options) { this.scrollCalls.push(options); }
  };
}

test('Lista acota el primer lote a 100 filas, conserva orden y muestra expansión exacta', () => {
  const h100 = loadApp({ taskCount: 100 });
  h100.state.list.status = 'all';
  const html100 = h100.app.listResultsHTML();
  assert.equal(countMatches(html100, /<div class="task-row-wrap">/g), 100);
  assert.ok(html100.includes('100 de 100 tareas'));
  assert.equal(html100.includes('data-action="load-more-list"'), false);

  const h = loadApp({ taskCount: 101 });
  h.state.list.status = 'all';
  const html = h.app.listResultsHTML();
  assert.equal(countMatches(html, /<div class="task-row-wrap">/g), 100);
  assert.ok(html.includes('101 de 101 tareas'));
  assert.ok(html.includes('Mostrar 1 tarea más (1 restante)'));
  const ordered = h.app.getListTasks().slice(0, 100).map((task) => task.title);
  let previous = -1;
  for (const title of ordered) {
    const position = html.indexOf('>' + escapeHtml(title) + '<');
    assert.ok(position > previous, 'se conserva el orden de la lista');
    previous = position;
  }
  assert.equal(html.includes('>Tarea sintética 0001<'), false, 'la tarea fuera del lote no se pinta aún');
});

test('Lista expande por lotes, enfoca la primera fila nueva y no muestra el control al terminar', () => {
  const h = loadApp({ taskCount: 201 });
  h.state.list.status = 'all';
  const rows = Array.from({ length: 201 }, () => focusSpy());
  const nextButton = focusSpy();
  h.dom.querySelectorAll = (selector) => selector.includes('.task-row') ? rows : [];
  h.dom.querySelector = (selector) => selector === '[data-action="load-more-list"]' ? nextButton : null;
  h.app.loadMoreList();
  assert.equal(h.state.list.limit, 200);
  assert.equal(countMatches(h.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 200);
  assert.ok(h.elements['list-results'].innerHTML.includes('Mostrar 1 tarea más (1 restante)'));
  assert.equal(rows[100].focusCalls.length, 1);
  assert.equal(rows[100].focusCalls[0].preventScroll, true);
  assert.equal(rows[100].scrollCalls.length, 1);
  assert.equal(rows[100].scrollCalls[0].block, 'nearest');
  assert.equal(nextButton.focusCalls.length, 0);

  h.dom.querySelector = () => null;
  h.app.loadMoreList();
  assert.equal(h.state.list.limit, 300);
  assert.equal(countMatches(h.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 201);
  assert.equal(h.elements['list-results'].innerHTML.includes('data-action="load-more-list"'), false);
  assert.equal(rows[200].focusCalls.length, 1);
  assert.equal(rows[200].scrollCalls.length, 1);
});

test('Lista busca y filtra sobre todo el conjunto y reinicia el lote al cambiar filtros', () => {
  const h = loadApp({ taskCount: 250 });
  h.state.list.status = 'all';
  h.state.list.limit = 200;
  h.app.refreshList();
  assert.equal(countMatches(h.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 200);

  h.app.onInput({ target: searchTarget('[data-search="list"]', 'Tarea sintética 0010') });
  assert.equal(h.state.list.limit, 100);
  const filtered = h.elements['list-results'].innerHTML;
  assert.equal(countMatches(filtered, /<div class="task-row-wrap">/g), 1);
  assert.ok(filtered.includes('>Tarea sintética 0010<'), 'encuentra una coincidencia fuera del primer lote');
  assert.ok(filtered.includes('1 de 250 tareas'));
  assert.equal(filtered.includes('data-action="load-more-list"'), false);

  h.app.onInput({ target: searchTarget('[data-search="list"]', '') });
  assert.equal(h.state.list.limit, 100);
  assert.equal(countMatches(h.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 100);

  h.state.list.limit = 200;
  h.app.applyFilter('list-priority', 'high');
  assert.equal(h.state.list.limit, 100);
  h.state.list.limit = 200;
  h.app.applyFilter('list-priority', 'high');
  assert.equal(h.state.list.limit, 200, 'un filtro repetido no reinicia el lote');
});

test('Lista conserva límites totales, permisos por rol y coherencia tras mutaciones', () => {
  const admin = loadApp({ taskCount: 150, tasks: makeTasks(150, { status: () => 'todo' }) });
  admin.state.list.status = 'all';
  const adminHtml = admin.app.listResultsHTML();
  assert.equal(countMatches(adminHtml, /<div class="task-row-wrap">/g), 100);
  assert.equal(countMatches(adminHtml, /class="row-delete"/g), 100);
  assert.ok(adminHtml.includes('150 de 150 tareas'));
  assert.ok(adminHtml.includes('Mostrar 50 tareas más (50 restantes)'));

  const member = loadApp({ taskCount: 150, tasks: makeTasks(150, { status: () => 'todo' }), user: createUsers().member });
  member.state.list.status = 'all';
  assert.equal(countMatches(member.app.listResultsHTML(), /class="row-delete"/g), 0);
  member.app.loadMoreList();
  assert.equal(countMatches(member.elements['list-results'].innerHTML, /class="row-delete"/g), 0);
  assert.equal(countMatches(member.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 150);

  admin.app.loadMoreList();
  assert.equal(countMatches(admin.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 150);
  assert.equal(admin.elements['list-results'].innerHTML.includes('data-action="load-more-list"'), false);
  admin.tasks.pop();
  admin.app.refreshList();
  assert.ok(admin.elements['list-results'].innerHTML.includes('149 de 149 tareas'));
  assert.equal(countMatches(admin.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 149);
  admin.tasks.push(makeTasks(1, { status: () => 'todo' })[0]);
  admin.app.refreshList();
  assert.ok(admin.elements['list-results'].innerHTML.includes('150 de 150 tareas'));
  assert.equal(countMatches(admin.elements['list-results'].innerHTML, /<div class="task-row-wrap">/g), 150);
  assert.equal(admin.state.list.limit, 200);
});

test('Tablero aplica 50 tarjetas por columna, conserva totales y expande columnas por separado', () => {
  const h = loadApp({ tasks: makeTasks(600) });
  const html = h.app.boardResultsHTML();
  assert.equal(boardCardCount(html, 'todo'), 50);
  assert.equal(boardCardCount(html, 'doing'), 50);
  assert.equal(boardCardCount(html, 'review'), 50);
  assert.equal(boardCardCount(html, 'done'), 50);
  assert.deepEqual(Array.from(html.matchAll(/<span class="count-pill">(\d+)<\/span>/g), (match) => match[1]), ['150', '150', '150', '150']);
  assert.equal(countMatches(html, /data-action="load-more-board"/g), 4);
  assert.ok(html.includes('Mostrar 50 más (100 restantes)'));

  h.app.loadMoreBoard('todo');
  let updated = h.app.boardResultsHTML();
  assert.equal(boardCardCount(updated, 'todo'), 100);
  assert.equal(boardCardCount(updated, 'doing'), 50);
  assert.equal(h.state.board.limits.todo, 100);
  assert.equal(h.state.board.limits.doing, 50);
  assert.ok(boardColumnHTML(updated, 'todo').includes('Mostrar 50 más (50 restantes)'));

  h.app.loadMoreBoard('todo');
  updated = h.app.boardResultsHTML();
  assert.equal(boardCardCount(updated, 'todo'), 150);
  assert.equal(boardColumnHTML(updated, 'todo').includes('data-action="load-more-board"'), false);
  assert.ok(boardColumnHTML(updated, 'doing').includes('data-action="load-more-board"'));
  assert.deepEqual(Array.from(updated.matchAll(/<span class="count-pill">(\d+)<\/span>/g), (match) => match[1]), ['150', '150', '150', '150']);

  h.app.loadMoreBoard('done');
  updated = h.app.boardResultsHTML();
  assert.equal(boardCardCount(updated, 'done'), 100);
  assert.equal(boardCardCount(updated, 'review'), 50);
});

test('Tablero muestra columnas vacías sin control y soporta lotes pequeños exactos', () => {
  const empty = loadApp({ taskCount: 0 });
  const emptyHtml = empty.app.boardResultsHTML();
  assert.ok(emptyHtml.includes('Tu tablero está vacío'));
  assert.equal(emptyHtml.includes('data-action="load-more-board"'), false);

  const h = loadApp({ tasks: makeTasks(51, { status: () => 'todo' }) });
  const html = h.app.boardResultsHTML();
  assert.equal(boardCardCount(html, 'todo'), 50);
  assert.equal(boardCardCount(html, 'doing'), 0);
  const todoColumn = boardColumnHTML(html, 'todo');
  assert.ok(todoColumn.includes('Mostrar 1 más (1 restante)'));
  assert.ok(todoColumn.includes('aria-label="Mostrar 1 tarea más en Pendiente; queda 1"'));
  const doingColumn = boardColumnHTML(html, 'doing');
  assert.ok(doingColumn.includes('Sin tareas con estos filtros') || doingColumn.includes('Suelta una tarea aquí'));
  assert.equal(doingColumn.includes('data-action="load-more-board"'), false);

  h.app.loadMoreBoard('todo');
  const expanded = h.app.boardResultsHTML();
  assert.equal(boardCardCount(expanded, 'todo'), 51);
  assert.equal(boardColumnHTML(expanded, 'todo').includes('data-action="load-more-board"'), false);
});

test('Tablero busca y filtra todo el conjunto y reinicia todos los lotes', () => {
  const h = loadApp({ tasks: makeTasks(300, { status: () => 'todo' }) });
  h.state.board.limits.todo = 150;
  h.app.refreshBoard();
  assert.equal(boardCardCount(h.elements['board-results'].innerHTML, 'todo'), 150);

  h.app.onInput({ target: searchTarget('[data-search="board"]', 'Tarea sintética 0250') });
  assert.equal(h.state.board.limits.todo, 50);
  assert.equal(h.state.board.limits.doing, 50);
  assert.equal(h.state.board.limits.review, 50);
  assert.equal(h.state.board.limits.done, 50);
  const filtered = h.elements['board-results'].innerHTML;
  assert.equal(boardCardCount(filtered, 'todo'), 1);
  assert.ok(filtered.includes('data-task-id="t0250"'));
  assert.ok(filtered.includes('<strong>1</strong> de 300 tareas visibles'));
  assert.equal(filtered.includes('data-action="load-more-board"'), false);

  h.app.onInput({ target: searchTarget('[data-search="board"]', '') });
  assert.equal(boardCardCount(h.elements['board-results'].innerHTML, 'todo'), 50);
  assert.ok(h.elements['board-results'].innerHTML.includes('Mostrar 50 más (250 restantes)'));

  h.state.board.limits.todo = 150;
  h.app.applyFilter('board-priority', 'high');
  assert.equal(h.state.board.limits.todo, 50);
  h.state.board.limits.todo = 150;
  h.app.applyFilter('board-priority', 'high');
  assert.equal(h.state.board.limits.todo, 150);
});

test('Tablero refleja mutaciones y cambios de columna sin perder lotes expandidos', () => {
  const h = loadApp({ tasks: makeTasks(120, { status: () => 'todo' }) });
  h.app.loadMoreBoard('todo');
  assert.equal(h.state.board.limits.todo, 100);
  h.app.loadMoreBoard('todo');
  assert.equal(h.state.board.limits.todo, 150);
  assert.equal(boardCardCount(h.app.boardResultsHTML(), 'todo'), 120);

  const moved = h.tasks[h.tasks.length - 1];
  moved.status = 'doing';
  const html = h.app.boardResultsHTML();
  assert.deepEqual(Array.from(html.matchAll(/<span class="count-pill">(\d+)<\/span>/g), (match) => match[1]), ['119', '1', '0', '0']);
  assert.equal(boardCardCount(html, 'todo'), 119);
  assert.equal(boardCardCount(html, 'doing'), 1);
  assert.equal(h.state.board.limits.todo, 150);
  assert.ok(boardColumnHTML(html, 'doing').includes(moved.id));

  const rest = h.tasks.slice(0, -1);
  rest[0].status = 'done';
  const doneHtml = h.app.boardResultsHTML();
  assert.ok(boardColumnHTML(doneHtml, 'done').includes(rest[0].id));
  assert.equal(boardColumnHTML(doneHtml, 'todo').includes(rest[0].id), false);
});

test('Reinicio de sesión limpia filtros y límites de Tareas y Tablero', () => {
  const h = loadApp({ tasks: makeTasks(150) });
  h.state.list.q = 'consulta';
  h.state.list.limit = 300;
  h.state.board.priority = 'high';
  h.state.board.limits.todo = 150;
  h.app.resetTaskViewState();
  assert.deepEqual(JSON.parse(JSON.stringify(h.state.list)), { q: '', status: 'active', assignee: 'all', priority: 'all', sort: 'newest', limit: 100 });
  assert.deepEqual(JSON.parse(JSON.stringify(h.state.board)), { q: '', assignee: 'all', priority: 'all', limits: { todo: 50, doing: 50, review: 50, done: 50 } });
});

test('Tablero arrastra y suelta sin perder lotes parciales ni impedir columnas vacías', async () => {
  const h = loadApp({ tasks: makeTasks(120, { status: () => 'todo' }) });
  h.location.hash = '#/tablero';
  h.state.board.limits.todo = 100;
  const moved = h.tasks[h.tasks.length - 1];
  assert.ok(boardColumnHTML(h.app.boardResultsHTML(), 'todo').includes(moved.id), 'la tarjeta existe en la columna parcial antes de arrastrar');
  const data = {};
  const transfer = {
    effectAllowed: '',
    setData(type, value) { data[type] = value; },
    getData(type) { return data[type] || ''; }
  };
  const card = { dataset: { taskId: moved.id }, classList: { add() {}, remove() {} } };
  h.app.onDragStart({
    target: { closest: (selector) => selector === '.task-card' ? card : null },
    dataTransfer: transfer
  });
  assert.equal(data['text/plain'], moved.id);
  assert.equal(transfer.effectAllowed, 'move');

  const columnClasses = [];
  const column = {
    dataset: { status: 'done' },
    classList: { remove(name) { columnClasses.push(name); } }
  };
  const dropEvent = {
    preventDefault() {},
    target: { closest: (selector) => selector === '.board-col-body' ? column : null },
    dataTransfer: transfer
  };
  await h.app.onDrop(dropEvent);
  assert.equal(h.counters.updateTask, 1);
  assert.equal(moved.status, 'done');
  assert.equal(columnClasses.includes('drop-target'), true);
  assert.equal(h.state.board.limits.todo, 100);
  assert.equal(h.state.board.limits.done, 50);
  const rendered = h.elements.app.innerHTML;
  assert.ok(boardColumnHTML(rendered, 'done').includes(moved.id));
  assert.equal(boardColumnHTML(rendered, 'todo').includes(moved.id), false);
  assert.ok(rendered.includes('Mostrar 19 más (19 restantes)'), 'la columna origen conserva el lote parcial');
});

test('Tablero enfoca el botón al expandir y la primera tarjeta nueva al agotar la columna', () => {
  const h = loadApp({ tasks: makeTasks(120, { status: () => 'todo' }) });
  const nextButton = focusSpy();
  h.dom.querySelector = (selector) => selector === '[data-action="load-more-board"][data-status="todo"]' ? nextButton : null;
  h.app.loadMoreBoard('todo');
  assert.equal(h.state.board.limits.todo, 100);
  assert.equal(nextButton.focusCalls.length, 1);
  assert.equal(nextButton.focusCalls[0].preventScroll, true);
  assert.equal(nextButton.scrollCalls.length, 1);

  const cards = Array.from({ length: 120 }, () => focusSpy());
  h.dom.querySelector = () => null;
  h.dom.querySelectorAll = (selector) => selector.includes('.task-card') ? cards : [];
  h.app.loadMoreBoard('todo');
  assert.equal(h.state.board.limits.todo, 150);
  assert.equal(cards[100].focusCalls.length, 1);
  assert.equal(cards[100].scrollCalls.length, 1);
  assert.equal(cards[100].scrollCalls[0].block, 'nearest');
});

test('Soltar una tarjeta antigua en una columna parcial amplía el lote destino para mostrarla', async () => {
  const tasks = makeTasks(120, { status: (index) => index === 0 ? 'todo' : 'doing' });
  const h = loadApp({ tasks });
  h.location.hash = '#/tablero';
  const moved = h.tasks[0];
  assert.ok(boardColumnHTML(h.app.boardResultsHTML(), 'todo').includes(moved.id));
  const column = { dataset: { status: 'doing' }, classList: { remove() {} } };
  const transfer = { getData: () => moved.id };
  await h.app.onDrop({
    preventDefault() {},
    target: { closest: (selector) => selector === '.board-col-body' ? column : null },
    dataTransfer: transfer
  });
  assert.equal(moved.status, 'doing');
  assert.equal(h.state.board.limits.doing, 150, 'se amplía al siguiente lote de 50 para incluir la tarjeta movida');
  const rendered = h.app.boardResultsHTML();
  const doingColumn = boardColumnHTML(rendered, 'doing');
  assert.ok(doingColumn.includes(moved.id));
  assert.equal(boardCardCount(rendered, 'doing'), 120);
  assert.equal(boardColumnHTML(rendered, 'todo').includes(moved.id), false);
});

test('Tareas y Tablero inician vacíos sin controles de expansión', () => {
  const h = loadApp({ taskCount: 0 });
  const listHtml = h.app.listResultsHTML();
  assert.ok(listHtml.includes('Aún no hay tareas'));
  assert.equal(listHtml.includes('data-action="load-more-list"'), false);
  const filtered = loadApp({ tasks: makeTasks(10, { status: () => 'done' }) });
  filtered.state.list.status = 'active';
  const filteredHtml = filtered.app.listResultsHTML();
  assert.ok(filteredHtml.includes('Sin resultados'));
  assert.equal(filteredHtml.includes('data-action="load-more-list"'), false);
});
