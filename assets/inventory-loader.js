/* Cargador bajo demanda de los módulos de Inventarios.
   Orden explícito por dependencias; una sola carga en curso por script;
   sin dependencias externas ni caché persistente de datos. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.InventoryLoader = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const SCRIPTS = Object.freeze([
    Object.freeze({ src: 'assets/inventory-reconcile.js', global: 'InventoryReconcile' }),
    Object.freeze({ src: 'assets/inventory-source-map.js', global: 'InventorySourceMap' }),
    Object.freeze({ src: 'assets/inventory-preview.js', global: 'InventoryPreview' }),
    Object.freeze({ src: 'assets/inventory-workbook.js', global: 'InventoryWorkbook' }),
    Object.freeze({ src: 'assets/inventory-import.js', global: 'InventoryImport' }),
    Object.freeze({ src: 'assets/inventory-import-view.js', global: 'InventoryImportView' }),
    Object.freeze({ src: 'assets/inventory-responsiva.js', global: 'InventoryResponsiva' }),
    Object.freeze({ src: 'assets/inventory-responsiva-docx.js', global: 'InventoryResponsivaDocx' }),
    Object.freeze({ src: 'assets/inventory-asset-form.js', global: 'InventoryAssetForm' }),
    Object.freeze({ src: 'assets/inventory-workspace.js', global: 'InventoryWorkspace' })
  ]);
  const DEFAULT_TIMEOUT = 15000;
  const LOAD_ERROR = 'No se pudo cargar el módulo de inventarios.';

  function createLoader(options) {
    const settings = options || {};
    const host = settings.root || root;
    const doc = settings.document || (host && host.document) || null;
    const scripts = settings.scripts || SCRIPTS;
    const timeoutMs = Number.isFinite(settings.timeoutMs) && settings.timeoutMs > 0 ? settings.timeoutMs : DEFAULT_TIMEOUT;
    const pending = new Map();
    let active = null;

    function globalValue(entry) {
      if (!host) return null;
      return host[entry.global] || null;
    }

    function allLoaded() {
      return scripts.every(function (entry) { return !!globalValue(entry); });
    }

    function loadOne(entry) {
      const existing = globalValue(entry);
      if (existing) return Promise.resolve(existing);
      if (pending.has(entry.src)) return pending.get(entry.src);
      const promise = new Promise(function (resolve, reject) {
        if (!doc || typeof doc.createElement !== 'function') {
          reject(new Error(LOAD_ERROR));
          return;
        }
        const parent = doc.head || doc.documentElement || null;
        if (!parent || typeof parent.appendChild !== 'function') {
          reject(new Error(LOAD_ERROR));
          return;
        }
        const script = doc.createElement('script');
        let settled = false;
        let timer = null;

        function cleanup() {
          script.onload = null;
          script.onerror = null;
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
        }
        function removeScript() {
          if (script.parentNode && typeof script.parentNode.removeChild === 'function') {
            script.parentNode.removeChild(script);
          } else if (typeof script.remove === 'function') {
            script.remove();
          }
        }
        function fail() {
          if (settled) return;
          settled = true;
          cleanup();
          removeScript();
          reject(new Error(LOAD_ERROR));
        }

        script.async = true;
        script.src = entry.src;
        script.onload = function () {
          if (settled) return;
          const loaded = globalValue(entry);
          if (!loaded) {
            fail();
            return;
          }
          settled = true;
          cleanup();
          resolve(loaded);
        };
        script.onerror = fail;
        timer = setTimeout(fail, timeoutMs);
        try {
          parent.appendChild(script);
        } catch (error) {
          fail();
        }
      });
      const tracked = promise.then(function (value) {
        pending.delete(entry.src);
        return value;
      }, function (error) {
        pending.delete(entry.src);
        throw error;
      });
      pending.set(entry.src, tracked);
      return tracked;
    }

    function load() {
      if (active) return active;
      const task = (async function () {
        const loaded = {};
        for (const entry of scripts) {
          loaded[entry.global] = await loadOne(entry);
        }
        return loaded;
      })();
      active = task.then(function (value) {
        active = null;
        return value;
      }, function (error) {
        active = null;
        throw error;
      });
      return active;
    }

    function isReady() {
      return allLoaded();
    }

    return Object.freeze({ load: load, isReady: isReady });
  }

  const defaultLoader = createLoader({ root: root });
  return Object.freeze({
    SCRIPTS: SCRIPTS,
    LOAD_ERROR: LOAD_ERROR,
    create: createLoader,
    load: defaultLoader.load,
    isReady: defaultLoader.isReady
  });
});
