/* Sección Splan · Lee correos .eml, extrae los datos y genera un PDF.
   Todo el procesamiento ocurre en el navegador: los correos y los QR no se
   suben a ningún servidor. */
(function () {
  'use strict';

  const VENDOR = {
    jspdf: 'assets/vendor/jspdf.umd.min.js'
  };

  const PROCESSED_KEY = 'splan.processed.v1';

  const state = {
    root: null,
    files: [],
    busy: false,
    status: '',
    statusKind: 'info',
    loaded: {},
    loading: {},
    seq: 0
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
      address: data.address,
      qrDataUrl: data.qrDataUrl,
      logoDataUrl: data.logoDataUrl,
      status: '',
      errors: [],
      selected: false,
      editing: false,
      processed: false,
      invalidSubject: !isSplan,
      duplicateOf: ''
    };
  }

  /* Historial local de procesados ---------------------------------------- */

  function loadProcessed() {
    try {
      const raw = localStorage.getItem(PROCESSED_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(list) ? list : []);
    } catch (error) {
      return new Set();
    }
  }

  function saveProcessed(set) {
    try {
      const list = Array.from(set).slice(-500);
      localStorage.setItem(PROCESSED_KEY, JSON.stringify(list));
    } catch (error) {
      /* localStorage puede estar bloqueado; el flujo sigue funcionando. */
    }
  }

  /* Estado y render ------------------------------------------------------- */

  function recomputeStatuses() {
    const seen = {};
    state.files.forEach(function (entry) {
      entry.errors = [];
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

      if (!entry.qrDataUrl) entry.status = 'no-qr';
      else if (entry.errors.length) entry.status = 'incomplete';
      else entry.status = 'ok';

      const codeKey = String(entry.code || '').trim().toUpperCase();
      if (codeKey && entry.status === 'ok') {
        if (seen[codeKey]) {
          entry.status = 'duplicate';
          entry.duplicateOf = seen[codeKey];
        } else {
          seen[codeKey] = entry.id;
          entry.duplicateOf = '';
        }
      }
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
    if (entry.status === 'duplicate') return 'El código coincide con otro correo de la lista.';
    if (entry.status === 'incomplete') {
      return 'Faltan datos: ' + entry.errors.join(', ') + '. Edita la tarjeta para completarlos.';
    }
    return '';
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
      '<div class="splan-pass-logo">' + logo + '</div>' +
      '<p class="splan-pass-greeting">Hi ' + esc(entry.visitor || 'visitante') + ',</p>' +
      '<p class="splan-pass-invite">' + invited + '</p>' +
      '<div class="splan-pass-rule"></div>' +
      (entry.qrDataUrl
        ? '<div class="splan-pass-qr"><img src="' + esc(entry.qrDataUrl) + '" alt="Código QR"></div>'
        : '<div class="splan-pass-qr missing">Sin QR</div>') +
      '<p class="splan-pass-code">' + esc(entry.code || 'Sin código') + '</p>' +
      '<p class="splan-pass-note">Use this QRCode to check-in when you arrive</p>' +
      '<p class="splan-pass-host">Host : ' + esc(entry.host || 'Anfitrión') + ',<br>' +
        (entry.hostEmail ? esc(entry.hostEmail) + '<br>' : '') +
        (entry.address ? esc(entry.address) : '') +
      '</p>' +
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
    const disabled = entry.status === 'ok' ? '' : ' disabled';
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
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="mark-processed">Marcar procesados</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-splan-action="clear">Quitar todo</button>' +
          '<button type="button" class="btn btn-primary" data-splan-action="generate">' + icon('download', 16) + ' Generar PDF</button>' +
        '</div>' +
      '</div>' +
      '<div class="splan-list" data-splan-list></div>' +
      '<p class="splan-note">' + icon('shield', 15) +
        ' Los correos y los QR se procesan en tu equipo. Al terminar, mueve los .eml usados a <strong>Splan/Procesados</strong> para no repetirlos.' +
        ' <button type="button" class="splan-link" data-splan-action="forget-processed">Olvidar historial</button>' +
      '</p>' +
    '</div>';
  }

  function renderList() {
    if (!state.root) return;
    const list = state.root.querySelector('[data-splan-list]');
    if (!list) return;
    if (!state.files.length) {
      list.innerHTML = '<div class="splan-empty">' + icon('mail', 22) + '<p>Aún no hay correos. Agrega los .eml o elige la carpeta Splan.</p></div>';
      updateSummary();
      updateControls();
      return;
    }
    list.innerHTML = state.files.map(itemHTML).join('');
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

    const generate = state.root.querySelector('[data-splan-action="generate"]');
    if (generate) {
      const selected = state.files.filter(function (entry) { return entry.selected && entry.status === 'ok'; }).length;
      generate.disabled = state.busy || selected === 0;
      generate.innerHTML = icon('download', 16) + ' Generar PDF' + (selected ? ' (' + selected + ')' : '');
    }
  }

  function updateControls() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-splan-action]').forEach(function (button) {
      if (button.getAttribute('data-splan-action') === 'generate') return;
      button.disabled = state.busy;
    });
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
      setStatus('No se encontraron correos .eml pendientes. La carpeta Procesados se ignora.', 'warn');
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

    const processed = loadProcessed();
    const added = [];
    let skipped = 0;
    let failed = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setStatus('Leyendo ' + (i + 1) + ' de ' + files.length + ': ' + file.name);
        try {
          const entry = await parseFile(file);
          entry.processed = processed.has(entry.key);
          if (state.files.some(function (item) { return item.key === entry.key; })) {
            skipped += 1;
            continue;
          }
          state.files.push(entry);
          added.push(entry);
        } catch (error) {
          failed += 1;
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
      renderList();

      const parts = [];
      if (added.length) parts.push(added.length + ' ' + (added.length === 1 ? 'correo agregado' : 'correos agregados'));
      if (skipped) parts.push(skipped + ' ya ' + (skipped === 1 ? 'estaba' : 'estaban') + ' en la lista');
      if (failed) parts.push(failed + ' no se pudo leer');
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
      if (field) entry[field] = input.value.trim();
    });
    entry.editing = false;
    recomputeStatuses();
    if (entry.status === 'ok' && !entry.processed) entry.selected = true;
    renderList();
    setStatus('Datos actualizados.', 'ok');
  }

  function markProcessed() {
    const selected = state.files.filter(function (entry) { return entry.selected && entry.status === 'ok'; });
    if (!selected.length) {
      setStatus('Selecciona los correos que quieres marcar como procesados.', 'warn');
      return;
    }
    const processed = loadProcessed();
    selected.forEach(function (entry) {
      processed.add(entry.key);
      entry.processed = true;
      entry.selected = false;
    });
    saveProcessed(processed);
    renderList();
    setStatus(selected.length + ' ' + (selected.length === 1 ? 'correo marcado' : 'correos marcados') + ' como procesados en este equipo.', 'ok');
  }

  function forgetProcessed() {
    if (!window.confirm('¿Olvidar el historial de correos procesados en este equipo?')) return;
    saveProcessed(new Set());
    state.files.forEach(function (entry) { entry.processed = false; });
    renderList();
    setStatus('Historial olvidado.', 'info');
  }

  /* PDF ------------------------------------------------------------------ */

  function drawLogoFallback(doc, x, y) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(23, 23, 23);
    doc.text('INTERNATIONAL', x, y + 18);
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

  function drawPass(doc, entry, page, total, pageWidth, pageHeight) {
    const cardX = 36;
    const cardY = 36;
    const cardW = pageWidth - 72;
    const cardH = pageHeight - 72;
    const x = 72;
    const maxWidth = pageWidth - x * 2;
    let qrDrawn = false;

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.8);
    doc.roundedRect(cardX, cardY, cardW, cardH, 10, 10, 'S');

    let y = 64;
    if (entry.logoDataUrl) {
      const logoFormat = /^data:image\/jpe?g/i.test(entry.logoDataUrl) ? 'JPEG' : 'PNG';
      try {
        const props = doc.getImageProperties(entry.logoDataUrl);
        const ratio = Math.min(200 / props.width, 24 / props.height);
        doc.addImage(entry.logoDataUrl, logoFormat, x, y, props.width * ratio, props.height * ratio);
      } catch (error) {
        drawLogoFallback(doc, x, y);
      }
    } else {
      drawLogoFallback(doc, x, y);
    }

    y = 120;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(51, 51, 51);
    const greetingLines = doc.splitTextToSize('Hi ' + (entry.visitor || 'visitante') + ',', maxWidth);
    doc.text(greetingLines, x, y);
    y += (greetingLines.length - 1) * 15 + 30;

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

    y = drawRichText(doc, segments, x, y, maxWidth, 16, 11.5) + 18;

    doc.setDrawColor(238, 242, 247);
    doc.setLineWidth(1);
    doc.line(x, y, pageWidth - x, y);

    let qrHeight = 140;
    const qrY = y + 24;
    if (entry.qrDataUrl) {
      const qrFormat = /^data:image\/jpe?g/i.test(entry.qrDataUrl) ? 'JPEG' : 'PNG';
      try {
        const props = doc.getImageProperties(entry.qrDataUrl);
        const ratio = Math.min(140 / props.width, 140 / props.height);
        qrHeight = props.height * ratio;
        doc.addImage(entry.qrDataUrl, qrFormat, x, qrY, props.width * ratio, qrHeight);
        qrDrawn = true;
      } catch (error) {
        /* Si el QR no se puede dibujar, la página sigue con el resto. */
      }
    }

    let textY = qrY + qrHeight + 26;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(51, 51, 51);
    const codeLines = doc.splitTextToSize(entry.code || 'Sin código', maxWidth);
    doc.text(codeLines, x, textY);
    textY += (codeLines.length - 1) * 14 + 22;

    doc.setFontSize(10.5);
    doc.text('Use this QRCode to check-in when you arrive', x, textY);

    textY += 20;
    const hostLines = doc.splitTextToSize('Host : ' + (entry.host || 'Anfitrión') + ',', maxWidth);
    doc.text(hostLines, x, textY);
    textY += (hostLines.length - 1) * 14 + 16;

    if (entry.hostEmail) {
      const emailLines = doc.splitTextToSize(entry.hostEmail, maxWidth);
      doc.text(emailLines, x, textY);
      textY += (emailLines.length - 1) * 14 + 16;
    }

    if (entry.address) {
      let lines = doc.splitTextToSize(entry.address, maxWidth);
      const lineHeight = 14;
      const available = pageHeight - 60 - textY;
      if (lines.length * lineHeight > available) {
        doc.setFontSize(9);
        lines = doc.splitTextToSize(entry.address, maxWidth);
      }
      doc.text(lines, x, textY);
    }

    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text('Página ' + page + ' de ' + total, pageWidth / 2, pageHeight - 24, { align: 'center' });
    return qrDrawn;
  }

  async function generatePdf() {
    const selected = state.files.filter(function (entry) { return entry.selected && entry.status === 'ok'; });
    if (!selected.length) {
      setStatus('Selecciona al menos un correo listo para generar el PDF.', 'warn');
      return;
    }
    if (state.busy) return;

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
        title: 'Invitaciones Splan',
        subject: 'Invitaciones de visitantes',
        creator: 'Portal de Tareas · Sesé'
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
      setStatus('PDF generado con ' + total + ' ' + (total === 1 ? 'página' : 'páginas') + '.' + suffix + ' Mueve los .eml usados a Splan/Procesados.', qrFailures ? 'warn' : 'ok');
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
        state.files.forEach(function (entry) { if (entry.status === 'ok') entry.selected = true; });
        renderList();
      } else if (action === 'select-none') {
        state.files.forEach(function (entry) { entry.selected = false; });
        renderList();
      } else if (action === 'clear') {
        if (!state.files.length) return;
        if (!window.confirm('¿Quitar todos los correos de la lista?')) return;
        state.files = [];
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
    state.seq = 0;
    state.root = null;
  }

  window.SplanTool = { mount: mount, reset: reset };
})();
