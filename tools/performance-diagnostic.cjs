/* Diagnóstico de rendimiento de Portal360 (fase 11a).
   Carga assets/app.js real en un VM de Node con DOM/DB sintéticos locales.
   No usa Supabase, red, navegador ni modifica producción.
   Uso: node --expose-gc tools/performance-diagnostic.cjs [--sizes=100,500,1000,5000] [--json] */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json');
const sizesArg = args.find((arg) => arg.startsWith('--sizes='));
const sizes = sizesArg
  ? sizesArg.slice('--sizes='.length).split(',').map((value) => parseInt(value, 10)).filter((value) => value > 0)
  : [100, 500, 1000, 5000];
const iterationsArg = args.find((arg) => arg.startsWith('--iterations='));
const requestedIterations = iterationsArg ? Math.max(1, parseInt(iterationsArg.slice('--iterations='.length), 10) || 3) : null;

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
const COLORS = ['#0066f9', '#0891b2', '#65a30d', '#7c3aed', '#be123c', '#d97706', '#0f766e', '#475569'];

function byteLength(text) {
  return Buffer.byteLength(text, 'utf8');
}

function makeUsers() {
  const list = [];
  for (let i = 1; i <= 12; i++) {
    list.push({
      id: 'u' + i,
      name: 'Persona ' + String(i).padStart(2, '0'),
      email: 'persona' + i + '@example.invalid',
      role: i === 1 ? 'admin' : (i === 3 ? 'admin' : 'member'),
      department: i === 1 ? 'general' : (i === 3 ? 'it' : (i % 3 === 2 ? 'hr' : 'general')),
      isSuperAdmin: i === 1,
      active: true,
      color: COLORS[i % COLORS.length],
      avatarUrl: null,
      avatarPreset: null
    });
  }
  list.push({
    id: 'u13',
    name: 'Persona inactiva',
    email: 'inactiva@example.invalid',
    role: 'member',
    department: 'general',
    isSuperAdmin: false,
    active: false,
    color: '#64748b',
    avatarUrl: null,
    avatarPreset: null
  });
  return list;
}

function makeTasks(count, usersList) {
  const activeIds = usersList.filter((user) => user.active).map((user) => user.id);
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  const comments = [];
  const tasks = [];
  for (let i = 0; i < count; i++) {
    const status = ['todo', 'doing', 'review', 'done'][i % 4];
    const priority = PRIORITIES[i % 4].id;
    const createdAt = new Date(base + i * 10 * 60 * 1000).toISOString();
    const updatedAt = new Date(base + i * 10 * 60 * 1000 + 30 * 60 * 1000).toISOString();
    const primary = activeIds[i % activeIds.length];
    const secondary = activeIds[(i + 5) % activeIds.length];
    const assigneeIds = i % 5 === 0 ? [] : i % 3 === 0 ? [primary] : [primary, secondary];
    const taskComments = [];
    if (i % 2 === 0) {
      const comment = {
        id: 'c' + (i + 1),
        userId: activeIds[(i + 2) % activeIds.length],
        body: 'Comentario sintético ' + (i + 1) + ' para medir el Resumen.',
        createdAt: new Date(base + i * 10 * 60 * 1000 + 60 * 60 * 1000).toISOString()
      };
      taskComments.push(comment);
      comments.push(comment);
    }
    tasks.push({
      id: 't' + (i + 1),
      title: 'Tarea sintética ' + (i + 1),
      description: 'Descripción sintética de la tarea ' + (i + 1) + ' para medir generación de HTML y recorridos.',
      status,
      priority,
      department: ['general', 'it', 'hr'][i % 3],
      createdBy: activeIds[(i + 1) % activeIds.length],
      assigneeIds,
      createdAt,
      updatedAt,
      completedAt: status === 'done' ? new Date(base + i * 10 * 60 * 1000 + 20 * 60 * 1000).toISOString() : null,
      comments: taskComments
    });
  }
  return { tasks, comments };
}

function makeElement(id) {
  let html = '';
  return {
    id,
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
      this.childNodes = html ? [{ nodeType: 1 }] : [];
    },
    textContent: ''
  };
}

