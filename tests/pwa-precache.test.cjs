'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function appShellEntries() {
  const block = sw.match(/const APP_SHELL = \[([\s\S]*?)\n\];/);
  assert.ok(block, 'sw.js debe declarar APP_SHELL');
  return block[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("'"))
    .map((line) => line.match(/^'([^']+)'/)[1]);
}

function shellFile(entry) {
  // './' resolves to index.html for navigation, but is not a file itself.
  return entry === './' ? 'index.html' : entry.replace(/^\.\//, '');
}

test('APP_SHELL no repite el mismo recurso resuelto', () => {
  const entries = appShellEntries();
  assert.ok(entries.length > 0);
  const seen = new Map();
  for (const entry of entries) {
    const resolved = new URL(entry, 'https://portal.example/').href;
    assert.equal(seen.has(resolved), false, entry + ' duplica ' + seen.get(resolved));
    seen.set(resolved, entry);
  }
  const indexEntries = entries.filter((entry) => shellFile(entry) === 'index.html');
  assert.equal(indexEntries.length, 1, 'index.html se precarga una sola vez');
});

test('cada entrada de APP_SHELL existe en el repositorio', () => {
  for (const entry of appShellEntries()) {
    const file = shellFile(entry);
    assert.equal(fs.existsSync(path.join(ROOT, file)), true, 'falta ' + file);
  }
});

test('la precarga revalida en vez de forzar la descarga completa', () => {
  const precache = sw.match(/function precache\(\) \{[\s\S]*?\n\}/);
  assert.ok(precache, 'sw.js debe conservar precache()');
  assert.match(precache[0], /cache: 'no-cache'/);
  assert.doesNotMatch(precache[0], /cache: 'reload'/);
});

test('la precarga incompleta no reemplaza la versión offline anterior', () => {
  const precache = sw.match(/function precache\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(precache, /verifyPrecache\(cache\)/, 'la instalación verifica el shell completo');
  const activate = sw.match(/self\.addEventListener\('activate'[\s\S]*?\n\}\);/)[0];
  const verifyAt = activate.indexOf('hasCoreAssets(cache)');
  const deleteAt = activate.indexOf('caches.delete(key)');
  assert.ok(verifyAt >= 0, 'activate verifica el shell');
  assert.ok(deleteAt > verifyAt, 'las cachés anteriores se borran solo tras verificar');
});

test('la navegación al inicio usa el index.html precargado', () => {
  assert.match(sw, /cachedShell\(absolute\('\.\/index\.html'\)\)/);
  assert.match(sw, /const homePath = new URL\('\.\/', self\.location\.href\)\.pathname;/);
  assert.match(sw, /const indexPath = new URL\('\.\/index\.html', self\.location\.href\)\.pathname;/);
});

test('CACHE_VERSION mantiene el prefijo y un número de versión', () => {
  const version = sw.match(/const CACHE_VERSION = 'portal-tareas-v(\d+)'/);
  assert.ok(version, 'CACHE_VERSION debe seguir el formato portal-tareas-vN');
  assert.ok(Number(version[1]) > 0);
});

test('Mi perfil recibe la versión del controlador activo e ignora otros emisores', () => {
  const vm = require('node:vm');
  const events = {}, label = {}, window = { addEventListener() {} };
  const controller = { postMessage(data) { assert.equal(data.type,'PORTAL_VERSION'); } };
  const serviceWorker = { controller, addEventListener(name,fn) { events[name] = fn; } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT,'assets/pwa.js'),'utf8'), {
    window, navigator:{serviceWorker}, document:{querySelector:()=>label}
  });
  const data = {type:'PORTAL_VERSION',version:'portal-tareas-v123'};
  events.message({source:{},data});
  assert.equal(label.textContent,undefined);
  events.message({source:controller,data});
  assert.equal(label.textContent,'v123');
  assert.equal(window.portalWorkerVersion,'v123');
  assert.match(sw,/type: 'PORTAL_VERSION', version: CACHE_VERSION/);
});
