const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Guard = require('../../assets/test-config-guard.js');
const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const VALID_PUBLISHABLE_KEY = 'sb_publishable_abcdefgh12345678';

function fakeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode(payload) + '.firma-ficticia';
}

function fakeResponse(ok, status, contentType) {
  return {
    ok: ok,
    status: status,
    headers: {
      get: (name) => String(name).toLowerCase() === 'content-type'
        ? (contentType || null)
        : null
    }
  };
}

test('configuración de pruebas: exige el proyecto aislado exacto', () => {
  assert.equal(Guard.validateTestConfig(null).ok, false);
  assert.equal(Guard.validateTestConfig({}).ok, false);
  assert.equal(Guard.validateTestConfig({
    supabaseUrl: 'https://otro-proyecto.supabase.co',
    supabaseKey: 'clave-ficticia'
  }).ok, false);
  assert.equal(Guard.validateTestConfig({
    supabaseUrl: 'https://njuezoxdsiwweqcaurzy.supabase.co',
    supabaseKey: 'clave-ficticia'
  }).ok, false);
  assert.equal(Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: 'clave-ficticia'
  }).ok, false);
  assert.equal(Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  }).ok, true);
  const newKey = Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  });
  assert.equal(newKey.projectRefMatches, false);
  assert.equal(newKey.requiresConnectionCheck, true);
  assert.equal(newKey.keyKind, 'sb_publishable');
});

test('configuración de pruebas: acepta JWT anon del proyecto y rechaza claves ajenas', () => {
  const jwt = Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: fakeJwt({ role: 'anon', ref: Guard.TEST_PROJECT_ID })
  });
  assert.equal(jwt.ok, true);
  assert.equal(jwt.projectRefMatches, true);
  assert.equal(jwt.requiresConnectionCheck, false);
  assert.equal(jwt.keyKind, 'jwt-anon');

  assert.equal(Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: fakeJwt({ role: 'service_role', ref: Guard.TEST_PROJECT_ID })
  }).ok, false);
  assert.equal(Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: fakeJwt({ role: 'anon', ref: 'otro-proyecto' })
  }).ok, false);
  assert.equal(Guard.validateTestConfig({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: 'eyJ.clave.invalida'
  }).ok, false);
});

test('verificación de conexión: rechaza una clave no aceptada por el proyecto QA', async () => {
  let calls = 0;
  let request = null;
  const result = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  }, {
    fetchImpl: async (url, init) => {
      calls += 1;
      request = { url, init };
      return fakeResponse(false, 401, 'application/json');
    }
  });

  assert.equal(calls, 1);
  assert.equal(request.url, Guard.TEST_URL + '/rest/v1/');
  assert.equal(request.init.headers.apikey, VALID_PUBLISHABLE_KEY);
  assert.equal(request.init.headers.Authorization, undefined);
  assert.equal(request.init.headers.Accept, 'application/openapi+json, application/json');
  assert.equal(request.init.credentials, 'omit');
  assert.equal(result.ok, false);
  assert.equal(result.verified, false);
  assert.match(result.message, /No se pudo confirmar que la clave pertenezca/);
});

test('verificación de conexión: acepta una publishable key aceptada por el proyecto QA', async () => {
  const result = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  }, {
    fetchImpl: async () => fakeResponse(true, 200, 'application/openapi+json; charset=utf-8')
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.equal(result.projectRefMatches, false);
  assert.equal(result.keyKind, 'sb_publishable');
});

test('verificación de conexión: exige red y respuesta JSON del proyecto QA', async () => {
  const rejected = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  }, {
    fetchImpl: async () => { throw new Error('sin red'); }
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.verified, false);

  const html = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  }, {
    fetchImpl: async () => fakeResponse(true, 200, 'text/html')
  });
  assert.equal(html.ok, false);
  assert.equal(html.verified, false);

  const noContentType = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: VALID_PUBLISHABLE_KEY
  }, {
    fetchImpl: async () => fakeResponse(true, 200, null)
  });
  assert.equal(noContentType.ok, false);
  assert.equal(noContentType.verified, false);
});

