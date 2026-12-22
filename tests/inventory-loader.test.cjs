'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const InventoryLoader = require('../assets/inventory-loader.js');

const EXPECTED = [
  ['assets/inventory-reconcile.js', 'InventoryReconcile'],
  ['assets/inventory-source-map.js', 'InventorySourceMap'],
  ['assets/inventory-preview.js', 'InventoryPreview'],
  ['assets/inventory-workbook.js', 'InventoryWorkbook'],
  ['assets/inventory-import.js', 'InventoryImport'],
  ['assets/inventory-import-view.js', 'InventoryImportView'],
  ['assets/inventory-responsiva.js', 'InventoryResponsiva'],
  ['assets/inventory-responsiva-docx.js', 'InventoryResponsivaDocx'],
  ['assets/inventory-asset-form.js', 'InventoryAssetForm'],
  ['assets/inventory-workspace.js', 'InventoryWorkspace']
];

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function setupEnv() {
  const root = {};
  const appended = [];
  const head = {
    children: [],
    appendChild(script) {
      script.parentNode = head;
      this.children.push(script);
      appended.push(script);
      return script;
    },
    removeChild(script) {
      const index = this.children.indexOf(script);
      if (index !== -1) this.children.splice(index, 1);
      script.parentNode = null;
      return script;
    }
  };
  const doc = {
    head,
    createElement(tag) {
      assert.equal(tag, 'script');
      return { tagName: 'SCRIPT', src: '', async: false, onload: null, onerror: null, parentNode: null };
    }
  };
  return { root, doc, head, appended };
}

async function completeAll(loader, env, entries, start = 0) {
  for (let index = start; index < entries.length; index++) {
    await flush();
    const script = env.appended[env.appended.length - 1];
    assert.ok(script, 'falta script para ' + entries[index].src);
    assert.equal(script.src, entries[index].src);
    env.root[entries[index].global] = { name: entries[index].global };
    script.onload();
  }
  await flush();
  return loader.load();
}

test('InventoryLoader expone contrato congelado y orden explícito de dependencias', async () => {
  assert.ok(Object.isFrozen(InventoryLoader));
  assert.ok(Object.isFrozen(InventoryLoader.SCRIPTS));
  assert.deepEqual(
    InventoryLoader.SCRIPTS.map((entry) => [entry.src, entry.global]),
    EXPECTED
  );
  assert.ok(InventoryLoader.SCRIPTS.every((entry) => Object.isFrozen(entry)));

  const env = setupEnv();
  const loader = InventoryLoader.create({ root: env.root, document: env.doc });
  const loading = loader.load();
  for (let index = 0; index < EXPECTED.length; index++) {
    await flush();
    assert.equal(env.appended.length, index + 1, 'orden secuencial');
    const script = env.appended[index];
    assert.equal(script.src, EXPECTED[index][0]);
    assert.equal(script.async, true);
    env.root[EXPECTED[index][1]] = { name: EXPECTED[index][1] };
    script.onload();
  }
  const loaded = await loading;
  assert.equal(loaded.InventoryWorkspace.name, 'InventoryWorkspace');
  assert.equal(loader.isReady(), true);
  assert.equal(env.appended.length, EXPECTED.length);

  await loader.load();
  assert.equal(env.appended.length, EXPECTED.length, 'no recarga scripts ya cargados');
});

test('InventoryLoader comparte una sola carga concurrente por dependencia', async () => {
  const env = setupEnv();
  const loader = InventoryLoader.create({ root: env.root, document: env.doc });
  const first = loader.load();
  const second = loader.load();
  assert.strictEqual(first, second);
  await completeAll(loader, env, InventoryLoader.SCRIPTS);
  await Promise.all([first, second]);
  assert.equal(env.appended.length, EXPECTED.length);
  assert.equal(new Set(env.appended.map((script) => script.src)).size, EXPECTED.length);
  assert.equal(loader.isReady(), true);
});

test('InventoryLoader limpia el script fallido y reintenta solo desde la dependencia pendiente', async () => {
  const env = setupEnv();
  const loader = InventoryLoader.create({ root: env.root, document: env.doc });
  const loading = loader.load();
  for (let index = 0; index < 2; index++) {
    await flush();
    const script = env.appended[env.appended.length - 1];
    assert.equal(script.src, EXPECTED[index][0]);
    env.root[EXPECTED[index][1]] = { name: EXPECTED[index][1] };
    script.onload();
  }
  await flush();
  const failed = env.appended[env.appended.length - 1];
  assert.equal(failed.src, EXPECTED[2][0]);
  failed.onerror();
  await assert.rejects(loading, /No se pudo cargar/);
  assert.equal(failed.parentNode, null);
  assert.equal(env.head.children.includes(failed), false);
  assert.equal(env.root.InventoryPreview, undefined);
  assert.ok(env.root.InventoryReconcile);
  assert.ok(env.root.InventorySourceMap);
  assert.equal(loader.isReady(), false);

  const retry = loader.load();
  await flush();
  const retried = env.appended[env.appended.length - 1];
  assert.equal(retried.src, EXPECTED[2][0], 'no repite las dependencias ya cargadas');
  env.root[EXPECTED[2][1]] = { name: EXPECTED[2][1] };
  retried.onload();
  for (let index = 3; index < EXPECTED.length; index++) {
    await flush();
    const script = env.appended[env.appended.length - 1];
    assert.equal(script.src, EXPECTED[index][0]);
    env.root[EXPECTED[index][1]] = { name: EXPECTED[index][1] };
    script.onload();
  }
  await retry;
  assert.equal(loader.isReady(), true);
  assert.equal(env.appended.length, EXPECTED.length + 1);
});

test('InventoryLoader rechaza si el script carga sin exponer su global o vence el timeout', async () => {
  const env = setupEnv();
  const single = [{ src: 'assets/x.js', global: 'X' }];
  const loader = InventoryLoader.create({ root: env.root, document: env.doc, scripts: single, timeoutMs: 1000 });
  const loading = loader.load();
  await flush();
  env.appended[0].onload();
  await assert.rejects(loading, /No se pudo cargar/);
  assert.equal(env.head.children.length, 0);

  const envTimeout = setupEnv();
  const timeoutLoader = InventoryLoader.create({ root: envTimeout.root, document: envTimeout.doc, scripts: single, timeoutMs: 5 });
  await assert.rejects(timeoutLoader.load(), /No se pudo cargar/);
  assert.equal(envTimeout.appended.length, 1);
  assert.equal(envTimeout.head.children.length, 0);
  assert.equal(timeoutLoader.isReady(), false);

  const noDoc = InventoryLoader.create({ root: {}, document: null, scripts: single });
  await assert.rejects(noDoc.load(), /No se pudo cargar/);
});
