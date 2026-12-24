/* Service worker de Portal360.
   Cachea la interfaz para que el portal abra sin conexión. Los datos de
   Supabase no se cachean: son peticiones a otro origen y pueden contener
   información sensible o URLs firmadas que caducan. */

'use strict';

const CACHE_PREFIX = 'portal-tareas-';
const CACHE_VERSION = 'portal-tareas-v220';
const NETWORK_TIMEOUT = 4000;
const PRECACHE_TIMEOUT = 6000;

const APP_SHELL = [
  // The root URL and index.html resolve to the same document. Navigation
  // to either one is served from index.html, so it is precached only once.
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './assets/theme.js',
  './assets/pwa.js',
  './assets/styles.css',
  './assets/nexus.css',
  './assets/login-operations.webp',
  './assets/supabase.js',
  './assets/config.js',
  './assets/cloud.js',
  './assets/cv-core.js',
  './assets/rich-text.js',
  './assets/icons.js',
  './assets/emoji-data.js',
  './assets/qr-tool.js',
  './assets/splan.js',
  './assets/inventory-reconcile.js',
  './assets/inventory-source-map.js',
  './assets/inventory-preview.js',
  './assets/inventory-workbook.js',
  './assets/inventory-import.js',
  './assets/inventory-import-view.js',
  './assets/inventory-import-view.css',
  './assets/nexus-modules.css',
  './assets/inventory-responsiva.js',
  './assets/inventory-responsiva-docx.js',
  './assets/inventory-asset-form.js',
  './assets/inventory-workspace.js',
  './assets/inventory-loader.js',
  './assets/color.js',
  './assets/format.js',
  './assets/view-components.js',
  './assets/library-model.js',
  './assets/app.js',
  './assets/avatar-presets.json',
  './assets/vendor/jspdf.umd.min.js',
  './assets/favicon.svg',
  './assets/fonts/Aspekta-50.woff2',
  './assets/fonts/Aspekta-200.woff2',
  './assets/fonts/Aspekta-500.woff2',
  './assets/fonts/Aspekta-650.woff2',
  './assets/pwa/icon-192.png',
  './assets/pwa/icon-512.png',
  './assets/pwa/icon-maskable-512.png',
  './assets/pwa/apple-touch-icon.png'
];

function absolute(path) {
  return new URL(path, self.location.href).href;
}

function fetchWithTimeout(request, timeout, options) {
  return new Promise(function (resolve, reject) {
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
      reject(new Error('Tiempo de espera agotado'));
    }, timeout);
    fetch(request, Object.assign({}, options || {}, { signal: controller.signal })).then(
      function (response) { clearTimeout(timer); resolve(response); },
      function (error) { clearTimeout(timer); reject(error); }
    );
  });
}

function currentCacheMatch(request) {
  return caches.open(CACHE_VERSION).then(function (cache) {
    return cache.match(request);
  });
}

const SHELL_URLS = new Set(APP_SHELL.map(absolute));

function cachedShell(request) {
  return currentCacheMatch(request).then(function (cached) {
    if (cached) return cached;
    // Do not fall through to a different deployment if a cache entry is lost.
    return new Response('Recurso de Portal360 no disponible en la caché actual.', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  });
}

function liveNetwork(request) {
  // Files outside the static shell are never cached.
  return fetchWithTimeout(request, NETWORK_TIMEOUT);
}

function verifyPrecache(cache) {
  return Promise.all(APP_SHELL.map(function (path) {
    return cache.match(absolute(path)).then(function (cached) {
      if (!cached) {
        throw new Error('Precarga incompleta: falta ' + path);
      }
      return cached;
    });
  }));
}

function hasCoreAssets(cache) {
  return verifyPrecache(cache).then(function () {
    return true;
  }).catch(function () {
    return false;
  });
}

function precache() {
  return caches.open(CACHE_VERSION).then(function (cache) {
    return Promise.all(APP_SHELL.map(function (path) {
      // Revalidate instead of forcing a full download: GitHub Pages sends
      // ETag/Last-Modified, so unchanged files resolve from the HTTP cache
      // after a 304 while changed files are fetched again.
      const request = new Request(absolute(path), { cache: 'no-cache' });
      return fetchWithTimeout(request, PRECACHE_TIMEOUT)
        .then(function (response) {
          if (!response || !response.ok) {
            throw new Error('No se pudo precargar ' + path);
          }
          return cache.put(request, response);
        });
    })).then(function () {
      return verifyPrecache(cache);
    });
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    precache()
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(function (cache) {
        return hasCoreAssets(cache).then(function (complete) {
          if (!complete) {
            throw new Error('Precarga incompleta; se conserva la versión anterior.');
          }
          return caches.keys().then(function (keys) {
            return Promise.all(
              keys
                .filter(function (key) {
                  return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_VERSION;
                })
                .map(function (key) {
                  return caches.delete(key);
                })
            );
          });
        });
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'PORTAL_VERSION' && event.source) {
    event.source.postMessage({ type: 'PORTAL_VERSION', version: CACHE_VERSION });
    return;
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

function isSameOriginGet(request) {
  return request.method === 'GET' && new URL(request.url).origin === self.location.origin;
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (!isSameOriginGet(request)) return;
  const url = new URL(request.url);
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    const homePath = new URL('./', self.location.href).pathname;
    const indexPath = new URL('./index.html', self.location.href).pathname;
    if (url.pathname === homePath || url.pathname === indexPath) {
      // Match the document with its scripts and styles in this worker's
      // version. Network-first HTML could run against old cached scripts.
      event.respondWith(cachedShell(absolute('./index.html')));
      return;
    }
    if (SHELL_URLS.has(url.href)) {
      event.respondWith(cachedShell(request));
      return;
    }
    // Unrelated pages such as test.html are not substituted by the portal.
    event.respondWith(liveNetwork(request));
    return;
  }

  // All shell scripts/styles/assets are served from the validated release.
  // Version query strings on existing static icons are cache aliases, not
  // distinct resources. Never interpret arbitrary query strings as shell.
  const shellResource = url.origin + url.pathname;
  if (SHELL_URLS.has(shellResource) &&
      (!url.search || /^[?]v=[0-9]+$/.test(url.search))) {
    event.respondWith(cachedShell(shellResource));
    return;
  }

  // No arbitrary same-origin URL (or Supabase cross-origin URL) is cached.
  event.respondWith(liveNetwork(request));
});
