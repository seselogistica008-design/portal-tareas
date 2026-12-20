/* Utilidades puras de formato de Portal360: texto, fechas, tamaños y
   etiquetas simples de recursos. Sin dependencias del DOM, de Supabase ni del
   estado de la aplicación. Se cargan antes de assets/app.js y se exponen como
   window.PortalFormat. */
(function () {
  'use strict';

  function plural(n, one, many) {
    return n === 1 ? one : many;
  }

  function truncate(text, max) {
    const value = String(text || '').replace(/\s+/g, ' ').trim();
    return value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value;
  }

  function formatLongDate() {
    const text = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function formatDateShort(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
  }

  function formatCreatedAt(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    const exact = date.toLocaleString('es-MX', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    let relative;
    if (minutes < 1) relative = 'Hace un momento';
    else if (minutes < 60) relative = 'Hace ' + minutes + ' min';
    else if (minutes < 1440) relative = 'Hace ' + Math.floor(minutes / 60) + ' h';
    else {
      const days = Math.floor(minutes / 1440);
      relative = 'Hace ' + days + (days === 1 ? ' día' : ' días');
    }
    return exact + ' (' + relative + ')';
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    if (isNaN(diff)) return '';
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'hace un momento';
    if (minutes < 60) return 'hace ' + minutes + ' min';
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return 'hace ' + hours + ' h';
    const days = Math.floor(hours / 24);
    if (days === 1) return 'ayer';
    if (days < 7) return 'hace ' + days + ' días';
    return formatDateShort(iso);
  }

  function isThisWeek(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return false;
    const now = new Date();
    const start = new Date(now);
    const offset = (now.getDay() + 6) % 7;
    start.setDate(now.getDate() - offset);
    start.setHours(0, 0, 0, 0);
    return date >= start && date <= now;
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(1).replace('.0', '') + ' KB';
    return (value / (1024 * 1024)).toFixed(1).replace('.0', '') + ' MB';
  }

  function resourceHost(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch (error) {
      return url;
    }
  }

  function resourceInitial(resource) {
    return String(resource.title || '?').trim().charAt(0).toUpperCase() || '?';
  }

  window.PortalFormat = Object.freeze({
    plural: plural,
    truncate: truncate,
    formatLongDate: formatLongDate,
    formatDateShort: formatDateShort,
    formatCreatedAt: formatCreatedAt,
    timeAgo: timeAgo,
    isThisWeek: isThisWeek,
    formatBytes: formatBytes,
    resourceHost: resourceHost,
    resourceInitial: resourceInitial
  });
})();
