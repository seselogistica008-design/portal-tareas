successfully downloaded text file (SHA: fb3dd6ad1cb5fb23193fa6373c95103d7bbca694)
/* Service worker de Portal360.
   Cachea la interfaz para que el portal abra sin conexión. Los datos de
   Supabase no se cachean: son peticiones a otro origen y pueden contener
   información sensible o URLs firmadas que caducan. */

'use strict';

const CACHE_PREFIX = 'portal-tareas-';
const CACHE_VERSION = 'portal-tareas-v163';
const NETWORK_TIMEOUT = 4000;
const PRECACHE_TIMEOUT = 6000;

const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './assets/theme.js',
  './assets/pwa.js',
  './assets/styles.css',
  './assets/login-operations.webp',
  './assets/supabase.js',
  './assets/config.js',
  './assets/cloud.js',
  './assets/cv-core.js',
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
  './assets/inventory-responsiva.js',
  './assets/inventory-responsiva-docx.js',
  './assets/inventory-asset-qr.js',
  './assets/inventory-workspace.js',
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

function fetchWithTimeout(request, timeout) {
  return new Promise(function (resolve, reject) {
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
      reject(new Error('Tiempo de espera agotado'));
    }, timeout);

    fetch(request, { signal: controller.signal }).then(
      function (response) {
        clearTimeout(timer);
        resolve(response);
      },
      function (error) {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function putInCache(request, response) {
  if (!response || !response.ok) return response;
  const copy = response.clone();
  caches.open(CACHE_VERSION).then(function (cache) {
    cache.put(request, copy).catch(function () { /* caché llena o no disponible */ });
  });
  return response;
}

function currentCacheMatch(request) {
  return caches.open(CACHE_VERSION).then(function (cache) {
    return cache.match(request);
  });
}

function cacheFirst(request) {
  return currentCacheMatch(request).then(function (cached) {
    const network = fetchWithTimeout(request, NETWORK_TIMEOUT)
      .then(function (response) {
        return putInCache(request, response);
      })
      .catch(function () {
        return cached || Response.error();
      });

    return cached || network;
  });
}

// El código y los estilos se piden primero a la red para que un despliegue
// nuevo no quede oculto por una caché anterior. Sin conexión se responde con
// la copia local.
function networkFirst(request) {
  return fetchWithTimeout(request, NETWORK_TIMEOUT)
    .then(function (response) {
      if (!response || !response.ok) {
        return currentCacheMatch(request).then(function (cached) {
          return cached || response || Response.error();
        });
      }
      return putInCache(request, response);
    })
    .catch(function () {
      return currentCacheMatch(request).then(function (cached) {
        return cached || Response.error();
      });
    });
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
      const request = new Request(absolute(path), { cache: 'reload' });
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
    precache().then(function () {
      return self.skipWaiting();
    })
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
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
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

  /* Navegación: red con tiempo máximo. Si GitHub Pages no responde, se usa
     inmediatamente la copia local o la página de sin conexión. */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(request, NETWORK_TIMEOUT)
        .then(function (response) {
          return putInCache(request, response);
        })
        .catch(function () {
          return currentCacheMatch(absolute('./index.html'))
            .then(function (cached) {
              return (
                cached ||
                currentCacheMatch(absolute('./offline.html')).then(function (offline) {
                  return offline || new Response('Sin conexión', {
                    status: 503,
                    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
                  });
                })
              );
            });
        })
    );
    return;
  }

  /* Código y estilos: red primero para no servir una versión vieja tras un
     despliegue. Si la red falla, se usa la copia local. */
  if (request.destination === 'script' || request.destination === 'style') {
    event.respondWith(networkFirst(request));
    return;
  }

  /* Iconos, fuentes, imágenes y manifiesto: caché primero para que la app
     abra rápido y siga disponible sin conexión. */
  if (
    request.destination === 'worker' ||
    request.destination === 'image' ||
    request.destination === 'font' ||
    request.destination === 'manifest'
  ) {
    event.respondWith(cacheFirst(request));
    return;
  }

  /* Resto de peticiones del mismo origen: red con tiempo máximo y respaldo
     local. */
  event.respondWith(
    fetchWithTimeout(request, NETWORK_TIMEOUT)
      .then(function (response) {
        return putInCache(request, response);
      })
      .catch(function () {
        return currentCacheMatch(request).then(function (cached) {
          return cached || new Response('', { status: 504 });
        });
      })
  );
});
