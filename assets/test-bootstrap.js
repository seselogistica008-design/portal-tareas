/* Carga el portal solo si la configuración local apunta al proyecto de pruebas.
   No registra Service Worker, no usa cachés productivas y no cae a config.js. */
(function () {
  'use strict';

  var TEST_SCRIPTS = [
    'assets/supabase.js',
    'assets/cv-core.js',
    'assets/cloud.js',
    'assets/icons.js',
    'assets/emoji-data.js',
    'assets/qr-tool.js',
    'assets/splan.js',
    'assets/inventory-loader.js',
    'assets/color.js',
    'assets/format.js',
    'assets/view-components.js',
    'assets/library-model.js',
    'assets/app.js'
  ];

  function bootText(message) {
    var node = document.getElementById('boot-fallback-text');
    if (node) node.textContent = message;
  }

  function fail(message) {
    bootText(message);
    var spinner = document.querySelector('.boot-spinner');
    if (spinner) spinner.hidden = true;
  }

  function loadScripts(index) {
    if (index >= TEST_SCRIPTS.length) return;
    var script = document.createElement('script');
    script.src = TEST_SCRIPTS[index];
    script.async = false;
    script.onload = function () { loadScripts(index + 1); };
    script.onerror = function () {
      fail('No se pudo cargar un archivo del portal de pruebas. Revisa la consola del servidor local.');
    };
    document.body.appendChild(script);
  }

  var guard = window.TestConfigGuard;
  if (!guard || typeof guard.validateTestConfig !== 'function' ||
      typeof guard.verifyTestProject !== 'function') {
    fail('No se cargó la guarda de configuración de pruebas. Revisa index.test.html.');
    return;
  }

  var result = guard.validateTestConfig(window.APP_CONFIG);
  if (!result.ok) {
    fail(result.message);
    return;
  }

  bootText('Verificando la conexión con el proyecto de pruebas…');
  guard.verifyTestProject(window.APP_CONFIG).then(function (verified) {
    if (!verified || !verified.ok) {
      fail(verified && verified.message ? verified.message : 'No se pudo verificar el proyecto de pruebas.');
      return;
    }
    bootText('Proyecto de pruebas verificado. Cargando el portal…');
    loadScripts(0);
  }, function () {
    fail('No se pudo verificar el proyecto de pruebas. El portal no se cargará.');
  });
})();
