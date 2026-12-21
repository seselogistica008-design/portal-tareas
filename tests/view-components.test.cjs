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

function load() {
  const sandbox = { window: {}, URL: URL };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/icons.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/format.js'), 'utf8'), sandbox);
  sandbox.window.DB = { escapeHtml, STATUSES, PRIORITIES };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/view-components.js'), 'utf8'), sandbox);
  return sandbox.window.PortalView;
}

test('PortalView expone el contrato congelado de componentes de vista', () => {
  const View = load();
  assert.ok(View && Object.isFrozen(View));
  for (const name of ['viewHead', 'emptyState', 'statCard', 'chartCardHTML', 'statusBarsHTML', 'areaChartHTML', 'priorityDonutHTML', 'normalizeSearch', 'searchChanged', 'updateHTML']) {
    assert.equal(typeof View[name], 'function', name);
  }
});

test('viewHead arma encabezado con eyebrow, subtítulo y acciones opcionales', () => {
  const View = load();
  assert.equal(
    View.viewHead({ title: 'Resumen' }),
    '<div class="view-head"><div class="view-head-main"><h1>Resumen</h1></div></div>'
  );
  const html = View.viewHead({ eyebrow: 'Hoy', title: 'Tareas', sub: '2 abiertas', actions: '<button>Nueva</button>' });
  assert.equal(
    html,
    '<div class="view-head"><div class="view-head-main"><p class="eyebrow">Hoy</p><h1>Tareas</h1><p class="sub">2 abiertas</p></div><div class="view-actions"><button>Nueva</button></div></div>'
  );
});

test('emptyState conserva el markup, el icono y los bloques opcionales', () => {
  const View = load();
  const minimal = View.emptyState({ title: 'Sin datos' });
  assert.ok(minimal.startsWith('<div class="empty "><span class="empty-icon"><svg class="icon"'));
  assert.ok(minimal.includes('<h3>Sin datos</h3>'));
  assert.ok(!minimal.includes('<p>'));
  assert.ok(!minimal.includes('empty-action'));
  assert.ok(minimal.includes('viewBox="0 0 24 24"'));
  const full = View.emptyState({ compact: true, iconName: 'search', title: 'Sin resultados', text: 'Prueba otra búsqueda.', action: '<button>Limpiar</button>' });
  assert.ok(full.startsWith('<div class="empty empty-compact">'));
  assert.ok(full.includes('<h3>Sin resultados</h3>'));
  assert.ok(full.includes('<p>Prueba otra búsqueda.</p>'));
  assert.ok(full.includes('<div class="empty-action"><button>Limpiar</button></div>'));
});

test('statCard genera botón KPI con atributos escapados y estructura estable', () => {
  const View = load();
  const html = View.statCard('inbox', 'indigo', 4, 'Tareas abiertas', 'A tu cargo', 'open');
  assert.ok(html.startsWith('<button type="button" class="stat-card card stat-clickable" data-action="stat-tasks"'));
  assert.ok(html.includes('data-stat-kind="open"'));
  assert.ok(html.includes('data-stat-label="Tareas abiertas"'));
  assert.ok(html.includes('<span class="stat-icon tone-indigo">'));
  assert.ok(html.includes('<span class="stat-note">A tu cargo</span>'));
  assert.ok(html.includes('<span class="stat-value">4</span>'));
  assert.ok(html.includes('<span class="stat-label">Tareas abiertas</span>'));
  assert.ok(html.endsWith('</button>'));
  const escaped = View.statCard('clock', 'blue', 0, 'A & "B"', 'A tu cargo', 'x"><y');
  assert.ok(escaped.includes('data-stat-kind="x&quot;&gt;&lt;y"'));
  assert.ok(escaped.includes('data-stat-label="A &amp; &quot;B&quot;"'));
  assert.ok(escaped.includes('<span class="stat-note">A tu cargo</span>'));
});

test('chartCardHTML escapa título y subtítulo y conserva el cuerpo recibido', () => {
  const View = load();
  const html = View.chartCardHTML('Tareas & <abiertas>', 'Por estado', '<div class="chart-bars"></div>');
  assert.equal(
    html,
    '<section class="card chart-card"><div class="card-head"><div><h2>Tareas &amp; &lt;abiertas&gt;</h2><p class="card-sub">Por estado</p></div></div><div class="chart-body"><div class="chart-bars"></div></div></section>'
  );
});

