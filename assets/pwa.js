/* Registro del service worker. El archivo sw.js vive en la raíz del sitio
   para que su ámbito cubra todo el portal. */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').catch(function () {
      /* Si el navegador no permite service workers (por ejemplo, HTTP sin
         localhost), el portal sigue funcionando con normalidad. */
    });
  });
})();
