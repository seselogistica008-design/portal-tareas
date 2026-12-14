/* Guarda de configuración del frontend de pruebas.
   Solo acepta el proyecto Supabase aislado de pruebas y nunca cae a la
   configuración de producción. No contiene claves ni secretos. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TestConfigGuard = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TEST_PROJECT_ID = 'qaipllwgoocfesloivgj';
  var TEST_URL = 'https://qaipllwgoocfesloivgj.supabase.co';
  var CONNECTION_PATH = '/rest/v1/';
  var MISSING_MESSAGE = 'Falta la configuración local de pruebas. Copia assets/config.test.example.js como assets/config.test.local.js y completa la URL y la publishable key del proyecto de pruebas.';
  var URL_MESSAGE = 'La configuración de pruebas no apunta exactamente al proyecto qaipllwgoocfesloivgj. No se cargará el portal.';
  var KEY_MESSAGE = 'Falta la publishable key de pruebas o no corresponde al proyecto de pruebas.';
  var CONNECTION_MESSAGE = 'No se pudo confirmar que la clave pertenezca al proyecto de pruebas qaipllwgoocfesloivgj. Revisa la conexión y la publishable key; el portal no se cargará.';

  function normalizeUrl(value) {
    return String(value || '').replace(/\/+$/, '');
  }

  function jwtPayload(key) {
    try {
      var parts = String(key || '').split('.');
      if (parts.length !== 3) return null;
      var normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (normalized.length % 4) normalized += '=';
      if (typeof atob === 'function') {
        return JSON.parse(atob(normalized));
      }
      if (typeof Buffer === 'function') {
        return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      }
    } catch {
      return null;
    }
    return null;
  }

  function keyInfo(key) {
    // Formato nuevo de Supabase: prefijo público, no es un JWT.
    if (/^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(key)) {
      return {
        valid: true,
        projectRefMatches: false,
        requiresConnectionCheck: true,
        kind: 'sb_publishable'
      };
    }

    // Formato antiguo: JWT anon con el ref exacto del proyecto de pruebas.
    var payload = jwtPayload(key);
    if (payload && payload.role === 'anon' && payload.ref === TEST_PROJECT_ID) {
      return {
        valid: true,
        projectRefMatches: true,
        requiresConnectionCheck: false,
        kind: 'jwt-anon'
      };
    }

    return {
      valid: false,
      projectRefMatches: false,
      requiresConnectionCheck: false,
      kind: 'invalid'
    };
  }

  function validateTestConfig(config) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      return {
        ok: false,
        projectRefMatches: false,
        requiresConnectionCheck: false,
        message: MISSING_MESSAGE
      };
    }
    if (normalizeUrl(config.supabaseUrl) !== TEST_URL) {
      return {
        ok: false,
        projectRefMatches: false,
        requiresConnectionCheck: false,
        message: URL_MESSAGE
      };
    }
    var key = typeof config.supabaseKey === 'string' ? config.supabaseKey.trim() : '';
    if (!key) {
      return {
        ok: false,
        projectRefMatches: false,
        requiresConnectionCheck: false,
        message: KEY_MESSAGE
      };
    }

    var payload = jwtPayload(key);
    if (payload && payload.role === 'service_role') {
      return {
        ok: false,
        projectRefMatches: false,
        requiresConnectionCheck: false,
        message: 'La clave configurada no es una publishable key de pruebas.'
      };
    }

    var info = keyInfo(key);
    if (!info.valid) {
      return {
        ok: false,
        projectRefMatches: false,
        requiresConnectionCheck: false,
        message: KEY_MESSAGE
      };
    }

    return {
      ok: true,
      projectRefMatches: info.projectRefMatches,
      requiresConnectionCheck: info.requiresConnectionCheck,
      keyKind: info.kind,
      message: ''
    };
  }

  function connectionFailure() {
    return {
      ok: false,
      projectRefMatches: false,
      requiresConnectionCheck: true,
      verified: false,
      keyKind: 'unknown',
      message: CONNECTION_MESSAGE
    };
  }

  function verifyTestProject(config, options) {
    var validation = validateTestConfig(config);
    if (!validation.ok) return Promise.resolve(validation);

    var settings = options || {};
    var fetchImpl = settings.fetchImpl;
    if (typeof fetchImpl !== 'function') {
      if (typeof fetch === 'function') fetchImpl = fetch;
      else return Promise.resolve(connectionFailure());
    }

    // La clave solo se envía al proyecto de pruebas. No se usa config.supabaseUrl
    // ni se cae a assets/config.js. Una respuesta 200 del gateway confirma que
    // la clave es aceptada por este proyecto; el ref del JWT por sí solo no basta.
    var key = String(config.supabaseKey || '').trim();
    var headers = {
      apikey: key,
      Accept: 'application/openapi+json, application/json'
    };
    // El cliente oficial no envía la clave nueva como Bearer; solo el JWT
    // clásico viaja también en Authorization.
    if (!/^sb_publishable_/.test(key)) {
      headers.Authorization = 'Bearer ' + key;
    }

    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    var requestInit = {
      method: 'GET',
      headers: headers,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error'
    };
    if (controller) {
      requestInit.signal = controller.signal;
      timer = setTimeout(function () { controller.abort(); }, 10000);
    }

    return Promise.resolve()
      .then(function () {
        return fetchImpl(TEST_URL + CONNECTION_PATH, requestInit);
      })
      .then(function (response) {
        if (!response || response.status !== 200 || !response.ok) return connectionFailure();
        var contentType = '';
        if (response.headers && typeof response.headers.get === 'function') {
          contentType = String(response.headers.get('content-type') || '').toLowerCase();
        }
        if (!contentType || contentType.indexOf('json') === -1) return connectionFailure();
        return {
          ok: true,
          projectRefMatches: validation.projectRefMatches,
          requiresConnectionCheck: true,
          verified: true,
          keyKind: validation.keyKind,
          message: ''
        };
      })
      .catch(function () {
        return connectionFailure();
      })
      .then(function (result) {
        if (timer !== null) clearTimeout(timer);
        return result;
      });
  }

  return {
    TEST_PROJECT_ID: TEST_PROJECT_ID,
    TEST_URL: TEST_URL,
    validateTestConfig: validateTestConfig,
    verifyTestProject: verifyTestProject
  };
});
