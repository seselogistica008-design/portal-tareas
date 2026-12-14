import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildRows,
  validateCreateBatch
} from '../../supabase/functions/_shared/cv/validation.ts';
import {
  MAX_FILE_BYTES,
  STORAGE_PATH_RE
} from '../../supabase/functions/_shared/cv/constants.ts';
import { HttpError } from '../../supabase/functions/_shared/errors.ts';

function file(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'cv-ficticio.pdf',
    mimeType: 'application/pdf',
    size: 2048,
    ...overrides
  };
}

function batch(count: number): { files: unknown[] } {
  return { files: Array.from({ length: count }, () => file()) };
}

function isBadRequest(error: unknown): boolean {
  return error instanceof HttpError && error.status === 400 && error.code === 'invalid_request';
}

test('lote de 15 se acepta', () => {
  const files = validateCreateBatch(batch(15));
  assert.equal(files.length, 15);
  assert.equal(files[0].ext, 'pdf');
});

test('lote de 16 se rechaza', () => {
  assert.throws(() => validateCreateBatch(batch(16)), isBadRequest);
});

test('lote vacío se rechaza', () => {
  assert.throws(() => validateCreateBatch({ files: [] }), isBadRequest);
});

test('PDF y DOCX se aceptan', () => {
  const files = validateCreateBatch({
    files: [
      file(),
      file({
        name: 'cv.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      })
    ]
  });
  assert.deepEqual(files.map((item) => item.ext), ['pdf', 'docx']);
});

test('DOC se rechaza', () => {
  assert.throws(
    () => validateCreateBatch({ files: [file({ name: 'cv.doc', mimeType: 'application/msword' })] }),
    isBadRequest
  );
});

test('extensión doble se rechaza', () => {
  assert.throws(
    () => validateCreateBatch({ files: [file({ name: 'cv.pdf.exe' })] }),
    isBadRequest
  );
});

test('MIME que no coincide con la extensión se rechaza', () => {
  assert.throws(
    () => validateCreateBatch({ files: [file({ mimeType: 'application/msword' })] }),
    isBadRequest
  );
});

test('tamaño cero, negativo, decimal o superior a 10 MiB se rechaza', () => {
  for (const size of [0, -1, 1.5, MAX_FILE_BYTES + 1]) {
    assert.throws(() => validateCreateBatch({ files: [file({ size })] }), isBadRequest);
  }
});

test('tamaño máximo exacto se acepta', () => {
  const files = validateCreateBatch({ files: [file({ size: MAX_FILE_BYTES })] });
  assert.equal(files[0].sizeBytes, MAX_FILE_BYTES);
});

test('nombres con ruta, control, .. o terminación rara se rechazan', () => {
  for (const name of [
    '../cv.pdf',
    'carpeta/cv.pdf',
    'carpeta\\cv.pdf',
    'cv\u0000.pdf',
    'cv\u0007.pdf',
    '..pdf',
    'cv.'
  ]) {
    assert.throws(() => validateCreateBatch({ files: [file({ name })] }), isBadRequest);
  }
});

test('buildRows genera id, ruta y estado en el servidor', () => {
  let counter = 0;
  const uuid = () => {
    counter += 1;
    return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
  };

  const files = validateCreateBatch({
    files: [file(), file({ name: 'cv.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })]
  });
  const rows = buildRows(files, 'user-rh-1', uuid);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].uploaded_by, 'user-rh-1');
  assert.equal(rows[0].original_file_name, 'cv-ficticio.pdf');
  assert.match(rows[0].candidate_id, /^00000000-0000-4000-8000-\d{12}$/);
  assert.notEqual(rows[0].candidate_id, rows[0].id);
  assert.match(rows[0].storage_path, STORAGE_PATH_RE);
  assert.ok(rows[0].storage_path.endsWith('.pdf'));
  assert.match(rows[1].storage_path, STORAGE_PATH_RE);
  assert.ok(rows[1].storage_path.endsWith('.docx'));
  assert.notEqual(rows[0].storage_path, rows[1].storage_path);
  assert.notEqual(rows[0].id, rows[1].id);
});

test('buildRows rechaza un generador de UUID inválido', () => {
  const files = validateCreateBatch(batch(1));
  assert.throws(
    () => buildRows(files, 'user-rh-1', () => 'no-es-un-uuid'),
    (error: unknown) => error instanceof HttpError && error.status === 500
  );
});
