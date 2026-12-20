/* Componentes de vista reutilizables de Portal360.
   Funciones puras que devuelven HTML con los contratos de datos actuales,
   normalización de búsqueda y utilidad de escritura DOM que omite reemplazos
   idénticos y detecta cambios externos en los hijos del contenedor.
   Se cargan antes de assets/app.js y dependen de window.Icons, window.DB y
   window.PortalFormat. Se exponen como window.PortalView. */
(function () {
  'use strict';

  const icon = window.Icons.icon;
  const esc = window.DB.escapeHtml;
  const STATUSES = window.DB.STATUSES;
  const PRIORITIES = window.DB.PRIORITIES;
  const plural = window.PortalFormat.plural;

  // Caché por elemento vivo: al reconstruir la vista o cambiar de sesión los
  // contenedores son nuevos y nunca se reutiliza HTML de otra sesión.
  const renderedHTML = new WeakMap();

  function normalizeSearch(value) {
    return String(value == null ? '' : value).trim().toLowerCase();
  }

  function searchChanged(previous, next) {
    return normalizeSearch(previous) !== normalizeSearch(next);
  }

  function directChildren(el) {
    return el && el.childNodes ? Array.prototype.slice.call(el.childNodes) : [];
  }

  function sameChildren(el, children) {
    const current = el && el.childNodes;
    if (!current) return children.length === 0;
    if (current.length !== children.length) return false;
    for (let i = 0; i < children.length; i++) {
      if (current[i] !== children[i]) return false;
    }
    return true;
  }

  function updateHTML(el, html) {
    if (!el || typeof html !== 'string') return false;
    const cached = renderedHTML.get(el);
    if (cached && cached.html === html && sameChildren(el, cached.children)) return false;
    el.innerHTML = html;
    renderedHTML.set(el, { html: html, children: directChildren(el) });
    return true;
  }

  function viewHead(opts) {
    return '<div class="view-head">' +
      '<div class="view-head-main">' +
        (opts.eyebrow ? '<p class="eyebrow">' + opts.eyebrow + '</p>' : '') +
        '<h1>' + opts.title + '</h1>' +
        (opts.sub ? '<p class="sub">' + opts.sub + '</p>' : '') +
      '</div>' +
      (opts.actions ? '<div class="view-actions">' + opts.actions + '</div>' : '') +
    '</div>';
  }

  function emptyState(opts) {
    return '<div class="empty ' + (opts.compact ? 'empty-compact' : '') + '">' +
      '<span class="empty-icon">' + icon(opts.iconName || 'sparkles', 22) + '</span>' +
      '<h3>' + opts.title + '</h3>' +
      (opts.text ? '<p>' + opts.text + '</p>' : '') +
      (opts.action ? '<div class="empty-action">' + opts.action + '</div>' : '') +
    '</div>';
  }

  function statCard(iconName, tone, value, label, note, kind) {
    return '<button type="button" class="stat-card card stat-clickable" data-action="stat-tasks" data-stat-kind="' + esc(kind) + '" data-stat-label="' + esc(label) + '">' +
      '<span class="stat-top">' +
        '<span class="stat-icon tone-' + tone + '">' + icon(iconName, 20) + '</span>' +
        '<span class="stat-note">' + note + '</span>' +
      '</span>' +
      '<span class="stat-value">' + value + '</span>' +
      '<span class="stat-label">' + label + '</span>' +
    '</button>';
  }

  function chartCardHTML(title, sub, body) {
    return '<section class="card chart-card">' +
      '<div class="card-head"><div><h2>' + esc(title) + '</h2><p class="card-sub">' + esc(sub) + '</p></div></div>' +
      '<div class="chart-body">' + body + '</div>' +
    '</section>';
  }

  function statusBarsHTML(tasks) {
    const total = tasks.length;
    if (!total) return '<p class="chart-empty">Sin tareas todavía.</p>';
    const counts = {};
    tasks.forEach(function (task) { counts[task.status] = (counts[task.status] || 0) + 1; });
    const rows = STATUSES.map(function (status) {
      return { status: status, count: counts[status.id] || 0 };
    }).filter(function (row) { return row.count > 0; });
    if (!rows.length) return '<p class="chart-empty">Sin tareas todavía.</p>';
    return '<div class="chart-bars">' +
      rows.map(function (row) {
        const percent = Math.round((row.count / total) * 100);
        return '<div class="chart-bar-row">' +
          '<span class="chart-bar-label">' + esc(row.status.name) + '</span>' +
          '<span class="chart-bar-track"><span class="chart-bar-fill" style="width:' + percent + '%;background:' + row.status.color + '"></span></span>' +
          '<strong>' + row.count + '</strong>' +
        '</div>';
      }).join('') +
    '</div>' +
    '<p class="chart-total">' + total + ' ' + plural(total, 'tarea', 'tareas') + '</p>';
  }

  function areaChartHTML(tasks) {
    const total = tasks.length;
    if (!total) return '<p class="chart-empty">Sin tareas todavía.</p>';
    const areas = [
      { id: 'general', name: 'General', color: 'var(--primary)' },
      { id: 'it', name: 'Sistemas', color: '#0891b2' },
      { id: 'hr', name: 'Recursos Humanos', color: '#65a30d' }
    ];
    return '<div class="chart-bars">' +
      areas.map(function (area) {
        const count = tasks.filter(function (task) { return task.department === area.id; }).length;
        const percent = Math.round((count / total) * 100);
        return '<div class="chart-bar-row">' +
          '<span class="chart-bar-label">' + area.name + '</span>' +
          '<span class="chart-bar-track"><span class="chart-bar-fill" style="width:' + percent + '%;background:' + area.color + '"></span></span>' +
          '<strong>' + count + '</strong>' +
        '</div>';
      }).join('') +
    '</div>' +
    '<p class="chart-total">' + total + ' ' + plural(total, 'tarea', 'tareas') + '</p>';
  }

  function priorityDonutHTML(tasks) {
    const total = tasks.length;
    if (!total) return '<p class="chart-empty">Sin tareas abiertas.</p>';
    const counts = {};
    tasks.forEach(function (task) { counts[task.priority] = (counts[task.priority] || 0) + 1; });
    const lastPriority = PRIORITIES.reduce(function (last, priority, index) {
      return (counts[priority.id] || 0) > 0 ? index : last;
    }, -1);
    let cursor = 0;
    const stops = [];
    const legendRows = [];
    PRIORITIES.forEach(function (priority, index) {
      const count = counts[priority.id] || 0;
      if (count > 0) {
        const end = index === lastPriority ? 100 : cursor + (count / total) * 100;
        stops.push(priority.color + ' ' + cursor + '% ' + end + '%');
        cursor = end;
        legendRows.push('<div class="donut-legend-row">' +
          '<span class="donut-dot" style="background:' + priority.color + '"></span>' +
          '<span>' + esc(priority.name) + '</span>' +
          '<strong>' + count + '</strong>' +
        '</div>');
      }
    });
    if (!stops.length) return '<p class="chart-empty">Sin tareas todavía.</p>';
    const legend = legendRows.join('');
    const gradient = 'conic-gradient(' + stops.join(',') + ')';
    return '<div class="donut-wrap">' +
      '<div class="donut" style="background:' + gradient + '"><div class="donut-hole"><strong>' + total + '</strong><span>tareas</span></div></div>' +
      '<div class="donut-legend">' + legend + '</div>' +
    '</div>';
  }

  window.PortalView = Object.freeze({
    viewHead: viewHead,
    emptyState: emptyState,
    statCard: statCard,
    chartCardHTML: chartCardHTML,
    statusBarsHTML: statusBarsHTML,
    areaChartHTML: areaChartHTML,
    priorityDonutHTML: priorityDonutHTML,
    normalizeSearch: normalizeSearch,
    searchChanged: searchChanged,
    updateHTML: updateHTML
  });
})();
