/* Registro y actualización explícita del service worker de Portal360.
   El nuevo shell se activa solo cuando el usuario acepta recargar; eso evita
   sustituir los assets de un documento abierto a mitad de sesión. */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  function readVersion() {
    const controller = navigator.serviceWorker.controller;
    if (controller) controller.postMessage({ type: 'PORTAL_VERSION' });
  }
  navigator.serviceWorker.addEventListener('message', function (event) {
    if (!event.source || event.source !== navigator.serviceWorker.controller ||
        !event.data || event.data.type !== 'PORTAL_VERSION') return;
    const match = /^portal-tareas-(v[0-9]+)$/.exec(event.data.version);
    if (!match) return;
    window.portalWorkerVersion = match[1];
    const label = document.querySelector('[data-worker-version]');
    if (label) label.textContent = match[1];
  });
  readVersion();

  let registration = null;
  let updateRequested = false;
  let hadController = !!navigator.serviceWorker.controller;

  function showUpdateBanner() {
    if (document.querySelector('.pwa-update')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pwa-update';
    button.setAttribute('aria-live', 'polite');
    button.textContent = 'Hay una nueva versión del portal. Recargar';
    button.addEventListener('click', function () {
      if (registration && registration.waiting && navigator.serviceWorker.controller) {
        updateRequested = true;
        button.disabled = true;
        button.textContent = 'Actualizando Portal360…';
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      } else {
        // Another tab may have already activated the update.
        location.reload();
      }
    });
    document.body.appendChild(button);
  }

  navigator.serviceWorker.addEventListener('controllerchange', function () {
    readVersion();
    const wasControlled = hadController;
    hadController = true;
    if (!wasControlled) return;
    if (updateRequested) {
      // Reload once the new worker actually controls this document.
      location.reload();
    } else {
      // Another tab activated the update. Do not interrupt a form in progress.
      showUpdateBanner();
    }
  });

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (next) {
      registration = next;
      if (registration.waiting && navigator.serviceWorker.controller) showUpdateBanner();
      registration.addEventListener('updatefound', function () {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner();
          }
        });
      });
      registration.update().catch(function () { /* sin red o sin cambios */ });
    }).catch(function () {
      /* Si el navegador no permite service workers, sigue la carga normal. */
    });
  });
})();