function loadPortal(tasks, usersList) {
  const elements = {
    app: makeElement('app'),
    'modal-root': makeElement('modal-root'),
    'toast-root': makeElement('toast-root')
  };
  const document = {
    readyState: 'loading',
    documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute() { return null; } },
    getElementById(id) { return elements[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    createElement() { return makeElement('created'); },
    body: makeElement('body'),
    title: ''
  };
  const usersById = Object.fromEntries(usersList.map((user) => [user.id, user]));
  const counters = {
    getTasks: 0,
    getUser: 0,
    getUsers: 0,
    getResources: 0,
    taskAssigneeIds: 0,
    taskHasAssignee: 0,
    matchesQuery: 0,
    matchesAssignee: 0,
    sortForView: 0,
    sortedElements: 0
  };
  const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const DB = {
    escapeHtml(value) {
      return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (ch) => escapeMap[ch]);
    },
    STATUSES,
    PRIORITIES,
    AVATAR_COLORS: COLORS,
    getSessionUser() { return null; },
    getUser(id) { counters.getUser += 1; return usersById[id] || null; },
    getTaskUser(id) { return usersById[id] || null; },
    getUsers() { counters.getUsers += 1; return usersList; },
    getTasks() { counters.getTasks += 1; return tasks; },
    getTasksCount() { return tasks.length; },
    getResources() { counters.getResources += 1; return []; },
    getResourceFavorites() { return []; },
    isResourceFavorite() { return false; },
    getTask() { return null; },
    getTaskHistory() { return []; },
    getAttachments() { return []; },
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
    DB,
    __diagOps: counters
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
  for (const file of ['assets/view-components.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox);
  }
  const realView = sandbox.window.PortalView;
  sandbox.window.PortalView = Object.freeze(Object.assign({}, realView, {
    updateHTML(el, html) { return realView.updateHTML(el, html); }
  }));
  let source = fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
  const inject = (signature, bodyLine) => {
    const pattern = new RegExp('(' + signature.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\r?\\n)');
    if (!pattern.test(source)) throw new Error('No se encontró el punto de instrumentación: ' + signature);
    source = source.replace(pattern, '$1' + bodyLine + '\n');
  };
  inject('  function taskAssigneeIds(task) {', '    window.__diagOps.taskAssigneeIds += 1;');
  inject('  function taskHasAssignee(task, userId) {', '    window.__diagOps.taskHasAssignee += 1;');
  inject('  function matchesQuery(task, query) {', '    window.__diagOps.matchesQuery += 1;');
  inject('  function matchesAssignee(task, value) {', '    window.__diagOps.matchesAssignee += 1;');
  source = source.replace(
    /(  function sortForView\(tasks\) \{\r?\n)/,
    '$1    window.__diagOps.sortForView += 1;\n    window.__diagOps.sortedElements += tasks.length;\n'
  );
  source = source.replace(
    /\}\)\(\);\s*$/,
    '\n  window.__diagTest = { viewDashboard, viewBoard, viewTasks, state };\n})();\n'
  );
  vm.runInContext(source, sandbox);
  const app = sandbox.window.__diagTest;
  return { app, state: app.state, counters, usersById };
}

function resetCounters(counters) {
  for (const key of Object.keys(counters)) counters[key] = 0;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KiB';
  return bytes + ' B';
}

function measureScenario(size) {
  const usersList = makeUsers();
  const { tasks, comments } = makeTasks(size, usersList);
  const portal = loadPortal(tasks, usersList);
  const { app, state, counters, usersById } = portal;
  const admin = Object.assign({}, usersById.u1);
  const member = Object.assign({}, usersById.u4);
  const renderers = [
    {
      id: 'dashboardAdmin',
      label: 'Resumen (admin, todo)',
      setup() {
        state.user = admin;
        state.dashboardScope = 'all';
      },
      render() { return app.viewDashboard(); },
      resultCount(html) { return (html.match(/class="activity-row"/g) || []).length; }
    },
    {
      id: 'dashboardMember',
      label: 'Resumen (miembro)',
      setup() {
        state.user = member;
        state.dashboardScope = 'mine';
      },
      render() { return app.viewDashboard(); },
      resultCount(html) { return (html.match(/class="activity-row"/g) || []).length; }
    },
    {
      id: 'board',
      label: 'Tablero (todas)',
      setup() {
        state.user = admin;
        state.board = { q: '', assignee: 'all', priority: 'all' };
      },
      render() { return app.viewBoard(); },
      resultCount(html) { return (html.match(/class="task-card prio-/g) || []).length; }
    },
    {
      id: 'tasks',
      label: 'Tareas (activas)',
      setup() {
        state.user = admin;
        state.list = { q: '', status: 'active', assignee: 'all', priority: 'all', sort: 'newest' };
      },
      render() { return app.viewTasks(); },
      resultCount(html) { return (html.match(/class="task-row-wrap"/g) || []).length; }
    }
  ];
  const results = [];
  for (const renderer of renderers) {
    renderer.setup();
    renderer.render(); // warm-up
    const iterations = requestedIterations || (size >= 5000 ? 3 : 5);
    const durations = [];
    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      renderer.render();
      durations.push(performance.now() - start);
    }
    const memorySamples = [];
    const memoryRuns = size >= 5000 ? 2 : 3;
    let html = '';
    let snapshot = null;
    for (let run = 0; run < memoryRuns; run++) {
      renderer.setup();
      resetCounters(counters);
      if (global.gc) global.gc();
      const heapBefore = process.memoryUsage().heapUsed;
      html = renderer.render();
      const heapAfterAlloc = process.memoryUsage().heapUsed;
      snapshot = Object.assign({}, counters);
      globalThis.__diagSink = html;
      if (global.gc) {
        global.gc();
        global.gc();
      }
      const heapAfterGc = process.memoryUsage().heapUsed;
      globalThis.__diagSink = null;
      memorySamples.push({
        alloc: heapAfterAlloc - heapBefore,
        retained: global.gc ? heapAfterGc - heapBefore : null
      });
    }
    const allocBytes = Math.max(0, median(memorySamples.map((sample) => sample.alloc)));
    const retainedValues = memorySamples.map((sample) => sample.retained);
    const retainedHeap = global.gc ? Math.max(0, median(retainedValues)) : null;
    const htmlBytes = byteLength(html);
    const htmlTags = (html.match(/<[a-zA-Z]/g) || []).length;
    results.push({
      view: renderer.label,
      viewId: renderer.id,
      medianMs: Math.round(median(durations) * 100) / 100,
      htmlBytes,
      htmlKiB: Math.round((htmlBytes / 1024) * 10) / 10,
      htmlTags,
      heapAllocKiB: Math.round((allocBytes / 1024) * 10) / 10,
      retainedHeapKiB: retainedHeap === null ? null : Math.round((retainedHeap / 1024) * 10) / 10,
      resultCount: renderer.resultCount(html),
      counters: snapshot
    });
  }
  return {
    tasks: size,
    comments: comments.length,
    eventsApprox: size + Math.floor(size / 4) + comments.length,
    activeUsers: usersList.filter((user) => user.active).length,
    inactiveUsers: usersList.filter((user) => !user.active).length,
    results
  };
}

const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  gcAvailable: typeof global.gc === 'function',
  iterations: requestedIterations || '5 (<=1000) / 3 (>1000)',
  note: 'Tiempos y heap son observaciones del VM Node (GC/JIT variables); no son tiempos ni memoria de navegador; no usan Supabase.',
  scenarios: sizes.map(measureScenario)
};

if (jsonOnly) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('# Diagnóstico de rendimiento · fase 11a');
  console.log('');
  console.log('- Fecha: ' + report.generatedAt + ' · Node ' + report.node + ' · ' + report.platform + '/' + report.arch);
  console.log('- GC expuesto: ' + (report.gcAvailable ? 'sí (heap retenido medido con --expose-gc)' : 'no (ejecutar con node --expose-gc para memoria)'));
  console.log('- ' + report.note);
  console.log('');
  console.log('| Tareas | Vista | ms mediana | HTML | Etiquetas | Heap retenido aprox. | Heap neto aprox. | Resultados |');
  console.log('| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const scenario of report.scenarios) {
    for (const row of scenario.results) {
      console.log('| ' + scenario.tasks + ' | ' + row.view + ' | ' + row.medianMs.toFixed(2) + ' | ' + formatBytes(row.htmlBytes) + ' | ' + row.htmlTags + ' | ' + (row.retainedHeapKiB === null ? 'n/d' : row.retainedHeapKiB.toFixed(1) + ' KiB') + ' | ' + (row.heapAllocKiB === null ? 'n/d' : row.heapAllocKiB.toFixed(1) + ' KiB') + ' | ' + row.resultCount + ' |');
    }
  }
  console.log('');
  console.log('| Tareas | Vista | DB.getTasks | DB.getUser | DB.getUsers | taskAssigneeIds | taskHasAssignee | matchesQuery | sortForView · elementos |');
  console.log('| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const scenario of report.scenarios) {
    for (const row of scenario.results) {
      const c = row.counters;
      console.log('| ' + scenario.tasks + ' | ' + row.view + ' | ' + c.getTasks + ' | ' + c.getUser + ' | ' + c.getUsers + ' | ' + c.taskAssigneeIds + ' | ' + c.taskHasAssignee + ' | ' + c.matchesQuery + ' | ' + c.sortForView + ' · ' + c.sortedElements + ' |');
    }
  }
  console.log('');
  console.log('Fixtures: 12 usuarios activos, 1 inactivo, 1 comentario cada 2 tareas, 25 % completadas por escenario.');
  console.log('El heap de Node es aproximado y depende de GC/JIT; el tamaño HTML y las etiquetas son deterministas.');
}
