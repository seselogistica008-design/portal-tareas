'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AssetForm = require('../assets/inventory-asset-form.js');

const NINE = ['accessory', 'battery', 'charger', 'computer', 'phone', 'printer', 'scanner', 'sim', 'tablet'];

test('las nueve categorías tienen configuración y las desconocidas no', () => {
  assert.equal(Object.isFrozen(AssetForm), true);
  assert.deepEqual(Object.keys(AssetForm.CATEGORY_CONFIG).sort(), NINE);
  for (const code of NINE) assert.ok(AssetForm.configFor(code), code);
  assert.equal(AssetForm.configFor('otros'), null);
  assert.equal(AssetForm.configFor(null), null);
});

test('Accesorios, Baterías y Cargadores muestran solo folio, serie, marca, modelo y estado', () => {
  const expected = ['asset_tag', 'serial_number', 'brand', 'model', 'operational_state'];
  for (const code of ['accessory', 'battery', 'charger']) {
    assert.deepEqual([...AssetForm.configFor(code).fields], expected, code);
    assert.equal(AssetForm.isAutoFolio(code), true, code);
    assert.equal(AssetForm.isFieldVisible(code, 'model_number'), false);
    assert.equal(AssetForm.isFieldVisible(code, 'device_name'), false);
  }
  assert.equal(AssetForm.isAutoFolio('computer'), false);
});

test('cada categoría conserva o retira los campos indicados', () => {
  assert.equal(AssetForm.isFieldVisible('computer', 'model_number'), true);
  assert.equal(AssetForm.isFieldVisible('computer', 'device_name'), true);
  for (const code of ['tablet', 'phone']) {
    assert.equal(AssetForm.isFieldVisible(code, 'device_name'), false, code);
    assert.equal(AssetForm.isFieldVisible(code, 'model_number'), true, code);
  }
  for (const code of ['scanner', 'printer']) {
    assert.equal(AssetForm.isFieldVisible(code, 'model_number'), false, code);
    assert.equal(AssetForm.isFieldVisible(code, 'device_name'), true, code);
  }
  assert.equal(AssetForm.isFieldVisible('printer', 'ip_address'), true);
  assert.equal(AssetForm.isFieldVisible('scanner', 'ip_address'), false);
  assert.equal(AssetForm.isFieldVisible('computer', 'ip_address'), false);
  assert.equal(AssetForm.isSpecial('sim', 'sim'), true);
  assert.equal(AssetForm.isSpecial('computer', 'sim'), false);
});

test('Nombre SOTI sustituye la etiqueta solo en Escáneres e Impresoras', () => {
  assert.equal(AssetForm.labelFor('scanner', 'device_name', 'Nombre del equipo'), 'Nombre SOTI');
  assert.equal(AssetForm.labelFor('printer', 'device_name', 'Nombre del equipo'), 'Nombre SOTI');
  assert.equal(AssetForm.labelFor('computer', 'device_name', 'Nombre del equipo'), 'Nombre del equipo');
  assert.equal(AssetForm.labelFor('tablet', 'device_name', 'Nombre del equipo'), 'Nombre del equipo');
  assert.equal(AssetForm.labelFor('scanner', 'serial_number', 'Número de serie'), 'Número de serie');
});

test('los prefijos de folio son únicos y solo se excluye asset_tag cuando es automático', () => {
  const prefixes = Object.values(AssetForm.AUTO_FOLIO_PREFIXES);
  assert.deepEqual(prefixes.slice().sort(), ['ACC', 'BAT', 'CAR']);
  assert.equal(new Set(prefixes).size, prefixes.length);
  assert.equal(AssetForm.folioPrefix('accessory'), 'ACC');
  assert.equal(AssetForm.folioPrefix('battery'), 'BAT');
  assert.equal(AssetForm.folioPrefix('charger'), 'CAR');
  assert.equal(AssetForm.folioPrefix('computer'), null);
  assert.equal(AssetForm.payloadExcluded('accessory', 'asset_tag'), true);
  assert.equal(AssetForm.payloadExcluded('accessory', 'serial_number'), false);
  assert.equal(AssetForm.payloadExcluded('computer', 'asset_tag'), false);
});

test('validateIPv4 acepta solo IPv4 canónica de cuatro octetos', () => {
  for (const value of ['0.0.0.0', '192.168.1.1', '10.0.0.255', '255.255.255.255']) {
    assert.equal(AssetForm.validateIPv4(value), true, value);
  }
  for (const value of ['', ' ', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1.2.3.256', '01.2.3.4',
    '1.2.3.04', ' 1.2.3.4 ', '1.2.3.4/24', '::1', 'abc', null, 123]) {
    assert.equal(AssetForm.validateIPv4(value), false, String(value));
  }
});

test('cada prefijo reservado pertenece estrictamente a su categoría', () => {
  assert.equal(AssetForm.categoryForFolio('ACC-000001'), 'accessory');
  assert.equal(AssetForm.categoryForFolio('bat-000001'), 'battery');
  assert.equal(AssetForm.categoryForFolio('CAR-000001'), 'charger');
  assert.equal(AssetForm.categoryForFolio('TAG-1'), null);
  assert.equal(AssetForm.categoryForFolio('ACC-1'), null);
  assert.equal(AssetForm.validateFolioCategory('accessory', 'ACC-000001'), true);
  assert.equal(AssetForm.validateFolioCategory('battery', 'ACC-000001'), false);
  assert.equal(AssetForm.validateFolioCategory('battery', 'BAT-000001'), true);
  assert.equal(AssetForm.validateFolioCategory('computer', 'CAR-000001'), false);
  assert.equal(AssetForm.validateFolioCategory('computer', 'MANUAL-1'), true);
  assert.equal(AssetForm.validateFolioCategory('computer', null), true);
});