test('statusBarsHTML cubre vacío, porcentajes, orden de estados y plural', () => {
  const View = load();
  assert.equal(View.statusBarsHTML([]), '<p class="chart-empty">Sin tareas todavía.</p>');
  const one = View.statusBarsHTML([{ status: 'doing' }]);
  assert.ok(one.includes('width:100%;background:#3b82f6'));
  assert.ok(one.includes('1 tarea</p>'));
  const html = View.statusBarsHTML([
    { status: 'done' }, { status: 'todo' }, { status: 'doing' }, { status: 'doing' }, { status: 'unknown' }
  ]);
  assert.ok(html.indexOf('Pendiente') < html.indexOf('En progreso'));
  assert.ok(html.indexOf('En progreso') < html.indexOf('Completada'));
  assert.ok(!html.includes('En revisión'));
  assert.ok(html.includes('width:20%;background:#64748b'));
  assert.ok(html.includes('width:40%;background:#3b82f6'));
  assert.ok(html.includes('width:20%;background:#10b981'));
  assert.ok(html.includes('<strong>2</strong>'));
  assert.ok(html.includes('5 tareas</p>'));
});

test('areaChartHTML reparte por área con porcentajes y total', () => {
  const View = load();
  assert.equal(View.areaChartHTML([]), '<p class="chart-empty">Sin tareas todavía.</p>');
  const html = View.areaChartHTML([{ department: 'general' }, { department: 'it' }, { department: 'it' }, { department: 'hr' }]);
  assert.ok(html.includes('<span class="chart-bar-label">General</span>'));
  assert.ok(html.includes('width:25%;background:var(--primary)'));
  assert.ok(html.includes('<span class="chart-bar-label">Sistemas</span>'));
  assert.ok(html.includes('width:50%;background:#0891b2'));
  assert.ok(html.includes('<span class="chart-bar-label">Recursos Humanos</span>'));
  assert.ok(html.includes('width:25%;background:#65a30d'));
  assert.ok(html.includes('4 tareas</p>'));
});

test('priorityDonutHTML calcula paradas continuas, leyenda y total', () => {
  const View = load();
  assert.equal(View.priorityDonutHTML([]), '<p class="chart-empty">Sin tareas abiertas.</p>');
  assert.equal(View.priorityDonutHTML([{ priority: 'unknown' }]), '<p class="chart-empty">Sin tareas todavía.</p>');
  const html = View.priorityDonutHTML([{ priority: 'medium' }, { priority: 'medium' }, { priority: 'high' }]);
  const firstStop = String((2 / 3) * 100);
  assert.ok(html.includes('conic-gradient(#3b82f6 0% ' + firstStop + '%,#f59e0b ' + firstStop + '% 100%)'));
  assert.ok(html.includes('<div class="donut-hole"><strong>3</strong><span>tareas</span></div>'));
  assert.ok(html.includes('<span>Media</span><strong>2</strong>'));
  assert.ok(html.includes('<span>Alta</span><strong>1</strong>'));
  assert.ok(!html.includes('Baja'));
  assert.ok(!html.includes('Urgente'));
  const single = View.priorityDonutHTML([{ priority: 'urgent' }]);
  assert.ok(single.includes('conic-gradient(#ef4444 0% 100%)'));
});

function fakeElement() {
  let html = '';
  return {
    writes: 0,
    childNodes: [],
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      this.writes += 1;
      this.childNodes = html ? [{ nodeType: 1, html }] : [];
    }
  };
}

test('updateHTML omite escrituras DOM cuando el HTML derivado no cambió', () => {
  const View = load();
  const el = fakeElement();
  assert.equal(View.updateHTML(el, '<p>Sin resultados</p>'), true);
  assert.equal(el.writes, 1);
  assert.equal(el.innerHTML, '<p>Sin resultados</p>');
  assert.equal(View.updateHTML(el, '<p>Sin resultados</p>'), false);
  assert.equal(View.updateHTML(el, '<p>Sin resultados</p>'), false);
  assert.equal(el.writes, 1);
  assert.equal(View.updateHTML(el, '<p>Otro resultado</p>'), true);
  assert.equal(el.writes, 2);
  assert.equal(el.innerHTML, '<p>Otro resultado</p>');
  assert.equal(View.updateHTML(el, '<p>Sin resultados</p>'), true);
  assert.equal(el.writes, 3);
});

