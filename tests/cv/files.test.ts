import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  assertKindForMime,
  assertUuid,
  detectKind,
  docxXmlToText,
  hasPdfHeader,
  hasZipHeader,
  normalizeText,
  validateZipEntries
} from '../../supabase/functions/_shared/cv/files.ts';
import type { ZipEntryInfo } from '../../supabase/functions/_shared/cv/files.ts';
import { ExtractError } from '../../supabase/functions/_shared/errors.ts';
import { docxHeader, pdfBytes } from './helpers.ts';

function isInvalidFile(error: unknown): boolean {
  return error instanceof ExtractError && error.code === 'invalid_file';
}

test('PDF: firma al inicio y dentro de los primeros 1024 bytes', () => {
  assert.equal(hasPdfHeader(pdfBytes()), true);

  const prefixed = new Uint8Array(1100);
  prefixed.set(new TextEncoder().encode('%PDF-1.7'), 1000);
  assert.equal(hasPdfHeader(prefixed), true);
});

test('PDF falsificado: texto plano con MIME PDF se rechaza', () => {
  const fake = new TextEncoder().encode('esto no es un pdf');
  assert.equal(detectKind(fake), 'unknown');
  assert.throws(() => assertKindForMime(fake, 'application/pdf'), isInvalidFile);
});

test('DOCX: cabecera ZIP válida y cabecera corrupta rechazada', () => {
  assert.equal(hasZipHeader(docxHeader()), true);
  assert.equal(detectKind(docxHeader()), 'docx');

  const corrupt = new Uint8Array([0x50, 0x4b, 0x01, 0x02]);
  assert.equal(hasZipHeader(corrupt), false);
});

test('MIME DOCX con bytes PDF se rechaza', () => {
  assert.throws(
    () => assertKindForMime(pdfBytes(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    isInvalidFile
  );
});

test('docxXmlToText extrae runs, entidades, tabuladores y párrafos', () => {
  const xml = [
    '<w:document><w:body>',
    '<w:p><w:r><w:t>Hola &amp; bienvenidos</w:t></w:r></w:p>',
    '<w:p><w:r><w:t xml:space="preserve">Segunda </w:t></w:r><w:r><w:tab/><w:t>línea</w:t></w:r></w:p>',
    '<w:p><w:r><w:br/><w:t>Con salto</w:t></w:r></w:p>',
    '<w:p><w:del><w:r><w:delText>Texto eliminado</w:delText></w:r></w:del></w:p>',
    '</w:body></w:document>'
  ].join('');

  const text = docxXmlToText(xml);
  assert.ok(text.includes('Hola & bienvenidos'));
  assert.ok(text.includes('Segunda'));
  assert.ok(text.includes('línea'));
  assert.ok(text.includes('Con salto'));
  assert.ok(!text.includes('Texto eliminado'));
  assert.ok(text.includes('\t'));
});

test('normalizeText quita controles y colapsa espacios', () => {
  const text = normalizeText('  Uno\r\nDos\tTres\u0000\u0007\n\n\n\nCuatro  ');
  assert.equal(text, 'Uno\nDos\tTres\n\nCuatro');
});

test('validateZipEntries acepta un DOCX normal', () => {
  const entries: ZipEntryInfo[] = [
    { name: '[Content_Types].xml', compression: 8, size: 200, originalSize: 400 },
    { name: 'word/document.xml', compression: 8, size: 800, originalSize: 2000 }
  ];
  assert.doesNotThrow(() => validateZipEntries(entries));
});

test('validateZipEntries rechaza ZIP sin word/document.xml', () => {
  assert.throws(
    () => validateZipEntries([
      { name: 'word/otro.xml', compression: 8, size: 100, originalSize: 200 }
    ]),
    isInvalidFile
  );
});

test('validateZipEntries rechaza compresión no soportada', () => {
  assert.throws(
    () => validateZipEntries([
      { name: 'word/document.xml', compression: 14, size: 100, originalSize: 200 }
    ]),
    isInvalidFile
  );
});

test('validateZipEntries rechaza exceso de entradas', () => {
  const entries: ZipEntryInfo[] = Array.from({ length: 513 }, (_, index) => ({
    name: `word/part${index}.xml`,
    compression: 8,
    size: 1,
    originalSize: 1
  }));
  assert.throws(() => validateZipEntries(entries), isInvalidFile);
});

test('validateZipEntries rechaza una entrada que expande demasiado', () => {
  assert.throws(
    () => validateZipEntries([
      { name: 'word/document.xml', compression: 8, size: 100, originalSize: 6 * 1024 * 1024 }
    ]),
    isInvalidFile
  );
});

test('validateZipEntries rechaza el total descomprimido excesivo', () => {
  const entries: ZipEntryInfo[] = Array.from({ length: 5 }, (_, index) => ({
    name: `word/part${index}.xml`,
    compression: 8,
    size: 100,
    originalSize: 5 * 1024 * 1024
  }));
  assert.throws(() => validateZipEntries(entries), isInvalidFile);
});

test('assertUuid acepta UUID y rechaza rutas o ids inventados', () => {
  assert.equal(
    assertUuid('a0a0a0a0-0001-4001-8001-000000000001'),
    'a0a0a0a0-0001-4001-8001-000000000001'
  );
  assert.throws(() => assertUuid('../etc/passwd'), isInvalidFile);
  assert.throws(() => assertUuid('a0a0a0a0'), isInvalidFile);
});
