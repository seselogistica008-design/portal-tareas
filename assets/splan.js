/* Sección Splan · Lee correos .eml, extrae los datos y genera un PDF.
   Todo el procesamiento ocurre en el navegador: los correos y los QR no se
   suben a ningún servidor. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SplanTool = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VENDOR = {
    jspdf: 'assets/vendor/jspdf.umd.min.js'
  };

  // Personalización visual e inmutable por UUID de la cuenta autenticada.
  const SPECIAL_SPLAN_USER_ID = '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780';

  const PROCESSED_KEY = 'splan.processed.v2';
  const LEGACY_PROCESSED_KEY = 'splan.processed.v1';

  const FILTERS = Object.freeze({
    all: 'Todos',
    ok: 'Listos',
    issues: 'Con avisos',
    duplicates: 'Duplicados',
    data: 'Datos con problemas',
    'no-qr': 'Sin QR',
    invalid: 'No es Splan'
  });

  const state = {
    root: null,
    files: [],
    busy: false,
    status: '',
    statusKind: 'info',
    filter: 'all',
    loaded: {},
    loading: {},
    seq: 0,
    processed: {
      messages: new Set(),
      codes: new Set(),
      visits: new Set()
    }
  };

  function esc(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function icon(name, size) {
    return window.Icons && window.Icons.icon ? window.Icons.icon(name, size || 16) : '';
  }

  function absolute(path) {
    return new URL(path, location.href).href;
  }

  function setStatus(text, kind) {
    state.status = String(text || '');
    state.statusKind = kind || 'info';
    const el = state.root && state.root.querySelector('[data-splan-status]');
    if (!el) return;
    if (!state.status) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'splan-status';
      return;
    }
    el.hidden = false;
    el.textContent = state.status;
    el.className = 'splan-status splan-status-' + state.statusKind;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const existing = document.querySelector('script[data-splan-lib="' + src + '"]');
      if (existing) {
        if (existing.dataset.splanLoaded === '1') resolve();
        else {
          existing.addEventListener('load', function () { resolve(); }, { once: true });
          existing.addEventListener('error', function () { reject(new Error('No se pudo cargar ' + src)); }, { once: true });
        }
        return;
      }
      const script = document.createElement('script');
      script.src = absolute(src);
      script.async = true;
      script.dataset.splanLib = src;
      script.addEventListener('load', function () {
        script.dataset.splanLoaded = '1';
        resolve();
      }, { once: true });
      script.addEventListener('error', function () {
        reject(new Error('No se pudo cargar ' + src));
      }, { once: true });
      document.head.appendChild(script);
    });
  }

  function ensureLib(name) {
    if (name === 'jspdf' && ((window.jspdf && window.jspdf.jsPDF) || window.jsPDF)) {
      state.loaded[name] = true;
      return Promise.resolve();
    }
    if (state.loaded[name]) return Promise.resolve();
    if (state.loading[name]) return state.loading[name];
    state.loading[name] = loadScript(VENDOR[name]).then(function () {
      state.loaded[name] = true;
    }, function (error) {
      delete state.loading[name];
      throw error;
    });
    return state.loading[name];
  }

  function dateStamp() {
    const now = new Date();
    const pad = function (value) { return String(value).padStart(2, '0'); };
    return String(now.getFullYear()) + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes());
  }

  /* Lectura MIME ---------------------------------------------------------- */

  function decodeBytes(bytes, charset) {
    try {
      return new TextDecoder(charset || 'utf-8').decode(bytes);
    } catch (error) {
      try {
        return new TextDecoder('utf-8').decode(bytes);
      } catch (error2) {
        let out = '';
        for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
      }
    }
  }

  function qpDecode(input, charset) {
    const text = String(input || '');
    const bytes = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text.charAt(i);
      if (ch === '=') {
        const next = text.charAt(i + 1);
        if (next === '\n') { i += 1; continue; }
        if (next === '\r' && text.charAt(i + 2) === '\n') { i += 2; continue; }
        const hex = text.substr(i + 1, 2);
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          bytes.push(parseInt(hex, 16));
          i += 2;
          continue;
        }
      }
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
    return decodeBytes(new Uint8Array(bytes), charset);
  }

  function base64ToBytes(input) {
    const clean = String(input || '').replace(/\s+/g, '');
    if (!clean) return new Uint8Array(0);
    try {
      const binary = atob(clean);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    } catch (error) {
      return new Uint8Array(0);
    }
  }

  function bytesToDataUrl(bytes, mime) {
    if (!bytes || !bytes.length) return '';
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    try {
      return 'data:' + (mime || 'application/octet-stream') + ';base64,' + btoa(binary);
    } catch (error) {
      return '';
    }
  }

  function parseHeaders(text) {
    const headers = {};
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    let current = '';
    lines.forEach(function (line) {
      if (/^[ \t]/.test(line) && current) {
        headers[current] += ' ' + line.trim();
        return;
      }
      const idx = line.indexOf(':');
      if (idx <= 0) return;
      current = line.slice(0, idx).trim().toLowerCase();
      headers[current] = line.slice(idx + 1).trim();
    });
    return headers;
  }

  function splitMultipart(body, boundary) {
    const delimiter = '--' + boundary;
    const lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
    const parts = [];
    let current = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\s+$/, '');
      if (line === delimiter || line === delimiter + '--') {
        if (current !== null) parts.push(current.join('\n'));
        if (line === delimiter + '--') { current = null; break; }
        current = [];
      } else if (current !== null) {
        current.push(lines[i]);
      }
    }
    if (current !== null) parts.push(current.join('\n'));
    return parts.filter(function (part) { return String(part).trim() !== ''; });
  }

  function parsePart(raw) {
    const text = String(raw || '').replace(/\r\n/g, '\n');
    const split = text.indexOf('\n\n');
    const headerText = split >= 0 ? text.slice(0, split) : text;
    const body = split >= 0 ? text.slice(split + 2) : '';
    const headers = parseHeaders(headerText);
    const contentType = headers['content-type'] || 'text/plain';
    const boundaryMatch = contentType.match(/boundary="?([^";]+)"?/i);
    const encoding = String(headers['content-transfer-encoding'] || '').toLowerCase();

    if (/^multipart\//i.test(contentType) && boundaryMatch) {
      return {
        headers: headers,
        contentType: contentType,
        parts: splitMultipart(body, boundaryMatch[1]).map(parsePart)
      };
    }

    const charset = (contentType.match(/charset="?([^";]+)"?/i) || [])[1] || 'utf-8';

    if (encoding.indexOf('base64') >= 0) {
      const bytes = base64ToBytes(body);
      return {
        headers: headers,
        contentType: contentType,
        data: bytes,
        content: /^text\//i.test(contentType) ? decodeBytes(bytes, charset) : ''
      };
    }

    if (encoding.indexOf('quoted-printable') >= 0) {
      return {
        headers: headers,
        contentType: contentType,
        content: qpDecode(body, charset)
      };
    }

    return {
      headers: headers,
      contentType: contentType,
      content: body
    };
  }

  function collectPart(part, acc) {
    if (!part) return;
    if (part.parts) {
      part.parts.forEach(function (child) { collectPart(child, acc); });
      return;
    }
    if (!acc.html && /^text\/html/i.test(part.contentType) && part.content) acc.html = part.content;
    if (!acc.text && /^text\/plain/i.test(part.contentType) && part.content) acc.text = part.content;
    if (/^image\/(png|jpe?g)/i.test(part.contentType) && part.data && part.data.length && part.data.length < 2 * 1024 * 1024) {
      const cid = String(part.headers['content-id'] || '').replace(/^<|>$/g, '').trim();
      const mime = String(part.contentType).split(';')[0].trim();
      acc.images.push({ cid: cid, mime: mime, dataUrl: bytesToDataUrl(part.data, mime) });
    }
  }

  function parseEmlText(raw) {
    const text = String(raw || '').replace(/\r\n/g, '\n');
    const split = text.indexOf('\n\n');
    const headerText = split >= 0 ? text.slice(0, split) : '';
    const headers = parseHeaders(headerText);
    const root = parsePart(text);
    const acc = { html: '', text: '', images: [] };
    collectPart(root, acc);
    return { headers: headers, html: acc.html, text: acc.text, images: acc.images };
  }

  function decodeHeader(value) {
    const text = String(value || '');
    return text.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, function (match, charset, encoding, encoded) {
      try {
        if (String(encoding).toUpperCase() === 'B') {
          return decodeBytes(base64ToBytes(encoded), charset);
        }
        return qpDecode(String(encoded).replace(/_/g, ' '), charset);
      } catch (error) {
        return match;
      }
    }).replace(/\s+/g, ' ').trim();
  }

  function normalizeText(value) {
    return String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const TEXT_REPAIRS = [
    [/\bSalda\uFFFDa\b/gi, 'Saldaña'],
    [/\bNu\uFFFDez\b/gi, 'Nuñez'],
    [/\bZu\uFFFDig/gi, 'Zuñig'],
    [/\bRodr\uFFFDguez\b/gi, 'Rodríguez'],
    [/\bP\uFFFDrez\b/gi, 'Pérez'],
    [/\bGonz\uFFFDlez\b/gi, 'González'],
    [/\bMart\uFFFDnez\b/gi, 'Martínez'],
    [/\bHern\uFFFDndez\b/gi, 'Hernández'],
    [/\bL\uFFFDpez\b/gi, 'López'],
    [/\bGarc\uFFFDa\b/gi, 'García'],
    [/\bD\uFFFDaz\b/gi, 'Díaz'],
    [/\bV\uFFFDzquez\b/gi, 'Vázquez'],
    [/\bRam\uFFFDrez\b/gi, 'Ramírez'],
    [/\bS\uFFFDnchez\b/gi, 'Sánchez'],
    [/\bJim\uFFFDnez\b/gi, 'Jiménez'],
    [/\bGuti\uFFFDrez\b/gi, 'Gutiérrez'],
    [/\bDom\uFFFDnguez\b/gi, 'Domínguez'],
    [/\bM\uFFFDndez\b/gi, 'Méndez'],
    [/\bMu\uFFFDoz\b/gi, 'Muñoz'],
    [/\bR\uFFFDos\b/gi, 'Ríos'],
    [/\bPe\uFFFDa\b/gi, 'Peña']
  ];

  function repairText(value) {
    let text = String(value || '').normalize('NFC');
    TEXT_REPAIRS.forEach(function (pair) {
      text = text.replace(pair[0], function (match) {
        if (match === match.toUpperCase()) return pair[1].toUpperCase();
        if (match === match.toLowerCase()) return pair[1].toLowerCase();
        return pair[1];
      });
    });
    return text;
  }

  function hasBrokenChars(value) {
    return String(value || '').indexOf('\uFFFD') !== -1;
  }

  function normalizeKey(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function buildVisitKey(data) {
    const visitor = normalizeKey(data.visitor);
    const host = normalizeKey(data.hostEmail) || normalizeKey(data.host);
    const date = normalizeKey(data.date);
    const time = normalizeKey(data.time);
    if (!visitor || !date || !time) return '';
    return [visitor, host, date, time].join('|');
  }

  function hashKey(value) {
    const text = String(value || '');
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function codeHash(entry) {
    const code = String(entry.codeKey || '').trim();
    return code ? hashKey('code|' + code) : '';
  }

  function visitHash(entry) {
    const visit = String(entry.visitKey || '').trim();
    return visit ? hashKey('visit|' + visit) : '';
  }

  function isProcessed(entry) {
    if (state.processed.messages.has(entry.key)) return true;
    const code = codeHash(entry);
    if (code && state.processed.codes.has(code)) return true;
    const visit = visitHash(entry);
    return !!(visit && state.processed.visits.has(visit));
  }

  /* Extracción de datos --------------------------------------------------- */

  function extractData(text, doc, images) {
    const data = {
      visitor: '',
      host: '',
      hostEmail: '',
      plant: '',
      date: '',
      time: '',
      code: '',
      address: '',
      qrDataUrl: '',
      logoDataUrl: ''
    };

    const visitorMatch = text.match(/\bHi\s+([^,]{3,120}),/i);
    if (visitorMatch) data.visitor = visitorMatch[1].trim();

    const inviteMatch = text.match(/\bHi\s+[^,]+,\s*(.+?)\s+has invited you to a meeting at\s+(.+?)\s+on\s+(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})\s+at\s+(\d{1,2}:\d{2}\s*[AP]\.?M\.?)/i);
    if (inviteMatch) {
      data.host = inviteMatch[1].trim();
      data.plant = inviteMatch[2].trim();
      data.date = inviteMatch[3].trim();
      data.time = inviteMatch[4].trim().replace(/\./g, '');
    }

    const hostIndex = text.search(/Host\s*:/i);
    if (hostIndex >= 0) {
      const tail = text.slice(hostIndex);
      const emailMatch = tail.match(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
      if (emailMatch) data.hostEmail = emailMatch[1];
      const namePart = tail.slice(0, emailMatch ? emailMatch.index : tail.length)
        .replace(/^Host\s*:\s*/i, '')
        .replace(/,\s*$/, '')
        .trim();
      if (!data.host && namePart) data.host = namePart;
    }

    const addressMatch = text.match(/Carretera[\s\S]*?M[eé]xico/i);
    if (addressMatch) {
      data.address = addressMatch[0].trim();
    } else {
      const fallback = text.match(/Carretera[^]{10,220}/i);
      if (fallback) data.address = fallback[0].split(/\bSplan\b/i)[0].trim();
    }

    const cidRefs = [];
    doc.querySelectorAll('img[src]').forEach(function (img) {
      const src = img.getAttribute('src') || '';
      if (/^cid:/i.test(src)) {
        try {
          cidRefs.push(decodeURIComponent(src.slice(4)).replace(/^<|>$/g, '').trim());
        } catch (error) {
          cidRefs.push(src.slice(4).replace(/^<|>$/g, '').trim());
        }
      }
    });

    let qrCid = '';
    if (cidRefs.length) {
      qrCid = cidRefs.find(function (ref) { return /^qrcode/i.test(ref); }) || '';
      if (!qrCid && images.length === 1) qrCid = images[0].cid;
      if (qrCid) {
        const wanted = qrCid.toLowerCase();
        const image = images.find(function (item) { return item.cid.toLowerCase() === wanted; });
        if (image) data.qrDataUrl = image.dataUrl;
      }
    }
    if (!data.qrDataUrl && images.length === 1) data.qrDataUrl = images[0].dataUrl;
    if (qrCid && /^qrcode/i.test(qrCid)) data.code = qrCid.replace(/^qrcode/i, '').trim();
    if (!data.code) {
      const codeMatch = text.match(/([A-Z0-9]{8,14})\s+Use this QRCode/i);
      if (codeMatch) data.code = codeMatch[1];
    }

    doc.querySelectorAll('img[src]').forEach(function (img) {
      const src = img.getAttribute('src') || '';
      if (!data.logoDataUrl && /^data:image\/(png|jpe?g);/i.test(src) && src.length > 200 && src.length < 2 * 1024 * 1024) data.logoDataUrl = src;
    });

    return data;
  }

  async function parseFile(file) {
    if (!/\.eml$/i.test(file.name)) throw new Error('No es un archivo .eml');
    if (file.size > 12 * 1024 * 1024) throw new Error('El archivo supera los 12 MB.');

    const buffer = await file.arrayBuffer();
    const raw = decodeBytes(new Uint8Array(buffer), 'utf-8');
    const parsed = parseEmlText(raw);
    const subject = decodeHeader(parsed.headers.subject || '');
    const messageId = String(parsed.headers['message-id'] || '').replace(/^<|>$/g, '').trim();
    const isSplan = /visitor\s+registration/i.test(subject) && !/initiated/i.test(subject);

    const doc = new DOMParser().parseFromString(parsed.html || '', 'text/html');
    doc.querySelectorAll('style, script, noscript').forEach(function (node) { node.remove(); });
    const text = normalizeText(doc.body ? doc.body.textContent : doc.documentElement.textContent) || normalizeText(parsed.text || '');
    const data = extractData(text, doc, parsed.images);
    ['visitor', 'host', 'hostEmail', 'plant', 'address', 'date', 'time', 'code'].forEach(function (field) {
      data[field] = repairText(data[field]);
    });

    return {
      id: 'splan-' + (++state.seq),
      key: messageId || file.name,
      fileName: file.name,
      subject: subject,
      messageId: messageId,
      from: decodeHeader(parsed.headers.from || ''),
      to: decodeHeader(parsed.headers.to || ''),
      visitor: data.visitor,
      host: data.host,
      hostEmail: data.hostEmail,
      plant: data.plant,
      date: data.date,
      time: data.time,
      code: data.code,
      codeKey: data.code ? String(data.code).trim().toUpperCase() : '',
      visitKey: buildVisitKey(data),
      address: data.address,
      qrDataUrl: data.qrDataUrl,
      logoDataUrl: data.logoDataUrl,
      status: '',
      errors: [],
      selected: false,
      editing: false,
      processed: false,
      invalidSubject: !isSplan,
      duplicateOf: '',
      duplicateLabel: '',
      duplicateReason: ''
    };
  }

  /* Historial local de procesados ---------------------------------------- */

  function loadProcessed() {
    const empty = { messages: new Set(), codes: new Set(), visits: new Set() };
    try {
      const raw = localStorage.getItem(PROCESSED_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && !Array.isArray(data)) {
          return {
            messages: new Set(Array.isArray(data.messages) ? data.messages : []),
            codes: new Set(Array.isArray(data.codes) ? data.codes : []),
            visits: new Set(Array.isArray(data.visits) ? data.visits : [])
          };
        }
      }
      const legacy = localStorage.getItem(LEGACY_PROCESSED_KEY);
      const list = legacy ? JSON.parse(legacy) : [];
      return {
        messages: new Set(Array.isArray(list) ? list : []),
        codes: new Set(),
        visits: new Set()
      };
    } catch (error) {
      return empty;
    }
  }

  function saveProcessed(processed) {
    try {
      const data = {
        messages: Array.from(processed.messages).slice(-500),
        codes: Array.from(processed.codes).slice(-500),
        visits: Array.from(processed.visits).slice(-500)
      };
      localStorage.setItem(PROCESSED_KEY, JSON.stringify(data));
      localStorage.removeItem(LEGACY_PROCESSED_KEY);
    } catch (error) {
      /* localStorage puede estar bloqueado; el flujo sigue funcionando. */
    }
  }

  /* Estado y render ------------------------------------------------------- */

  function pickCanonical(entries) {
    return entries.slice().sort(function (a, b) {
      const aProcessed = a.processed ? 1 : 0;
      const bProcessed = b.processed ? 1 : 0;
      if (aProcessed !== bProcessed) return bProcessed - aProcessed;
      const aOk = a.status === 'ok' ? 1 : 0;
      const bOk = b.status === 'ok' ? 1 : 0;
      if (aOk !== bOk) return bOk - aOk;
      const aQr = a.qrDataUrl ? 1 : 0;
      const bQr = b.qrDataUrl ? 1 : 0;
      if (aQr !== bQr) return bQr - aQr;
      if (a.errors.length !== b.errors.length) return a.errors.length - b.errors.length;
      return a.fileName.localeCompare(b.fileName, 'es', { numeric: true });
    })[0];
  }

  function blockingEntries() {
    return state.files.filter(function (entry) {
      return entry.status === 'duplicate' || entry.status === 'incomplete' || entry.status === 'no-qr';
    });
  }

  function normalizeFilter(filter) {
    return Object.hasOwn(FILTERS, filter) ? filter : 'all';
  }

  function matchesFilter(entry, filter) {
    if (!entry) return false;
    const key = normalizeFilter(filter);
    if (key === 'all') return true;
    if (key === 'ok') return entry.status === 'ok';
    if (key === 'issues') return entry.status !== 'ok';
    if (key === 'duplicates') return entry.status === 'duplicate';
    if (key === 'data') return entry.status === 'incomplete';
    if (key === 'no-qr') return entry.status === 'no-qr';
    if (key === 'invalid') return entry.status === 'invalid';
    return true;
  }

  function filterEntries(files, filter) {
    return Array.isArray(files) ? files.filter(function (entry) { return matchesFilter(entry, filter); }) : [];
  }

  function filterCounts(files) {
    const list = Array.isArray(files) ? files : [];
    const counts = {};
    Object.keys(FILTERS).forEach(function (key) { counts[key] = 0; });
    list.forEach(function (entry) {
      Object.keys(FILTERS).forEach(function (key) {
        if (matchesFilter(entry, key)) counts[key] += 1;
      });
    });
    return counts;
  }

  function recomputeStatuses() {
    state.files.forEach(function (entry) {
      entry.errors = [];
      entry.brokenText = false;
      entry.duplicateOf = '';
      entry.duplicateLabel = '';
      entry.duplicateReason = '';
      entry.processed = isProcessed(entry);
      if (entry.invalidSubject) {
        entry.status = 'invalid';
        entry.selected = false;
        return;
      }
      if (!entry.qrDataUrl) entry.errors.push('QR');
      if (!entry.visitor) entry.errors.push('Visitante');
      if (!entry.host) entry.errors.push('Anfitrión');
      if (!entry.date) entry.errors.push('Fecha');
      if (!entry.time) entry.errors.push('Hora');
      if (!entry.code) entry.errors.push('Código');
      entry.brokenText = hasBrokenChars(entry.visitor) ||
        hasBrokenChars(entry.host) ||
        hasBrokenChars(entry.plant) ||
        hasBrokenChars(entry.address);
      if (entry.brokenText) entry.errors.push('Carácter dañado');

      if (!entry.qrDataUrl) entry.status = 'no-qr';
      else if (entry.errors.length) entry.status = 'incomplete';
      else entry.status = 'ok';
    });

    const groups = [];
    const byCode = {};
    const byVisit = {};

    state.files.forEach(function (entry) {
      if (entry.invalidSubject) return;
      const codeGroup = entry.codeKey ? byCode[entry.codeKey] : null;
      const visitGroup = entry.visitKey ? byVisit[entry.visitKey] : null;
      let group = codeGroup || visitGroup || null;

      if (codeGroup && visitGroup && codeGroup !== visitGroup) {
        const target = group === codeGroup ? codeGroup : visitGroup;
        const source = target === codeGroup ? visitGroup : codeGroup;
        source.entries.forEach(function (other) { target.entries.push(other); });
        source.entries.forEach(function (other) {
          if (other.codeKey) byCode[other.codeKey] = target;
          if (other.visitKey) byVisit[other.visitKey] = target;
        });
        const index = groups.indexOf(source);
        if (index >= 0) groups.splice(index, 1);
        group = target;
      }

      if (!group) {
        group = { entries: [] };
        groups.push(group);
      }
      group.entries.push(entry);
      if (entry.codeKey) byCode[entry.codeKey] = group;
      if (entry.visitKey) byVisit[entry.visitKey] = group;
    });

    groups.forEach(function (group) {
      if (group.entries.length < 2) return;
      const canonical = pickCanonical(group.entries);
      const wasSelected = group.entries.some(function (entry) { return entry.selected; });
      group.entries.forEach(function (entry) {
        if (entry === canonical) return;
        entry.status = 'duplicate';
        entry.selected = false;
        entry.duplicateOf = canonical.id;
        entry.duplicateLabel = canonical.fileName;
        entry.duplicateReason = canonical.processed ? 'processed' : 'duplicate';
      });
      if (wasSelected && canonical.status === 'ok' && !canonical.processed) {
        canonical.selected = true;
      }
    });

    state.files.forEach(function (entry) {
      if (entry.processed) entry.selected = false;
      if (entry.status !== 'ok') entry.selected = false;
    });
  }

  function statusInfo(entry) {
    if (entry.status === 'ok') return { label: 'Listo', className: 'ok' };
    if (entry.status === 'no-qr') return { label: 'Sin QR', className: 'warn' };
    if (entry.status === 'incomplete') return { label: 'Faltan datos', className: 'warn' };
    if (entry.status === 'duplicate') return { label: 'Duplicado', className: 'warn' };
    if (entry.status === 'invalid') return { label: 'No es Splan', className: 'error' };
    return { label: 'Pendiente', className: 'warn' };
  }

  function warningText(entry) {
    if (entry.status === 'invalid') return 'Este correo no es un Visitor Registration de Splan.';
    if (entry.status === 'no-qr') return 'No se encontró el QR en el correo.';
    if (entry.status === 'duplicate') {
      if (entry.duplicateReason === 'processed') {
        return 'Ya se procesó un correo con este mismo código o visita' +
          (entry.duplicateLabel ? ': ' + entry.duplicateLabel : '') + '.';
      }
      return entry.duplicateLabel
        ? 'Coincide con otro correo de la lista: ' + entry.duplicateLabel + '.'
        : 'El código o la visita coincide con otro correo de la lista.';
    }
    if (entry.brokenText) {
      return 'Hay un carácter dañado en el nombre o los datos. Edita la tarjeta para corregirlo.';
    }
    if (entry.status === 'incomplete') {
      return 'Faltan datos: ' + entry.errors.join(', ') + '. Edita la tarjeta para completarlos.';
    }
    return '';
  }

  function passFieldHTML(label, value, full) {
    return '<div' + (full ? ' class="field-full"' : '') + '>' +
      '<dt>' + esc(label) + '</dt>' +
      '<dd>' + esc(value || '—') + '</dd>' +
    '</div>';
  }

  function passHTML(entry) {
    const logo = entry.logoDataUrl
      ? '<img src="' + esc(entry.logoDataUrl) + '" alt="International">'
      : '<span class="splan-pass-logo-text">INTERNATIONAL</span>';
    const invited = '<strong>' + esc(entry.host || 'Anfitrión') + '</strong>' +
      ' has invited you to a meeting' +
      (entry.plant ? ' at <strong>' + esc(entry.plant) + '</strong>' : '') +
      (entry.date ? ' on ' + esc(entry.date) : '') +
      (entry.time ? ' at ' + esc(entry.time) : '') + '.';

    return '<div class="splan-pass">' +
      '<div class="splan-pass-head">' +
        '<div class="splan-pass-logo">' + logo + '</div>' +
        '<span class="splan-pass-page">Vista previa</span>' +
      '</div>' +
      '<div class="splan-pass-rule"></div>' +
      '<p class="splan-pass-kicker">PASE DE VISITANTE INTERNATIONAL</p>' +
      '<h3 class="splan-pass-name">' + esc(String(entry.visitor || 'Visitante').toUpperCase()) + '</h3>' +
      '<p class="splan-pass-greeting">Hi ' + esc(entry.visitor || 'visitante') + ',</p>' +
      '<p class="splan-pass-invite">' + invited + '</p>' +
      (entry.qrDataUrl
        ? '<div class="splan-pass-qr"><img src="' + esc(entry.qrDataUrl) + '" alt="Código QR"></div>'
        : '<div class="splan-pass-qr missing">Sin QR</div>') +
      '<p class="splan-pass-code">' + esc(entry.code || 'Sin código') + '</p>' +
      '<p class="splan-pass-note">Use this QRCode to check-in when you arrive</p>' +
      '<dl class="splan-pass-data">' +
        passFieldHTML('Código', entry.code) +
        passFieldHTML('Anfitrión', entry.host) +
        passFieldHTML('Correo', entry.hostEmail) +
        passFieldHTML('Fecha', entry.date) +
        passFieldHTML('Hora', entry.time) +
        passFieldHTML('Planta', entry.plant) +
        passFieldHTML('Dirección', entry.address, true) +
      '</dl>' +
    '</div>';
  }

  function fieldHTML(entryId, name, label, value, options) {
    options = options || {};
    const full = options.full ? ' field-full' : '';
    const id = 'splan-' + entryId + '-' + name;
    if (options.textarea) {
      return '<div class="field' + full + '"><label for="' + esc(id) + '">' + esc(label) + '</label>' +
        '<textarea id="' + esc(id) + '" rows="2" data-splan-field="' + esc(name) + '">' + esc(value || '') + '</textarea></div>';
    }
    return '<div class="field' + full + '"><label for="' + esc(id) + '">' + esc(label) + '</label>' +
      '<input id="' + esc(id) + '" type="text" data-splan-field="' + esc(name) + '" value="' + esc(value || '') + '"></div>';
  }

  function formHTML(entry) {
    return '<form class="splan-form" data-splan-form>' +
      '<div class="splan-form-grid">' +
        fieldHTML(entry.id, 'visitor', 'Visitante', entry.visitor) +
        fieldHTML(entry.id, 'host', 'Anfitrión', entry.host) +
        fieldHTML(entry.id, 'hostEmail', 'Correo del anfitrión', entry.hostEmail) +
        fieldHTML(entry.id, 'plant', 'Planta / ubicación', entry.plant) +
        fieldHTML(entry.id, 'date', 'Fecha', entry.date) +
        fieldHTML(entry.id, 'time', 'Hora', entry.time) +
        fieldHTML(entry.id, 'code', 'Código', entry.code) +
        fieldHTML(entry.id, 'address', 'Dirección', entry.address, { full: true, textarea: true }) +
      '</div>' +
      '<div class="splan-form-actions">' +
        '<button type="submit" class="btn btn-primary btn-sm">Guardar cambios</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="cancel-edit">Cancelar</button>' +
      '</div>' +
    '</form>';
  }

  function itemHTML(entry) {
    const status = statusInfo(entry);
    const checked = entry.selected ? ' checked' : '';
    const disabled = entry.status === 'ok' && !entry.processed ? '' : ' disabled';
    const warning = warningText(entry);
    return '<article class="splan-card" data-splan-id="' + esc(entry.id) + '">' +
      '<header class="splan-card-head">' +
        '<label class="splan-check">' +
          '<input type="checkbox" data-splan-select' + checked + disabled + ' aria-label="Incluir en el PDF">' +
          '<span class="splan-file" title="' + esc(entry.fileName) + '">' + esc(entry.fileName) + '</span>' +
        '</label>' +
        '<div class="splan-badges">' +
          '<span class="splan-badge ' + esc(status.className) + '">' + esc(status.label) + '</span>' +
          (entry.processed ? '<span class="splan-badge processed">Ya procesado</span>' : '') +
        '</div>' +
        '<div class="splan-card-actions">' +
          '<button type="button" class="icon-btn" data-splan-action="edit" title="' + (entry.editing ? 'Cerrar edición' : 'Editar datos') + '" aria-label="' + (entry.editing ? 'Cerrar edición' : 'Editar datos') + '">' +
            (entry.editing ? icon('x', 16) : icon('edit', 16)) +
          '</button>' +
          '<button type="button" class="icon-btn" data-splan-action="remove" title="Quitar de la lista" aria-label="Quitar de la lista">' +
            icon('trash', 16) +
          '</button>' +
        '</div>' +
      '</header>' +
      (warning ? '<p class="splan-card-warning">' + esc(warning) + '</p>' : '') +
      '<div class="splan-card-body">' +
        (entry.editing ? formHTML(entry) : passHTML(entry)) +
      '</div>' +
    '</article>';
  }

  function filterButtonsHTML() {
    return Object.keys(FILTERS).map(function (key) {
      return '<button type="button" class="splan-filter" data-splan-action="filter" data-splan-filter="' + key + '" aria-pressed="' + (key === 'all' ? 'true' : 'false') + '">' +
        esc(FILTERS[key]) + ' <span class="splan-filter-count" data-splan-filter-count="' + key + '">0</span></button>';
    }).join('');
  }

  function template() {
    return '<div class="splan-tool">' +
      '<div class="splan-drop" data-splan-drop>' +
        '<span class="splan-drop-icon">' + icon('mail', 30) + '</span>' +
        '<h2>Arrastra aquí los correos .eml de Splan</h2>' +
        '<p>También puedes elegir la carpeta Splan completa. Los correos se leen en tu equipo y no se suben a ningún servidor.</p>' +
        '<div class="splan-drop-actions">' +
          '<button type="button" class="btn btn-primary" data-splan-action="pick-files">' + icon('upload', 16) + ' Seleccionar .eml</button>' +
          '<button type="button" class="btn btn-ghost" data-splan-action="pick-folder">' + icon('fileText', 16) + ' Elegir carpeta Splan</button>' +
        '</div>' +
        '<input type="file" accept=".eml,message/rfc822" multiple hidden data-splan-input="files">' +
        '<input type="file" accept=".eml,message/rfc822" webkitdirectory directory multiple hidden data-splan-input="folder">' +
      '</div>' +
      '<div class="splan-status" data-splan-status role="status" aria-live="polite" hidden></div>' +
      '<div class="card splan-summary" data-splan-summary hidden>' +
        '<div class="splan-summary-text"><strong data-splan-count>0</strong> correos · <span data-splan-ready>0</span> listos · <span data-splan-warn>0</span> con avisos</div>' +
        '<div class="splan-summary-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="select-all">Seleccionar todos</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="select-none">Quitar selección</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="remove-duplicates" hidden>Quitar duplicados</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="bulk-host">Cambiar anfitrión</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="mark-processed">Marcar procesados</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="clear">Quitar todo</button>' +
          '<button type="button" class="btn btn-primary" data-splan-action="generate">' + icon('download', 16) + ' Generar PDF</button>' +
        '</div>' +
      '</div>' +
      '<div class="splan-filters" data-splan-filters role="group" aria-label="Filtrar correos" hidden>' + filterButtonsHTML() + '</div>' +
      '<form class="splan-bulk-host" data-splan-bulk-host hidden>' +
        '<label for="splan-bulk-host-input">Anfitrión para todos los QR' +
          '<input id="splan-bulk-host-input" type="text" maxlength="180" autocomplete="off" placeholder="Conservar cada nombre" data-splan-bulk-host-input>' +
        '</label>' +
        '<label for="splan-bulk-host-email">Correo del anfitrión para todos los QR' +
          '<input id="splan-bulk-host-email" type="email" maxlength="254" autocomplete="off" placeholder="Conservar cada correo" data-splan-bulk-host-email>' +
        '</label>' +
        '<div class="splan-bulk-host-actions">' +
          '<button type="submit" class="btn btn-primary btn-sm">Aplicar a todos</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="cancel-bulk-host">Cancelar</button>' +
        '</div>' +
      '</form>' +
      '<p class="splan-block" data-splan-block hidden></p>' +
      '<div class="splan-list" data-splan-list></div>' +
      '<p class="splan-note">' + icon('shield', 15) +
        ' Los correos y los QR se procesan en tu equipo. Al terminar, marca los correos como procesados para no repetirlos.' +
        ' <button type="button" class="splan-link" data-splan-action="forget-processed">Olvidar historial</button>' +
      '</p>' +
    '</div>';
  }

  function renderList() {
    if (!state.root) return;
    const list = state.root.querySelector('[data-splan-list]');
    if (!list) return;
    closeBulkHost();
    state.filter = normalizeFilter(state.filter);
    if (!state.files.length) {
      list.innerHTML = '<div class="splan-empty">' + icon('mail', 22) + '<p>Aún no hay correos. Agrega los .eml o elige la carpeta Splan.</p></div>';
      updateSummary();
      updateControls();
      return;
    }
    const entries = filterEntries(state.files, state.filter);
    if (!entries.length) {
      list.innerHTML = '<div class="splan-empty">' + icon('mail', 22) +
        '<p>No hay correos en el filtro “' + esc(FILTERS[state.filter]) + '”.</p>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="clear-filter">Ver todos</button></div>';
      updateSummary();
      updateControls();
      return;
    }
    list.innerHTML = entries.map(itemHTML).join('');
    updateSummary();
    updateControls();
  }

  function updateSummary() {
    if (!state.root) return;
    const summary = state.root.querySelector('[data-splan-summary]');
    if (!summary) return;
    const total = state.files.length;
    summary.hidden = total === 0;
    const ready = state.files.filter(function (entry) { return entry.status === 'ok'; }).length;
    const warn = total - ready;
    const count = state.root.querySelector('[data-splan-count]');
    const readyEl = state.root.querySelector('[data-splan-ready]');
    const warnEl = state.root.querySelector('[data-splan-warn]');
    if (count) count.textContent = String(total);
    if (readyEl) readyEl.textContent = String(ready);
    if (warnEl) warnEl.textContent = String(warn);

    const filters = state.root.querySelector('[data-splan-filters]');
    if (filters) {
      filters.hidden = total === 0;
      const counts = filterCounts(state.files);
      filters.querySelectorAll('[data-splan-filter]').forEach(function (button) {
        const key = button.getAttribute('data-splan-filter');
        const countEl = button.querySelector('[data-splan-filter-count]');
        if (countEl && Object.hasOwn(counts, key)) countEl.textContent = String(counts[key]);
        const active = key === normalizeFilter(state.filter);
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
    if (total === 0) closeBulkHost();

    const blocking = blockingEntries();
    const duplicates = state.files.filter(function (entry) { return entry.status === 'duplicate'; });
    const selected = state.files.filter(function (entry) {
      return entry.selected && entry.status === 'ok' && !entry.processed;
    });

    const generate = state.root.querySelector('[data-splan-action="generate"]');
    if (generate) {
      generate.disabled = state.busy || selected.length === 0 || blocking.length > 0;
      generate.title = blocking.length
        ? 'Corrige o quita los registros con avisos para generar el PDF.'
        : '';
      generate.innerHTML = icon('download', 16) + ' Generar PDF' + (selected.length ? ' (' + selected.length + ')' : '');
    }

    const removeDuplicates = state.root.querySelector('[data-splan-action="remove-duplicates"]');
    if (removeDuplicates) removeDuplicates.hidden = duplicates.length === 0;

    const block = state.root.querySelector('[data-splan-block]');
    if (block) {
      if (!total || !blocking.length) {
        block.hidden = true;
        block.textContent = '';
        return;
      }
      const incomplete = blocking.filter(function (entry) { return entry.status === 'incomplete'; }).length;
      const noQr = blocking.filter(function (entry) { return entry.status === 'no-qr'; }).length;
      const parts = [];
      if (duplicates.length) {
        parts.push(duplicates.length + ' duplicado' + (duplicates.length === 1 ? '' : 's'));
      }
      if (incomplete) parts.push(incomplete + ' con datos incompletos');
      if (noQr) parts.push(noQr + ' sin QR');
      block.hidden = false;
      block.textContent = 'Hay ' + parts.join(' y ') + '. Corrige o quita esos registros para generar el PDF.';
    }
  }

  function updateControls() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-splan-action]').forEach(function (button) {
      if (button.getAttribute('data-splan-action') === 'generate') return;
      button.disabled = state.busy;
    });
  }

  function bulkHostForm() {
    return state.root ? state.root.querySelector('[data-splan-bulk-host]') : null;
  }

  function closeBulkHost() {
    const form = bulkHostForm();
    if (form) form.hidden = true;
  }

  function commonHostValue(field) {
    const value = state.files[0][field] || '';
    return state.files.every(function (entry) { return entry[field] === value; }) ? value : '';
  }

  function openBulkHost() {
    const form = bulkHostForm();
    if (!form || !state.files.length) return;
    const input = form.querySelector('[data-splan-bulk-host-input]');
    const emailInput = form.querySelector('[data-splan-bulk-host-email]');
    form.hidden = false;
    if (emailInput) emailInput.value = commonHostValue('hostEmail');
    if (input) {
      input.value = commonHostValue('host');
      input.focus();
      if (input.select) input.select();
    }
  }

  function toggleBulkHost() {
    const form = bulkHostForm();
    if (!form) return;
    if (form.hidden) openBulkHost();
    else form.hidden = true;
  }

  function applyBulkHost(form) {
    if (!form || !state.files.length) return;
    const input = form.querySelector('[data-splan-bulk-host-input]');
    const value = input ? repairText(input.value.trim()) : '';
    const emailInput = form.querySelector('[data-splan-bulk-host-email]');
    const email = emailInput ? emailInput.value.trim() : '';
    if (!value && !email) {
      if (input) input.focus();
      setStatus('Escribe el nombre o el correo del anfitrión para todos los QR.', 'warn');
      return;
    }
    if (value.length > 180 || /[\u0000-\u001f\u007f]/.test(value)) {
      if (input) input.focus();
      setStatus('El nombre del anfitrión no es válido.', 'warn');
      return;
    }
    let changed = 0;
    const newlyReady = [];
    state.files.forEach(function (entry) {
      const host = value || entry.host;
      const hostEmail = email || entry.hostEmail;
      if (entry.host === host && entry.hostEmail === hostEmail) return;
      const wasOk = entry.status === 'ok';
      entry.host = host;
      entry.hostEmail = hostEmail;
      entry.visitKey = buildVisitKey(entry);
      changed += 1;
      if (!wasOk) newlyReady.push(entry);
    });
    form.hidden = true;
    recomputeStatuses();
    newlyReady.forEach(function (entry) {
      if (entry.status === 'ok' && !entry.processed) entry.selected = true;
    });
    renderList();
    setStatus(changed
      ? 'Anfitrión actualizado en ' + changed + ' ' + (changed === 1 ? 'correo' : 'correos') + '.'
      : 'Los datos del anfitrión ya coinciden.', changed ? 'ok' : 'info');
  }

  /* Carga de archivos ----------------------------------------------------- */

  async function addFiles(fileList) {
    let files = Array.prototype.slice.call(fileList || []).filter(function (file) {
      if (!file || !/\.eml$/i.test(file.name)) return false;
      /* La carpeta Procesados se ignora al elegir la carpeta Splan completa. */
      if (/procesad/i.test(file.webkitRelativePath || '')) return false;
      return true;
    });
    if (!files.length) {
      setStatus('No se encontraron correos .eml pendientes.', 'warn');
      return;
    }
    if (state.busy) return;

    const MAX_FILES = 200;
    let truncated = 0;
    if (files.length > MAX_FILES) {
      truncated = files.length - MAX_FILES;
      files = files.slice(0, MAX_FILES);
    }

    state.busy = true;
    updateControls();
    setStatus('Leyendo ' + files.length + ' ' + (files.length === 1 ? 'correo' : 'correos') + '…');

    state.processed = loadProcessed();
    const added = [];
    const failedNames = [];
    let skipped = 0;
    let failed = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setStatus('Leyendo ' + (i + 1) + ' de ' + files.length + ': ' + file.name);
        try {
          const entry = await parseFile(file);
          entry.processed = isProcessed(entry);
          if (state.files.some(function (item) { return item.key === entry.key; })) {
            skipped += 1;
            continue;
          }
          state.files.push(entry);
          added.push(entry);
        } catch (error) {
          failed += 1;
          failedNames.push(file.name);
        }
        if (i % 4 === 0) await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }

      state.files.sort(function (a, b) {
        return a.fileName.localeCompare(b.fileName, 'es', { numeric: true });
      });
      recomputeStatuses();
      added.forEach(function (entry) {
        if (entry.status === 'ok' && !entry.processed) entry.selected = true;
      });
      if (added.length) state.filter = 'all';
      renderList();

      const parts = [];
      if (added.length) parts.push(added.length + ' ' + (added.length === 1 ? 'correo agregado' : 'correos agregados'));
      if (skipped) parts.push(skipped + ' ya ' + (skipped === 1 ? 'estaba' : 'estaban') + ' en la lista');
      if (failed) {
        const names = failedNames.slice(0, 3).join(', ') + (failedNames.length > 3 ? '…' : '');
        parts.push(failed + ' no se pudo leer' + (names ? ': ' + names : ''));
      }
      if (truncated) parts.push(truncated + ' no se leyeron (máximo ' + MAX_FILES + ' por lote)');
      setStatus(parts.join(' · ') || 'Sin cambios.', added.length ? 'ok' : 'warn');
    } finally {
      state.busy = false;
      updateControls();
      updateSummary();
    }
  }

  function removeEntry(id) {
    state.files = state.files.filter(function (entry) { return entry.id !== id; });
    recomputeStatuses();
    renderList();
  }

  function removeDuplicates() {
    const duplicates = state.files.filter(function (entry) { return entry.status === 'duplicate'; });
    if (!duplicates.length) {
      setStatus('No hay correos duplicados en la lista.', 'info');
      return;
    }
    state.files = state.files.filter(function (entry) { return entry.status !== 'duplicate'; });
    if (state.filter === 'duplicates') state.filter = 'all';
    recomputeStatuses();
    renderList();
    setStatus(duplicates.length + ' ' + (duplicates.length === 1 ? 'duplicado eliminado' : 'duplicados eliminados') + '.', 'ok');
  }

  function toggleEdit(id) {
    const entry = state.files.find(function (item) { return item.id === id; });
    if (!entry) return;
    entry.editing = !entry.editing;
    renderList();
  }

  function saveEdit(id, form) {
    const entry = state.files.find(function (item) { return item.id === id; });
    if (!entry || !form) return;
    form.querySelectorAll('[data-splan-field]').forEach(function (input) {
      const field = input.getAttribute('data-splan-field');
      if (field) entry[field] = repairText(input.value.trim());
    });
    entry.codeKey = entry.code ? String(entry.code).trim().toUpperCase() : '';
    entry.visitKey = buildVisitKey(entry);
    entry.editing = false;
    recomputeStatuses();
    if (entry.status === 'ok' && !entry.processed) entry.selected = true;
    renderList();
    setStatus('Datos actualizados.', 'ok');
  }

  function markProcessed() {
    const selected = state.files.filter(function (entry) {
      return entry.selected && entry.status === 'ok' && !entry.processed;
    });
    if (!selected.length) {
      setStatus('Selecciona los correos que quieres marcar como procesados.', 'warn');
      return;
    }
    selected.forEach(function (entry) {
      state.processed.messages.add(entry.key);
      const code = codeHash(entry);
      if (code) state.processed.codes.add(code);
      const visit = visitHash(entry);
      if (visit) state.processed.visits.add(visit);
      entry.processed = true;
      entry.selected = false;
    });
    saveProcessed(state.processed);
    recomputeStatuses();
    renderList();
    setStatus(selected.length + ' ' + (selected.length === 1 ? 'correo marcado' : 'correos marcados') + ' como procesados en este equipo.', 'ok');
  }

  function forgetProcessed() {
    if (!window.confirm('¿Olvidar el historial de correos procesados en este equipo?')) return;
    state.processed = { messages: new Set(), codes: new Set(), visits: new Set() };
    saveProcessed(state.processed);
    recomputeStatuses();
    renderList();
    setStatus('Historial olvidado.', 'info');
  }

  /* PDF ------------------------------------------------------------------ */

  function drawLogoFallback(doc, x, y, size) {
    const fontSize = size || 20;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    doc.setTextColor(23, 23, 23);
    doc.text('INTERNATIONAL', x, y + (size ? 16 : 18));
  }

  function drawRichText(doc, segments, x, y, maxWidth, lineHeight, fontSize) {
    doc.setFontSize(fontSize);
    doc.setTextColor(51, 51, 51);
    doc.setFont('helvetica', 'normal');
    let cursorX = x;
    let cursorY = y;
    const spaceWidth = doc.getTextWidth(' ');

    segments.forEach(function (segment, index) {
      const text = String(segment.text || '');
      const trimmed = text.trim();
      if (!trimmed) return;

      if (index > 0 && !/^[.,;:!?)]/.test(trimmed)) cursorX += spaceWidth;

      doc.setFont('helvetica', segment.bold ? 'bold' : 'normal');
      const words = trimmed.split(/\s+/);
      words.forEach(function (word) {
        const width = doc.getTextWidth(word);
        if (cursorX > x && cursorX + width > x + maxWidth) {
          cursorX = x;
          cursorY += lineHeight;
        }
        doc.text(word, cursorX, cursorY);
        cursorX += width + spaceWidth;
      });
      cursorX -= spaceWidth;
    });

    return cursorY;
  }

  function drawPdfHeader(doc, entry, page, total, pageWidth, margin) {
    if (entry.logoDataUrl) {
      const format = /^data:image\/jpe?g/i.test(entry.logoDataUrl) ? 'JPEG' : 'PNG';
      try {
        const props = doc.getImageProperties(entry.logoDataUrl);
        const ratio = Math.min(200 / props.width, 22 / props.height);
        doc.addImage(entry.logoDataUrl, format, margin, 28, props.width * ratio, props.height * ratio);
      } catch (error) {
        drawLogoFallback(doc, margin, 28, 16);
      }
    } else {
      drawLogoFallback(doc, margin, 28, 16);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Página ' + page + ' de ' + total, pageWidth - margin, 42, { align: 'right' });

    doc.setDrawColor(0, 102, 249);
    doc.setLineWidth(1.2);
    doc.line(margin, 52, pageWidth - margin, 52);
    return 70;
  }

  function drawDataField(doc, label, value, x, y, width, valueSize) {
    const size = valueSize || 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(String(label || '').toUpperCase(), x, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    doc.setTextColor(51, 51, 51);
    const lines = doc.splitTextToSize(String(value || '—'), width);
    doc.text(lines, x, y + 12);
    return y + 12 + lines.length * (size + 2);
  }

  function drawPass(doc, entry, page, total, pageWidth, pageHeight) {
    const margin = 42;
    const maxWidth = pageWidth - margin * 2;
    let y = drawPdfHeader(doc, entry, page, total, pageWidth, margin);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 102, 249);
    doc.text('PASE DE VISITANTE INTERNATIONAL', margin, y);
    y += 18;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(23, 23, 23);
    const nameLines = doc.splitTextToSize(String(entry.visitor || 'Visitante').toUpperCase(), maxWidth);
    doc.text(nameLines, margin, y);
    y += nameLines.length * 18 + 10;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(51, 51, 51);
    const greetingLines = doc.splitTextToSize('Hi ' + (entry.visitor || 'visitante') + ',', maxWidth);
    doc.text(greetingLines, margin, y);
    y += greetingLines.length * 14 + 16;

    const segments = [
      { text: entry.host || 'Anfitrión', bold: true },
      { text: ' has invited you to a meeting', bold: false }
    ];
    if (entry.plant) {
      segments.push({ text: ' at ', bold: false });
      segments.push({ text: entry.plant, bold: true });
    }
    if (entry.date) segments.push({ text: ' on ' + entry.date, bold: false });
    if (entry.time) segments.push({ text: ' at ' + entry.time, bold: false });
    segments.push({ text: '.', bold: false });
    y = drawRichText(doc, segments, margin, y, maxWidth, 15, 11) + 8;

    let qrDrawn = false;
    let qrBottom = y;
    const qrMax = 160;
    if (entry.qrDataUrl) {
      const qrFormat = /^data:image\/jpe?g/i.test(entry.qrDataUrl) ? 'JPEG' : 'PNG';
      try {
        const props = doc.getImageProperties(entry.qrDataUrl);
        const ratio = Math.min(qrMax / props.width, qrMax / props.height);
        const qrWidth = props.width * ratio;
        const qrHeight = props.height * ratio;
        const qrX = (pageWidth - qrWidth) / 2;
        const qrY = y + 18;
        doc.addImage(entry.qrDataUrl, qrFormat, qrX, qrY, qrWidth, qrHeight, undefined, 'FAST');
        qrBottom = qrY + qrHeight;
        qrDrawn = true;
      } catch (error) {
        /* Si el QR no se puede dibujar, se muestra un espacio reservado. */
      }
    }
    if (!qrDrawn) {
      const qrX = (pageWidth - qrMax) / 2;
      const qrY = y + 18;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.8);
      doc.roundedRect(qrX, qrY, qrMax, qrMax, 8, 8, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(148, 163, 184);
      doc.text('QR no disponible', pageWidth / 2, qrY + qrMax / 2, { align: 'center' });
      qrBottom = qrY + qrMax;
    }

    let textY = qrBottom + 18;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(51, 51, 51);
    doc.text(String(entry.code || 'Sin código'), pageWidth / 2, textY, { align: 'center' });
    textY += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Use this QRCode to check-in when you arrive', pageWidth / 2, textY, { align: 'center' });
    textY += 22;

    const gap = 26;
    const colWidth = (maxWidth - gap) / 2;
    const leftX = margin;
    const rightX = margin + colWidth + gap;
    const rowGap = 18;
    let rowY = textY;
    const rows = [
      [['Código', entry.code], ['Anfitrión', entry.host]],
      [['Fecha', entry.date], ['Hora', entry.time]],
      [['Planta', entry.plant], ['Correo', entry.hostEmail]]
    ];
    rows.forEach(function (pair) {
      const leftBottom = drawDataField(doc, pair[0][0], pair[0][1], leftX, rowY, colWidth);
      const rightBottom = drawDataField(doc, pair[1][0], pair[1][1], rightX, rowY, colWidth);
      rowY = Math.max(leftBottom, rightBottom) + rowGap;
    });
    if (entry.address) {
      const available = pageHeight - margin - rowY - 14;
      let addressSize = 10;
      doc.setFontSize(addressSize);
      let addressLines = doc.splitTextToSize(entry.address, maxWidth);
      if (available > 0 && addressLines.length * (addressSize + 2) > available) {
        addressSize = 9;
        doc.setFontSize(addressSize);
        addressLines = doc.splitTextToSize(entry.address, maxWidth);
      }
      if (available > 0 && addressLines.length * (addressSize + 2) > available) {
        addressSize = 8;
      }
      drawDataField(doc, 'Dirección', entry.address, leftX, rowY, maxWidth, addressSize);
    }

    return qrDrawn;
  }

  async function generatePdf() {
    if (state.busy) return;
    const blocking = blockingEntries();
    if (blocking.length) {
      setStatus('Corrige o quita los registros con avisos antes de generar el PDF.', 'warn');
      return;
    }
    const selected = state.files.filter(function (entry) {
      return entry.selected && entry.status === 'ok' && !entry.processed;
    });
    if (!selected.length) {
      setStatus('Selecciona al menos un correo listo para generar el PDF.', 'warn');
      return;
    }

    const filename = 'Splan_' + dateStamp() + '.pdf';
    let fileHandle = null;
    if (window.showSaveFilePicker) {
      try {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
        });
      } catch (error) {
        if (error && error.name === 'AbortError') {
          setStatus('Guardado cancelado.', 'warn');
          return;
        }
        fileHandle = null;
      }
    }

    state.busy = true;
    updateControls();
    updateSummary();

    try {
      await ensureLib('jspdf');
      const JsPDF = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
      if (!JsPDF) throw new Error('No se pudo cargar el generador de PDF.');

      const doc = new JsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: true });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const total = selected.length;

      let qrFailures = 0;
      for (let i = 0; i < total; i++) {
        if (i > 0) doc.addPage('letter', 'portrait');
        const qrOk = drawPass(doc, selected[i], i + 1, total, pageWidth, pageHeight);
        if (!qrOk) qrFailures += 1;
        if (i % 5 === 0) {
          setStatus('Generando página ' + (i + 1) + ' de ' + total + '…');
          await new Promise(function (resolve) { setTimeout(resolve, 0); });
        }
      }

      doc.setProperties({
        title: 'Pase de visitante · International',
        subject: 'Pase de visitante',
        creator: 'Portal360'
      });

      if (fileHandle) {
        const blob = doc.output('blob');
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
      } else {
        doc.save(filename);
      }

      const suffix = qrFailures
        ? (qrFailures === 1 ? ' Pero 1 QR no se pudo dibujar; revisa ese correo.' : ' Pero ' + qrFailures + ' QR no se pudieron dibujar; revisa esos correos.')
        : '';
      const currentUser = window.DB && window.DB.getSessionUser ? window.DB.getSessionUser() : null;
      const isSpecialUser = !!currentUser && currentUser.id === SPECIAL_SPLAN_USER_ID;
      const okQrs = total - qrFailures;
      if (isSpecialUser && qrFailures === 0) {
        setStatus('Se generó tu PDF con ' + okQrs + ' ' + (okQrs === 1 ? 'QR' : 'QRs') + '. ¡Excelente trabajo, preciosa! ❤️', 'ok');
      } else {
        setStatus('PDF generado con ' + total + ' ' + (total === 1 ? 'página' : 'páginas') + '.' + suffix, qrFailures ? 'warn' : 'ok');
      }
    } catch (error) {
      setStatus(error.message || 'No se pudo generar el PDF.', 'error');
    } finally {
      state.busy = false;
      updateControls();
      updateSummary();
    }
  }

  /* Eventos --------------------------------------------------------------- */

  function bindEvents() {
    const root = state.root;
    if (!root) return;

    root.addEventListener('click', function (event) {
      const actionEl = event.target.closest('[data-splan-action]');
      if (!actionEl || !root.contains(actionEl)) return;
      const action = actionEl.getAttribute('data-splan-action');

      if (action === 'pick-files') root.querySelector('[data-splan-input="files"]').click();
      else if (action === 'pick-folder') root.querySelector('[data-splan-input="folder"]').click();
      else if (action === 'select-all') {
        state.files.forEach(function (entry) {
          if (entry.status === 'ok' && !entry.processed) entry.selected = true;
        });
        renderList();
      } else if (action === 'select-none') {
        state.files.forEach(function (entry) { entry.selected = false; });
        renderList();
      } else if (action === 'filter') {
        const next = actionEl.getAttribute('data-splan-filter');
        if (next && Object.hasOwn(FILTERS, next)) {
          state.filter = next;
          renderList();
        }
      } else if (action === 'clear-filter') {
        state.filter = 'all';
        renderList();
      } else if (action === 'bulk-host') {
        toggleBulkHost();
      } else if (action === 'cancel-bulk-host') {
        closeBulkHost();
      } else if (action === 'clear') {
        if (!state.files.length) return;
        if (!window.confirm('¿Quitar todos los correos de la lista?')) return;
        state.files = [];
        state.filter = 'all';
        renderList();
        setStatus('Lista vacía.', 'info');
      } else if (action === 'edit') {
        const card = actionEl.closest('[data-splan-id]');
        if (card) toggleEdit(card.getAttribute('data-splan-id'));
      } else if (action === 'remove') {
        const card = actionEl.closest('[data-splan-id]');
        if (card) removeEntry(card.getAttribute('data-splan-id'));
      } else if (action === 'cancel-edit') {
        const card = actionEl.closest('[data-splan-id]');
        if (card) toggleEdit(card.getAttribute('data-splan-id'));
      } else if (action === 'remove-duplicates') {
        removeDuplicates();
      } else if (action === 'mark-processed') {
        markProcessed();
      } else if (action === 'forget-processed') {
        forgetProcessed();
      } else if (action === 'generate') {
        generatePdf();
      }
    });

    root.addEventListener('change', function (event) {
      const select = event.target.closest('[data-splan-select]');
      if (select) {
        const card = select.closest('[data-splan-id]');
        const entry = state.files.find(function (item) { return item.id === (card && card.getAttribute('data-splan-id')); });
        if (entry) {
          entry.selected = select.checked;
          updateSummary();
        }
        return;
      }

      const input = event.target.closest('[data-splan-input]');
      if (input) {
        const files = Array.prototype.slice.call(input.files || []);
        input.value = '';
        addFiles(files);
      }
    });

    root.addEventListener('submit', function (event) {
      const bulkHost = event.target.closest('[data-splan-bulk-host]');
      if (bulkHost) {
        event.preventDefault();
        applyBulkHost(bulkHost);
        return;
      }
      const form = event.target.closest('[data-splan-form]');
      if (!form) return;
      event.preventDefault();
      const card = form.closest('[data-splan-id]');
      if (card) saveEdit(card.getAttribute('data-splan-id'), form);
    });

    const drop = root.querySelector('[data-splan-drop]');
    if (drop) {
      drop.addEventListener('dragover', function (event) {
        event.preventDefault();
        event.stopPropagation();
        drop.classList.add('is-dragging');
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      });
      drop.addEventListener('dragleave', function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (event.relatedTarget && drop.contains(event.relatedTarget)) return;
        drop.classList.remove('is-dragging');
      });
      drop.addEventListener('drop', function (event) {
        event.preventDefault();
        event.stopPropagation();
        drop.classList.remove('is-dragging');
        addFiles(event.dataTransfer && event.dataTransfer.files);
      });
    }
  }

  function mount(root) {
    if (!root) return;
    state.root = root;
    state.processed = loadProcessed();
    root.innerHTML = template();
    bindEvents();
    renderList();
    if (state.status) setStatus(state.status, state.statusKind);
  }

  function reset() {
    state.files = [];
    state.busy = false;
    state.status = '';
    state.statusKind = 'info';
    state.filter = 'all';
    state.seq = 0;
    state.root = null;
    state.processed = { messages: new Set(), codes: new Set(), visits: new Set() };
  }

  return Object.freeze({
    mount: mount,
    reset: reset,
    filters: FILTERS,
    matchesFilter: matchesFilter,
    filterEntries: filterEntries,
    filterCounts: filterCounts
  });
});
