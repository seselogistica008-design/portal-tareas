/* Registro del service worker. El archivo sw.js vive en la raíz del sitio
   para que su ámbito cubra todo el portal. */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  let hadController = !!navigator.serviceWorker.controller;

  function showUpdateBanner() {
    if (document.querySelector('.pwa-update')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pwa-update';
    button.setAttribute('aria-live', 'polite');
    button.textContent = 'Hay una nueva versión del portal. Recargar';
    button.addEventListener('click', function () { location.reload(); });
    document.body.appendChild(button);
  }

  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (hadController) showUpdateBanner();
    hadController = true;
  });

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (registration) {
      registration.update().catch(function () { /* sin conexión o sin cambios */ });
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
    }).catch(function () {
      /* Si el navegador no permite service workers (por ejemplo, HTTP sin
         localhost), el portal sigue funcionando con normalidad. */
    });
  });
})();
