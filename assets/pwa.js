/* Registro del service worker. El archivo sw.js vive en la raíz del sitio
   para que su ámbito cubra todo el portal. */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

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

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').then(function (registration) {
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
