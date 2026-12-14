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
  var MISSING_MESSAGE = 'Falta la configuración local de pruebas. Copia assets/config.test.example.js como assets/config.test.local.js y completa la URL y la publishable key del proyecto de pruebas.';
  var URL_MESSAGE = 'La configuración de pruebas no apunta exactamente al proyecto qaipllwgoocfesloivgj. No se cargará el portal.';
  var KEY_MESSAGE = 'Falta la publishable key de pruebas o no corresponde al proyecto de pruebas.';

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

  return {
    TEST_PROJECT_ID: TEST_PROJECT_ID,
    TEST_URL: TEST_URL,
    validateTestConfig: validateTestConfig
  };
});