test('verificación de conexión: no consulta la red si la URL o la clave no son válidas', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return fakeResponse(true, 200, 'application/json');
  };

  const wrongUrl = await Guard.verifyTestProject({
    supabaseUrl: 'https://njuezoxdsiwweqcaurzy.supabase.co',
    supabaseKey: VALID_PUBLISHABLE_KEY
  }, { fetchImpl });
  assert.equal(wrongUrl.ok, false);
  assert.equal(calls, 0);

  const invalidKey = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: 'clave-ficticia'
  }, { fetchImpl });
  assert.equal(invalidKey.ok, false);
  assert.equal(calls, 0);

  const serviceRole = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: fakeJwt({ role: 'service_role', ref: Guard.TEST_PROJECT_ID })
  }, { fetchImpl });
  assert.equal(serviceRole.ok, false);
  assert.equal(calls, 0);
});

test('verificación de conexión: el JWT anon solo vale con el ref QA y clave aceptada', async () => {
  let calls = 0;
  let authorization = '';
  const jwt = fakeJwt({ role: 'anon', ref: Guard.TEST_PROJECT_ID });
  const accepted = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: jwt
  }, {
    fetchImpl: async (url, init) => {
      calls += 1;
      authorization = init.headers.Authorization;
      return fakeResponse(true, 200, 'application/json');
    }
  });
  assert.equal(calls, 1);
  assert.equal(authorization, 'Bearer ' + jwt);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.verified, true);
  assert.equal(accepted.projectRefMatches, true);

  const otherRef = await Guard.verifyTestProject({
    supabaseUrl: Guard.TEST_URL,
    supabaseKey: fakeJwt({ role: 'anon', ref: 'otro-proyecto' })
  }, {
    fetchImpl: async () => {
      calls += 1;
      return fakeResponse(true, 200, 'application/json');
    }
  });
  assert.equal(otherRef.ok, false);
  assert.equal(calls, 1, 'no debe llamar a la red si el ref no coincide');
});

test('verificación de conexión: no arranca sin verificar y no cae a config.js', () => {
  const bootstrap = read('assets/test-bootstrap.js');
  const verifyIndex = bootstrap.indexOf('guard.verifyTestProject(window.APP_CONFIG)');
  const branchEnd = bootstrap.indexOf('}, function () {', verifyIndex);
  assert.ok(verifyIndex >= 0, 'debe verificar el proyecto');
  assert.ok(branchEnd > verifyIndex, 'debe existir la rama de error');
  const successBranch = bootstrap.slice(verifyIndex, branchEnd);
  assert.match(successBranch, /if \(!verified \|\| !verified\.ok\)/);
  assert.match(successBranch, /loadScripts\(0\)/);
  assert.doesNotMatch(bootstrap, /assets\/config\.js/);
});

test('punto de entrada de pruebas: sin config.js, PWA ni Service Worker', () => {
  const html = read('index.test.html');
  assert.match(html, /assets\/config\.test\.local\.js/);
  assert.match(html, /assets\/test-config-guard\.js/);
  assert.match(html, /assets\/test-bootstrap\.js/);
  assert.doesNotMatch(html, /assets\/config\.js/);
  assert.doesNotMatch(html, /assets\/pwa\.js/);
  assert.doesNotMatch(html, /serviceWorker/);
  assert.doesNotMatch(html, /manifest\.webmanifest/);
});

test('configuración local de pruebas está ignorada y el ejemplo no tiene clave real', () => {
  const ignore = read('.gitignore');
  const example = read('assets/config.test.example.js');
  assert.match(ignore, /assets\/config\.test\.local\.js/);
  assert.doesNotMatch(example, /eyJ/);
  assert.match(example, /REEMPLAZAR_CON_LA_PUBLISHABLE_KEY_DE_PRUEBAS/);
  assert.match(example, /qaipllwgoocfesloivgj/);
});

test('servidor local: solo 127.0.0.1 y sin dependencias externas', () => {
  const server = read('tools/serve-test.mjs');
  assert.match(server, /const HOST = '127\.0\.0\.1'/);
  assert.match(server, /server\.listen\(PORT, HOST/);
  assert.match(server, /node:http/);
  assert.match(server, /assets\/config\.js/);
  assert.match(server, /assets\/pwa\.js/);
  assert.doesNotMatch(server, /0\.0\.0\.0/);
  assert.doesNotMatch(server, /from 'https?:/);
});

test('config.toml: JWT verificado en las cuatro funciones CV', () => {
  const config = read('supabase/config.toml');
  for (const fn of ['cv-create', 'cv-process', 'cv-delete', 'cv-download']) {
    const block = new RegExp('\\[functions\\.' + fn + '\\]([\\s\\S]*?)(?=\\n\\[|$)');
    const match = block.exec(config);
    assert.ok(match, 'falta configuración de ' + fn);
    assert.match(match[1], /verify_jwt = true/);
  }
});
