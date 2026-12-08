/* Sección QR a PDF · Solo Recursos Humanos.
   Todo el procesamiento ocurre en el navegador: las imágenes no se suben. */
(function () {
  'use strict';

  const VENDOR = {
    jsqr: 'assets/vendor/jsqr.js',
    jspdf: 'assets/vendor/jspdf.umd.min.js',
    jszip: 'assets/vendor/jszip.min.js',
    tesseract: 'assets/vendor/tesseract/tesseract.min.js'
  };

  const state = {
    root: null,
    notify: null,
    files: [],
    busy: false,
    status: '',
    statusKind: 'info',
    pdfNameMode: 'auto',
    pdfName: '',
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
    const el = state.root && state.root.querySelector('[data-qr-status]');
    if (!el) return;
    if (!state.status) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'qr-status';
      return;
    }
    el.hidden = false;
    el.textContent = state.status;
    el.className = 'qr-status qr-status-' + state.statusKind;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const existing = document.querySelector('script[data-qr-lib="' + src + '"]');
      if (existing) {
        if (existing.dataset.qrLoaded === '1') resolve();
        else {
          existing.addEventListener('load', function () { resolve(); }, { once: true });
          existing.addEventListener('error', function () { reject(new Error('No se pudo cargar ' + src)); }, { once: true });
        }
        return;
      }
      const script = document.createElement('script');
      script.src = absolute(src);
      script.async = true;
      script.dataset.qrLib = src;
      script.addEventListener('load', function () {
        script.dataset.qrLoaded = '1';
        resolve();
      }, { once: true });
      script.addEventListener('error', function () {
        reject(new Error('No se pudo cargar ' + src));
      }, { once: true });
      document.head.appendChild(script);
    });
  }

  function ensureLib(name) {
    if (state.loaded[name]) return Promise.resolve();
    if (state.loading[name]) return state.loading[name];
    state.loading[name] = loadScript(VENDOR[name]).then(function () {
      state.loaded[name] = true;
    });
    return state.loading[name];
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('No se pudo leer ' + file.name)); };
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      const image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('La imagen no es válida.')); };
      image.src = src;
    });
  }

  function cleanName(value) {
    return String(value || '')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function nameFromFile(fileName) {
    const base = cleanName(String(fileName || '').replace(/\.[^.]+$/, ''));
    if (!base) return '';
    if (/^screenshot\b/i.test(base)) return '';
    if (/^captura\b/i.test(base)) return '';
    if (/^(img|image|photo|foto|whatsapp|scan)[\s_-]*\d/i.test(base)) return '';
    return base;
  }

  function cleanOcrName(value) {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .replace(/^[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/, '')
      .replace(/[.,;:]+$/, '')
      .trim();
  }

  function extractName(text) {
    const lines = String(text || '').replace(/\r/g, '\n').split('\n').map(function (line) {
      return line.trim();
    }).filter(Boolean);
    for (const line of lines) {
      const match = line.match(/\b(?:Hi|Hola|H[il1])\s+([^,;]{3,90})/i);
      if (match) {
        const name = cleanOcrName(match[1]);
        if (name && name.split(/\s+/).length >= 2) return name;
      }
    }
    return '';
  }

  async function decodeItem(file) {
    const dataUrl = await fileToDataUrl(file);
    const image = await loadImage(dataUrl);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = context.getImageData(0, 0, canvas.width, canvas.height);
    let code = '';
    if (window.jsQR) {
      const result = window.jsQR(data.data, data.width, data.height);
      code = result ? String(result.data || '') : '';
    }
    return {
      id: 'qr-' + (++state.seq),
      file: file,
      fileName: file.name,
      name: nameFromFile(file.name),
      code: code,
      dataUrl: dataUrl,
      status: code ? 'ready' : 'no-code'
    };
  }

  async function extractZip(file) {
    await ensureLib('jszip');
    if (!window.JSZip) throw new Error('No se pudo cargar el lector de ZIP.');
    const zip = await window.JSZip.loadAsync(file);
    const names = Object.keys(zip.files).filter(function (name) {
      return /\.png$/i.test(name) && !zip.files[name].dir && !/(^|\/)__MACOSX\//.test(name);
    }).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    const files = [];
    for (const name of names) {
      const blob = await zip.files[name].async('blob');
      files.push(new File([blob], name.split('/').pop(), { type: 'image/png' }));
    }
    return files;
  }

  function isPng(file) {
    return file && (file.type === 'image/png' || /\.png$/i.test(file.name || ''));
  }

  async function addFiles(fileList) {
    if (state.busy) return;
    const list = Array.from(fileList || []);
    if (!list.length) return;

    state.busy = true;
    updateControls();
    try {
      await ensureLib('jsqr');
      const collected = [];
      for (const file of list) {
        if (/\.zip$/i.test(file.name || '')) {
          setStatus('Abriendo ' + file.name + '…');
          const extracted = await extractZip(file);
          collected.push.apply(collected, extracted);
        } else if (isPng(file)) {
          collected.push(file);
        }
      }

      if (!collected.length) {
        setStatus('No se encontraron imágenes PNG en la selección.', 'warn');
        return;
      }

      const existing = {};
      state.files.forEach(function (item) {
        existing[item.fileName + '|' + item.file.size] = true;
      });

      let added = 0;
      for (let i = 0; i < collected.length; i++) {
        const file = collected[i];
        const key = file.name + '|' + file.size;
        if (existing[key]) continue;
        existing[key] = true;
        setStatus('Leyendo QR ' + (i + 1) + ' de ' + collected.length + '…');
        try {
          state.files.push(await decodeItem(file));
          added++;
        } catch (error) {
          state.files.push({
            id: 'qr-' + (++state.seq),
            file: file,
            fileName: file.name,
            name: nameFromFile(file.name),
            code: '',
            dataUrl: '',
            status: 'error',
            error: error.message
          });
        }
      }

      setStatus(added
        ? added + ' ' + (added === 1 ? 'imagen agregada' : 'imágenes agregadas') + '.'
        : 'No se agregaron imágenes nuevas.', added ? 'ok' : 'warn');
    } catch (error) {
      setStatus(error.message || 'No se pudieron leer los archivos.', 'error');
    } finally {
      state.busy = false;
      renderList();
      if (state.files.some(function (item) { return !cleanName(item.name) && !!item.dataUrl; })) {
        setTimeout(function () { runOcr(); }, 250);
      }
    }
  }

  function itemMeta(item) {
    if (item.status === 'error') return ['Error', 'error'];
    if (!item.code) return ['Sin QR', 'warn'];
    if (!cleanName(item.name)) return ['Falta nombre', 'warn'];
    return ['Listo', 'ok'];
  }

  function itemHTML(item) {
    const meta = itemMeta(item);
    const missing = !cleanName(item.name);
    const thumb = item.dataUrl
      ? '<img class="qr-thumb" src="' + esc(item.dataUrl) + '" alt="">'
      : '<span class="qr-thumb qr-thumb-error">' + icon('alert', 20) + '</span>';
    return '<article class="card qr-item' + (missing ? ' is-missing' : '') + '" data-qr-id="' + esc(item.id) + '">' +
      thumb +
      '<div class="qr-item-main">' +
        '<label for="qr-name-' + esc(item.id) + '">Nombre completo</label>' +
        '<input id="qr-name-' + esc(item.id) + '" type="text" data-qr-name value="' + esc(item.name) + '" maxlength="120" autocomplete="off"' + (state.busy ? ' disabled' : '') + '>' +
        '<span class="qr-file" title="' + esc(item.fileName) + '">' + esc(item.fileName) + '</span>' +
      '</div>' +
      '<div class="qr-code"><span>Código QR</span><strong>' + esc(item.code || 'No detectado') + '</strong></div>' +
      '<div class="qr-item-side">' +
        '<span class="qr-status-chip ' + meta[1] + '" data-qr-state>' + meta[0] + '</span>' +
        '<button type="button" class="qr-remove" data-qr-action="remove" data-qr-id="' + esc(item.id) + '" title="Quitar imagen" aria-label="Quitar imagen"' + (state.busy ? ' disabled' : '') + '>' + icon('trash', 15) + '</button>' +
      '</div>' +
    '</article>';
  }

  function updateSummary() {
    if (!state.root) return;
    const summary = state.root.querySelector('[data-qr-summary]');
    if (!summary) return;
    const nameCard = state.root.querySelector('[data-qr-name-card]');
    if (!state.files.length) {
      summary.hidden = true;
      if (nameCard) nameCard.hidden = true;
      return;
    }
    const named = state.files.filter(function (item) { return !!cleanName(item.name); }).length;
    const missing = state.files.length - named;
    summary.hidden = false;
    if (nameCard) nameCard.hidden = false;
    const count = summary.querySelector('[data-qr-count]');
    const countLabel = summary.querySelector('[data-qr-count-label]');
    const namedEl = summary.querySelector('[data-qr-named]');
    const missingEl = summary.querySelector('[data-qr-missing]');
    if (count) count.textContent = state.files.length;
    if (countLabel) countLabel.textContent = state.files.length === 1 ? 'imagen' : 'imágenes';
    if (namedEl) namedEl.textContent = named;
    if (missingEl) missingEl.textContent = missing;

    const ocr = summary.querySelector('[data-qr-action="ocr"]');
    if (ocr) {
      ocr.hidden = !state.files.some(function (item) { return !cleanName(item.name) && !!item.dataUrl; });
      ocr.disabled = state.busy;
    }
    const generate = summary.querySelector('[data-qr-action="generate"]');
    if (generate) generate.disabled = state.busy || !state.files.length;
    const clear = summary.querySelector('[data-qr-action="clear"]');
    if (clear) clear.disabled = state.busy || !state.files.length;
  }

  function updateItemState(item) {
    if (!state.root) return;
    const row = state.root.querySelector('[data-qr-id="' + item.id + '"]');
    if (!row) return;
    const meta = itemMeta(item);
    row.classList.toggle('is-missing', !cleanName(item.name));
    const chip = row.querySelector('[data-qr-state]');
    if (chip) {
      chip.textContent = meta[0];
      chip.className = 'qr-status-chip ' + meta[1];
    }
  }

  function syncPdfNameControls() {
    if (!state.root) return;
    const manual = state.pdfNameMode === 'manual';
    const wrap = state.root.querySelector('[data-qr-manual-name]');
    const input = state.root.querySelector('[data-qr-pdf-name]');
    if (wrap) wrap.hidden = !manual;
    if (input) {
      input.disabled = state.busy || !manual;
      if (manual) input.value = state.pdfName;
    }
    state.root.querySelectorAll('[data-qr-name-mode]').forEach(function (radio) {
      radio.disabled = state.busy;
      radio.checked = radio.value === state.pdfNameMode;
    });
  }

  function updateControls() {
    if (!state.root) return;
    const summary = state.root.querySelector('[data-qr-summary]');
    if (summary) {
      summary.querySelectorAll('button[data-qr-action]').forEach(function (button) {
        if (button.dataset.qrAction === 'ocr') return;
        button.disabled = state.busy || !state.files.length;
      });
    }
    state.root.querySelectorAll('[data-qr-action^="pick-"]').forEach(function (button) {
      button.disabled = state.busy;
    });
    state.root.querySelectorAll('[data-qr-name], [data-qr-action="remove"]').forEach(function (control) {
      control.disabled = state.busy;
    });
    syncPdfNameControls();
    updateSummary();
  }

  function renderList() {
    if (!state.root) return;
    const list = state.root.querySelector('[data-qr-list]');
    if (!list) return;
    if (!state.files.length) {
      list.innerHTML = '<div class="qr-empty">' + icon('qr', 22) + '<p>Aún no hay imágenes. Agrega los PNG o un ZIP para empezar.</p></div>';
      updateSummary();
      updateControls();
      return;
    }
    list.innerHTML = state.files.map(itemHTML).join('');
    updateSummary();
    updateControls();
  }

  function template() {
    return '<div class="qr-tool">' +
      '<div class="qr-drop" data-qr-drop>' +
        '<span class="qr-drop-icon">' + icon('qr', 30) + '</span>' +
        '<h2>Arrastra aquí los PNG o el ZIP</h2>' +
        '<p>También puedes seleccionar una carpeta completa. Las imágenes se procesan en tu equipo y no se suben a ningún servidor.</p>' +
        '<div class="qr-drop-actions">' +
          '<button type="button" class="btn btn-primary" data-qr-action="pick-files">' + icon('upload', 16) + ' Seleccionar imágenes</button>' +
          '<button type="button" class="btn btn-ghost" data-qr-action="pick-folder">' + icon('fileText', 16) + ' Seleccionar carpeta</button>' +
          '<button type="button" class="btn btn-ghost" data-qr-action="pick-zip">' + icon('fileText', 16) + ' Seleccionar ZIP</button>' +
        '</div>' +
        '<input type="file" accept="image/png,.png" multiple hidden data-qr-input="files">' +
        '<input type="file" accept="image/png,.png" webkitdirectory directory multiple hidden data-qr-input="folder">' +
        '<input type="file" accept=".zip,application/zip" hidden data-qr-input="zip">' +
      '</div>' +
      '<div class="qr-status" data-qr-status hidden></div>' +
      '<div class="card qr-summary" data-qr-summary hidden>' +
        '<div class="qr-summary-text"><strong data-qr-count>0</strong> <span data-qr-count-label>imágenes</span> · <span data-qr-named>0</span> con nombre · <span data-qr-missing>0</span> sin nombre</div>' +
        '<div class="qr-summary-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-qr-action="ocr">' + icon('sparkles', 16) + ' Leer nombres de capturas</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-qr-action="clear">' + icon('trash', 15) + ' Quitar todo</button>' +
          '<button type="button" class="btn btn-primary" data-qr-action="generate">' + icon('download', 16) + ' Generar PDF</button>' +
        '</div>' +
      '</div>' +
      '<div class="card qr-name-card" data-qr-name-card hidden>' +
        '<div class="qr-name-card-head"><h2>Nombre del PDF</h2></div>' +
        '<div class="qr-name-options">' +
          '<label class="qr-radio"><input type="radio" name="qr-pdf-name-mode" value="auto" data-qr-name-mode' + (state.pdfNameMode === 'auto' ? ' checked' : '') + '><span>Generar nombre en automático</span></label>' +
          '<label class="qr-radio"><input type="radio" name="qr-pdf-name-mode" value="manual" data-qr-name-mode' + (state.pdfNameMode === 'manual' ? ' checked' : '') + '><span>Otro - Escribir nombre manualmente</span></label>' +
        '</div>' +
        '<div class="field qr-manual-name" data-qr-manual-name' + (state.pdfNameMode === 'manual' ? '' : ' hidden') + '>' +
          '<label for="qr-pdf-name">Nombre del PDF</label>' +
          '<input id="qr-pdf-name" type="text" data-qr-pdf-name value="' + esc(state.pdfName) + '" maxlength="120" autocomplete="off"' + (state.pdfNameMode === 'manual' ? '' : ' disabled') + '>' +
        '</div>' +
      '</div>' +
      '<div class="qr-list" data-qr-list></div>' +
    '</div>';
  }

  async function ocrCanvas(item) {
    const image = await loadImage(item.dataUrl);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const cropTop = Math.round(height * 0.09);
    const cropHeight = Math.max(70, Math.round(height * 0.20));
    const visibleHeight = Math.min(cropHeight, height - cropTop);
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(visibleHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, cropTop, width, visibleHeight, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function runOcr() {
    const candidates = state.files.filter(function (item) {
      return !!item.dataUrl && !cleanName(item.name);
    });
    if (!candidates.length) {
      setStatus('No hay capturas sin nombre.', 'warn');
      return;
    }
    if (state.busy) return;

    state.busy = true;
    updateControls();
    let worker = null;
    let recognized = 0;
    try {
      await ensureLib('tesseract');
      if (!window.Tesseract) throw new Error('No se pudo cargar Tesseract.');
      const base = absolute('assets/vendor/tesseract/');
      const logger = function (message) {
        if (message && message.status && message.status !== 'recognizing text') {
          setStatus('OCR: ' + message.status + (message.progress ? ' (' + Math.round(message.progress * 100) + '%)' : ''));
        }
      };
      setStatus('Cargando OCR…');
      try {
        worker = await window.Tesseract.createWorker('spa', 1, {
          workerPath: base + 'worker.min.js',
          corePath: base + 'tesseract-core-simd-lstm.wasm.js',
          langPath: base,
          gzip: true,
          logger: logger
        });
      } catch (localError) {
        /* Si el navegador no soporta el núcleo local, se intenta el CDN
           mientras haya conexión. Las imágenes siguen procesándose aquí. */
        worker = await window.Tesseract.createWorker('spa', 1, { logger: logger });
      }
      await worker.setParameters({ tessedit_pageseg_mode: '6' });

      for (let i = 0; i < candidates.length; i++) {
        const item = candidates[i];
        if (!item.dataUrl || cleanName(item.name)) continue;
        setStatus('Leyendo nombre ' + (i + 1) + ' de ' + candidates.length + '…');
        try {
          const crop = await ocrCanvas(item);
          let result = await worker.recognize(crop);
          let name = extractName(result && result.data ? result.data.text : '');
          if (!name) {
            result = await worker.recognize(item.dataUrl);
            name = extractName(result && result.data ? result.data.text : '');
          }
          if (name) {
            item.name = name;
            recognized++;
            const input = state.root.querySelector('[data-qr-id="' + item.id + '"] [data-qr-name]');
            if (input) input.value = name;
            updateItemState(item);
            updateSummary();
          }
        } catch (error) {
          /* Se deja en blanco para que se pueda escribir a mano. */
        }
      }
      if (recognized) {
        setStatus('Nombres leídos: ' + recognized + ' de ' + candidates.length + '. Revisa y corrige si hace falta.', 'ok');
      } else {
        setStatus('No se pudo leer ningún nombre. Escribe los nombres a mano.', 'warn');
      }
    } catch (error) {
      setStatus('No se pudo usar el OCR. Puedes escribir los nombres a mano.', 'error');
    } finally {
      if (worker) {
        try { await worker.terminate(); } catch (error) { /* sin acción */ }
      }
      state.busy = false;
      updateControls();
      updateSummary();
    }
  }

  function dateStamp() {
    const now = new Date();
    const pad = function (value) { return String(value).padStart(2, '0'); };
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + '_' + pad(now.getHours()) + pad(now.getMinutes());
  }

  async function generatePdf() {
    if (!state.files.length) {
      setStatus('Agrega imágenes primero.', 'warn');
      return;
    }
    const missing = state.files.filter(function (item) { return !cleanName(item.name); });
    if (missing.length) {
      setStatus('Faltan ' + missing.length + ' ' + (missing.length === 1 ? 'nombre' : 'nombres') + '. Edítalos antes de generar el PDF.', 'error');
      const first = state.root.querySelector('[data-qr-id="' + missing[0].id + '"] [data-qr-name]');
      if (first) first.focus();
      return;
    }

    let filename = 'Codigos_QR_' + dateStamp() + '.pdf';
    let documentTitle = 'Códigos QR · Sesé';
    if (state.pdfNameMode === 'manual') {
      const custom = String(state.pdfName || '')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\.pdf$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!custom) {
        setStatus('Escribe el nombre que quieres para el PDF.', 'warn');
        const input = state.root.querySelector('[data-qr-pdf-name]');
        if (input) input.focus();
        return;
      }
      filename = custom + '.pdf';
      documentTitle = custom;
    }

    if (state.busy) return;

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
        /* Si el navegador no permite el diálogo, se usa la descarga normal. */
        fileHandle = null;
      }
    }

    state.busy = true;
    updateControls();
    try {
      await ensureLib('jspdf');
      const JsPDF = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
      if (!JsPDF) throw new Error('No se pudo cargar el generador de PDF.');

      const items = state.files.slice().sort(function (a, b) {
        return cleanName(a.name).localeCompare(cleanName(b.name), 'es', { sensitivity: 'base' });
      });
      const photos = [];
      for (const item of items) {
        setStatus('Preparando ' + (photos.length + 1) + ' de ' + items.length + '…');
        photos.push({ item: item, image: await loadImage(item.dataUrl) });
      }

      const doc = new JsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: true });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 42;
      const total = photos.length;

      for (let i = 0; i < total; i++) {
        if (i > 0) doc.addPage('letter', 'portrait');
        const item = photos[i].item;
        const image = photos[i].image;

        doc.setDrawColor(0, 102, 249);
        doc.setLineWidth(1.2);
        doc.line(margin, 54, pageWidth - margin, 54);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(0, 102, 249);
        doc.text('HERRAMIENTA DE CÓDIGOS QR · SESÉ', margin, 42);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text('Página ' + (i + 1) + ' de ' + total, pageWidth - margin, 42, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(30, 30, 30);
        doc.text(doc.splitTextToSize(cleanName(item.name).toUpperCase(), pageWidth - margin * 2), margin, 76);

        const nameHeight = doc.splitTextToSize(cleanName(item.name).toUpperCase(), pageWidth - margin * 2).length * 18;
        const imageTop = 76 + nameHeight + 12;
        const imageBottom = pageHeight - 48;
        const maxWidth = pageWidth - margin * 2;
        const maxHeight = imageBottom - imageTop;
        const ratio = Math.min(maxWidth / (image.naturalWidth || image.width), maxHeight / (image.naturalHeight || image.height));
        const width = (image.naturalWidth || image.width) * ratio;
        const height = (image.naturalHeight || image.height) * ratio;
        const x = margin + (maxWidth - width) / 2;
        const y = imageTop + Math.max(0, (maxHeight - height) / 2);

        doc.addImage(item.dataUrl, 'PNG', x, y, width, height, undefined, 'FAST');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text('Código QR: ' + (item.code || 'No detectado'), margin, pageHeight - 26);

        if (i > 0 && i % 8 === 0) {
          setStatus('Generando página ' + (i + 1) + ' de ' + total + '…');
          await new Promise(function (resolve) { setTimeout(resolve, 0); });
        }
      }

      doc.setProperties({
        title: documentTitle,
        subject: 'Invitaciones QR',
        creator: 'Herramienta de Códigos QR · Sesé'
      });

      const blob = doc.output('blob');
      if (fileHandle) {
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        setStatus('PDF guardado con ' + total + ' ' + (total === 1 ? 'página' : 'páginas') + '.', 'ok');
      } else {
        doc.save(filename);
        setStatus('PDF generado con ' + total + ' ' + (total === 1 ? 'página' : 'páginas') + '.', 'ok');
      }
    } catch (error) {
      setStatus(error.message || 'No se pudo generar el PDF.', 'error');
    } finally {
      state.busy = false;
      updateControls();
    }
  }

  function removeItem(id) {
    state.files = state.files.filter(function (item) { return item.id !== id; });
    renderList();
  }

  function bindEvents() {
    const root = state.root;
    if (!root) return;

    root.addEventListener('click', function (event) {
      const action = event.target.closest('[data-qr-action]');
      if (!action || !root.contains(action)) return;
      const name = action.dataset.qrAction;
      if (name === 'pick-files') root.querySelector('[data-qr-input="files"]').click();
      else if (name === 'pick-folder') root.querySelector('[data-qr-input="folder"]').click();
      else if (name === 'pick-zip') root.querySelector('[data-qr-input="zip"]').click();
      else if (name === 'ocr') runOcr();
      else if (name === 'generate') generatePdf();
      else if (name === 'clear') {
        if (!state.files.length) return;
        if (!window.confirm('¿Quitar todas las imágenes de la lista?')) return;
        state.files = [];
        renderList();
      } else if (name === 'remove') {
        removeItem(action.dataset.qrId);
      }
    });

    root.addEventListener('change', function (event) {
      const input = event.target.closest('[data-qr-input]');
      if (input) {
        const files = input.files;
        input.value = '';
        addFiles(files);
        return;
      }
      const nameInput = event.target.closest('[data-qr-name]');
      if (nameInput) {
        const row = nameInput.closest('[data-qr-id]');
        const item = state.files.find(function (entry) { return entry.id === (row && row.dataset.qrId); });
        if (item) {
          nameInput.value = nameInput.value.trim();
          item.name = nameInput.value;
          updateItemState(item);
          updateSummary();
        }
        return;
      }
      const modeRadio = event.target.closest('[data-qr-name-mode]');
      if (modeRadio) {
        state.pdfNameMode = modeRadio.value === 'manual' ? 'manual' : 'auto';
        syncPdfNameControls();
        if (state.pdfNameMode === 'manual') {
          const input = root.querySelector('[data-qr-pdf-name]');
          if (input) input.focus();
        }
      }
    });

    root.addEventListener('input', function (event) {
      const input = event.target.closest('[data-qr-name]');
      if (input) {
        const row = input.closest('[data-qr-id]');
        const item = state.files.find(function (entry) { return entry.id === (row && row.dataset.qrId); });
        if (!item) return;
        item.name = input.value;
        updateItemState(item);
        updateSummary();
        return;
      }
      const pdfName = event.target.closest('[data-qr-pdf-name]');
      if (pdfName) state.pdfName = pdfName.value;
    });

    const drop = root.querySelector('[data-qr-drop]');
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

  function mount(root, options) {
    if (!root) return;
    state.root = root;
    state.notify = options && options.notify;
    root.innerHTML = template();
    bindEvents();
    renderList();
    if (state.status) setStatus(state.status, state.statusKind);
  }

  window.QRTool = { mount: mount };
})();
