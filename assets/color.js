/* Utilidades puras de color de Portal360: normalización y mezcla de hexadecimales.
   Sin DOM, Supabase ni estado; se cargan antes de assets/app.js y se exponen
   como window.PortalColor. */
(function () {
  'use strict';

  function normalizeHex(value, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? String(value).toLowerCase() : fallback;
  }

  function hexToRgb(hex) {
    const value = String(hex || '').replace('#', '');
    return {
      r: parseInt(value.slice(0, 2), 16),
      g: parseInt(value.slice(2, 4), 16),
      b: parseInt(value.slice(4, 6), 16)
    };
  }

  function rgbToHex(r, g, b) {
    function part(value) {
      return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
    }
    return '#' + part(r) + part(g) + part(b);
  }

  function mixHex(first, second, weightFirst) {
    const a = hexToRgb(first);
    const b = hexToRgb(second);
    const weight = Math.max(0, Math.min(1, weightFirst));
    return rgbToHex(
      a.r * weight + b.r * (1 - weight),
      a.g * weight + b.g * (1 - weight),
      a.b * weight + b.b * (1 - weight)
    );
  }

  window.PortalColor = Object.freeze({
    normalizeHex: normalizeHex,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    mixHex: mixHex
  });
})();