test('updateHTML no reutiliza HTML entre contenedores ni sesiones', () => {
  const View = load();
  const first = fakeElement();
  const second = fakeElement();
  assert.equal(View.updateHTML(first, '<div>mismo HTML</div>'), true);
  assert.equal(View.updateHTML(second, '<div>mismo HTML</div>'), true);
  assert.equal(first.writes, 1);
  assert.equal(second.writes, 1);
  // Una vista o sesión nueva crea contenedores nuevos: siempre pintan su HTML.
  const nextSession = fakeElement();
  assert.equal(View.updateHTML(nextSession, '<div>mismo HTML</div>'), true);
  assert.equal(nextSession.writes, 1);
});

test('updateHTML ignora contenedores ausentes y valores no textuales', () => {
  const View = load();
  assert.equal(View.updateHTML(null, '<p>x</p>'), false);
  assert.equal(View.updateHTML(undefined, '<p>x</p>'), false);
  const el = fakeElement();
  assert.equal(View.updateHTML(el, null), false);
  assert.equal(View.updateHTML(el, 42), false);
  assert.equal(el.writes, 0);
});

test('updateHTML reescribe si otro código reemplaza o altera los hijos del DOM', () => {
  const View = load();
  const el = fakeElement();
  assert.equal(View.updateHTML(el, '<p>Original</p>'), true);
  assert.equal(View.updateHTML(el, '<p>Original</p>'), false);
  // Otro código reemplaza el contenido: la caché debe invalidarse.
  el.innerHTML = '<p>Externo</p>';
  assert.equal(el.writes, 2);
  assert.equal(View.updateHTML(el, '<p>Original</p>'), true);
  assert.equal(el.writes, 3);
  assert.equal(el.innerHTML, '<p>Original</p>');
  // Otro código agrega un hijo directo: también debe reescribirse.
  el.childNodes.push({ nodeType: 1, html: 'Añadido' });
  assert.equal(View.updateHTML(el, '<p>Original</p>'), true);
  assert.equal(el.writes, 4);
  assert.equal(el.innerHTML, '<p>Original</p>');
});

test('normalizeSearch unifica espacios y mayúsculas como los filtros', () => {
  const View = load();
  assert.equal(View.normalizeSearch('  Informe  2026  '), 'informe  2026');
  assert.equal(View.normalizeSearch('\tÁREA\n'), 'área');
  assert.equal(View.normalizeSearch(null), '');
  assert.equal(View.normalizeSearch(undefined), '');
});

test('searchChanged omite refrescos cuando la consulta efectiva no cambió', () => {
  const View = load();
  assert.equal(View.searchChanged('', '   '), false);
  assert.equal(View.searchChanged('Informe', 'informe '), false);
  assert.equal(View.searchChanged('informe', 'informes'), true);
  const events = ['plan', 'plan ', 'Plan', 'PLAN ', 'planes', 'planes '];
  let current = '';
  let refreshes = 0;
  for (const value of events) {
    if (View.searchChanged(current, value)) refreshes += 1;
    current = value;
  }
  assert.equal(refreshes, 2);
  assert.equal(events.length - refreshes, 4);
});

test('los refrescos de Tablero, Lista, Recursos y Biblioteca usan updateHTML', () => {
  const source = fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
  const contracts = {
    refreshBoard: 'board-results',
    refreshList: 'list-results',
    refreshResources: 'resources-results',
    refreshLibrary: 'library-browser'
  };
  for (const [name, containerId] of Object.entries(contracts)) {
    const match = source.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}'));
    assert.ok(match, 'falta ' + name);
    const body = match[0];
    assert.ok(body.includes("getElementById('" + containerId + "')"), name + ' debe leer #' + containerId);
    assert.ok(/updateHTML\(/.test(body), name + ' debe usar updateHTML');
    assert.ok(!/\.innerHTML\s*=/.test(body), name + ' no debe asignar innerHTML directo');
  }
});
