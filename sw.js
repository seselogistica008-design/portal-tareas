/* Service worker del Portal de Tareas.
   Cachea la interfaz para que el portal abra sin conexión. Los datos de
   Supabase no se cachean: son peticiones a otro origen y pueden contener
   información sensible o URLs firmadas que caducan. */

'use strict';

const CACHE_PREFIX = 'portal-tareas-';
const CACHE_VERSION = 'portal-tareas-v13';

const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './assets/theme.js',
  './assets/pwa.js',
  './assets/styles.css',
  './assets/supabase.js',
  './assets/config.js',
  './assets/cloud.js',
  './assets/icons.js',
  './assets/qr-tool.js',
  './assets/app.js',
  './assets/favicon.svg',
  './assets/brand/teams-background.jpg',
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

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then(function (cache) {
        return cache.addAll(
          APP_SHELL.map(function (path) {
            return new Request(absolute(path), { cache: 'reload' });
          })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_VERSION;
            })
            .map(function (key) {
              return caches.delete(key);
            })
        );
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

function putInCache(request, response) {
  if (!response || !response.ok) return response;
  const copy = response.clone();
  caches.open(CACHE_VERSION).then(function (cache) {
    cache.put(request, copy);
  });
  return response;
}

self.addEventListener('fetch', function (event) {
  const request = event.request;

  if (!isSameOriginGet(request)) return;

  const url = new URL(request.url);
  if (url.pathname.endsWith('/sw.js')) return;

  /* Navegación: red primero para recibir la versión publicada; si falla,
     usamos la copia local o la página de sin conexión. */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          return putInCache(request, response);
        })
        .catch(function () {
          return caches
            .match(new URL('./index.html', self.location.href).href)
            .then(function (cached) {
              return (
                cached ||
                caches.match(new URL('./offline.html', self.location.href).href).then(function (offline) {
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

  /* Código y estilos: red primero para que una publicación nueva se vea
     en la siguiente carga; si no hay red, se usa la copia cacheada. */
  if (request.destination === 'script' || request.destination === 'style' || request.destination === 'worker') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          return putInCache(request, response);
        })
        .catch(function () {
          return caches.match(request).then(function (cached) {
            return cached || Response.error();
          });
        })
    );
    return;
  }

  /* Imágenes, fuentes y manifest: caché primero y actualización en segundo
     plano (stale-while-revalidate). */
  if (
    request.destination === 'image' ||
    request.destination === 'font' ||
    request.destination === 'manifest'
  ) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        const network = fetch(request)
          .then(function (response) {
            return putInCache(request, response);
          })
          .catch(function () {
            return cached || Response.error();
          });
        return cached || network;
      })
    );
    return;
  }

  /* Resto de peticiones del mismo origen: red primero con respaldo local. */
  event.respondWith(
    fetch(request)
      .then(function (response) {
        return putInCache(request, response);
      })
      .catch(function () {
        return caches.match(request).then(function (cached) {
          return cached || new Response('', { status: 504 });
        });
      })
  );
});
