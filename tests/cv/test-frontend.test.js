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
