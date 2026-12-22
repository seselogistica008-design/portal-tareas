/* Configuración declarativa del formulario «Registrar activo» de Inventarios.
   Sin DOM, estado ni red: centraliza campos visibles, etiquetas, solo lectura,
   folio automático y validaciones para que la vista no duplique formularios.
   Se carga antes de assets/inventory-workspace.js como InventoryAssetForm. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InventoryAssetForm = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const fields = (...list) => Object.freeze(list);
  const config = (value) => Object.freeze(value);
  const AUTO_FOLIO_PREFIXES = Object.freeze({ accessory: 'ACC', battery: 'BAT', charger: 'CAR' });
  const FOLIO_CATEGORIES = Object.freeze({ ACC: 'accessory', BAT: 'battery', CAR: 'charger' });

  const CATEGORY_CONFIG = Object.freeze({
    computer: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'model_number', 'device_name', 'operational_state')
    }),
    scanner: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'device_name', 'operational_state'),
      labels: Object.freeze({ device_name: 'Nombre SOTI' })
    }),
    phone: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'model_number', 'operational_state')
    }),
    tablet: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'model_number', 'operational_state')
    }),
    printer: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'device_name', 'ip_address', 'operational_state'),
      labels: Object.freeze({ device_name: 'Nombre SOTI' })
    }),
    battery: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'operational_state'),
      autoFolio: true
    }),
    charger: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'operational_state'),
      autoFolio: true
    }),
    accessory: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'model', 'operational_state'),
      autoFolio: true
    }),
    sim: config({
      fields: fields('asset_tag', 'serial_number', 'brand', 'operational_state'),
      special: 'sim'
    })
  });

  function configFor(category) {
    return typeof category === 'string' && Object.hasOwn(CATEGORY_CONFIG, category) ? CATEGORY_CONFIG[category] : null;
  }

  function isFieldVisible(category, key) {
    const entry = configFor(category);
    return !!entry && entry.fields.includes(key);
  }

  function labelFor(category, key, fallback) {
    const entry = configFor(category);
    return entry && entry.labels && entry.labels[key] ? entry.labels[key] : fallback;
  }

  function isAutoFolio(category) {
    const entry = configFor(category);
    return !!(entry && entry.autoFolio === true);
  }

  function isSpecial(category, name) {
    const entry = configFor(category);
    return !!(entry && entry.special === name);
  }

  function folioPrefix(category) {
    return Object.hasOwn(AUTO_FOLIO_PREFIXES, category) ? AUTO_FOLIO_PREFIXES[category] : null;
  }

  function categoryForFolio(tag) {
    const match = /^(ACC|BAT|CAR)-[0-9]{6,10}$/i.exec(String(tag || ''));
    return match ? FOLIO_CATEGORIES[match[1].toUpperCase()] : null;
  }

  function validateFolioCategory(category, tag) {
    const owner = categoryForFolio(tag);
    return !owner || owner === category;
  }

  function payloadExcluded(category, key) {
    return key === 'asset_tag' && isAutoFolio(category);
  }

  function validateIPv4(value) {
    if (typeof value !== 'string' || value !== value.trim() || !value) return false;
    const parts = value.split('.');
    if (parts.length !== 4) return false;
    return parts.every(function (part) {
      if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return false;
      return Number(part) <= 255;
    });
  }

  return Object.freeze({
    CATEGORY_CONFIG,
    AUTO_FOLIO_PREFIXES,
    FOLIO_CATEGORIES,
    configFor,
    isFieldVisible,
    labelFor,
    isAutoFolio,
    isSpecial,
    folioPrefix,
    categoryForFolio,
    validateFolioCategory,
    payloadExcluded,
    validateIPv4
  });
});
