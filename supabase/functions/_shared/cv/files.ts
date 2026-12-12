/* Comprobaciones de bytes y texto que no dependen de Deno ni de librerías
   externas. Se prueban con Node y se reutilizan en las Edge Functions. */

import { ExtractError } from '../errors.ts';
import {
  MAX_DOCX_XML_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_TOTAL_BYTES,
  MIME_DOCX,
  MIME_PDF,
  UUID_RE
} from './constants.ts';
import type { DocumentBlock } from './document.ts';

export type FileKind = 'pdf' | 'docx' | 'unknown';

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP_SIGNATURE = [0x50, 0x4b]; // PK

function matchesAt(bytes: Uint8Array, offset: number, signature: number[]): boolean {
  if (offset + signature.length > bytes.length) return false;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) return false;
  }
  return true;
}

export function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length - PDF_SIGNATURE.length, 1024);
  for (let offset = 0; offset <= limit; offset += 1) {
    if (matchesAt(bytes, offset, PDF_SIGNATURE)) return true;
  }
  return false;
}

export function hasZipHeader(bytes: Uint8Array): boolean {
  if (!matchesAt(bytes, 0, ZIP_SIGNATURE)) return false;
  // 03 04 = archivo normal, 05 06 = ZIP vacío.
  return (bytes[2] === 0x03 && bytes[3] === 0x04) ||
    (bytes[2] === 0x05 && bytes[3] === 0x06);
}

export function detectKind(bytes: Uint8Array): FileKind {
  if (hasPdfHeader(bytes)) return 'pdf';
  if (hasZipHeader(bytes)) return 'docx';
  return 'unknown';
}

export function assertKindForMime(bytes: Uint8Array, mimeType: string): FileKind {
  const kind = detectKind(bytes);
  if (mimeType === MIME_PDF && kind !== 'pdf') {
    throw new ExtractError('invalid_file');
  }
  if (mimeType === MIME_DOCX && kind !== 'docx') {
    throw new ExtractError('invalid_file');
  }
  if (kind === 'unknown') throw new ExtractError('invalid_file');
  return kind;
}

export interface ZipEntryInfo {
  name: string;
  compression: number;
  size: number;
  originalSize: number;
}

export function validateZipEntries(entries: ZipEntryInfo[]): void {
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new ExtractError('invalid_file');
  }

  let total = 0;
  let hasDocument = false;

  for (const entry of entries) {
    if (entry.compression !== 0 && entry.compression !== 8) {
      throw new ExtractError('invalid_file');
    }
    if (!Number.isFinite(entry.originalSize) || entry.originalSize < 0) {
      throw new ExtractError('invalid_file');
    }

    total += entry.originalSize;
    if (total > MAX_ZIP_TOTAL_BYTES) {
      throw new ExtractError('invalid_file');
    }

    if (entry.name === 'word/document.xml') {
      hasDocument = true;
      if (entry.originalSize > MAX_DOCX_XML_BYTES) {
        throw new ExtractError('invalid_file');
      }
    }
  }

  if (!hasDocument) throw new ExtractError('invalid_file');
}

export function assertUuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new ExtractError('invalid_file');
  }
  return value;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#([0-9]+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function normalizeText(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/** Extrae solo los runs de texto de word/document.xml: ignora texto eliminado,
 *  comentarios y propiedades. Los saltos de párrafo se conservan. */
export function docxXmlToText(xml: string): string {
  const token =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<\/w:p>/g;

  let output = '';
  let match: RegExpExecArray | null;

  while ((match = token.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      output += decodeXmlEntities(match[1]);
    } else if (match[0].startsWith('<w:tab')) {
      output += '\t';
    } else if (match[0].startsWith('<w:br')) {
      output += '\n';
    } else {
      output += '\n';
    }
  }

  return normalizeText(output);
}

function listItemText(value: string): string {
  return value
    .replace(/^[•·▪◦*\-–—]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .trim();
}

function hasPageBreakBefore(fragment: string): boolean {
  const token = /<w:pageBreakBefore\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = token.exec(fragment)) !== null) {
    const attrs = match[1] || '';
    if (/\bw:val\s*=\s*["'](?:0|false|off)["']/i.test(attrs)) continue;
    const preceding = fragment.slice(0, match.index);
    const open = preceding.lastIndexOf('<w:pPrChange');
    const close = preceding.lastIndexOf('</w:pPrChange>');
    if (open > close) continue;
    return true;
  }
  return false;
}

/** Posición de los saltos dentro de un fragmento: antes del primer texto,
 *  entre textos o después del último. Así un marcador de continuación no se
 *  cuenta dos veces con el `pageBreakBefore` del párrafo siguiente. */
function pageBreakInfo(fragment: string): { start: boolean; middle: boolean; end: boolean } {
  const textToken = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/gi;
  let firstText = -1;
  let lastTextEnd = -1;
  let textMatch: RegExpExecArray | null;
  while ((textMatch = textToken.exec(fragment)) !== null) {
    if (firstText < 0) firstText = textMatch.index;
    lastTextEnd = textMatch.index + textMatch[0].length;
  }

  const breakToken = /<w:lastRenderedPageBreak\b[^>]*\/>|<w:br\b[^>]*w:type\s*=\s*["']page["'][^>]*\/>/gi;
  let start = false;
  let middle = false;
  let end = false;
  let breakMatch: RegExpExecArray | null;
  while ((breakMatch = breakToken.exec(fragment)) !== null) {
    if (firstText < 0 || breakMatch.index < firstText) start = true;
    else if (breakMatch.index >= lastTextEnd) end = true;
    else middle = true;
  }
  return { start, middle, end };
}

/** Extrae párrafos, listas y tablas de word/document.xml conservando el orden.
 *  No intenta reconstruir columnas ni estilos complejos. */
export function docxXmlToBlocks(xml: string): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  const token = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;
  let page = 1;
  let seenFragment = false;
  let pendingPageStart = false;
  let match: RegExpExecArray | null;

  while ((match = token.exec(xml)) !== null) {
    const fragment = match[0];
    const isTable = fragment.startsWith('<w:tbl');
    const info = pageBreakInfo(fragment);
    const explicitBreak = /<w:br\b[^>]*w:type\s*=\s*["']page["']/i.test(fragment);
    // `pageBreakBefore` se ignora en el primer fragmento (Word no crea una
    // página vacía); un salto explícito al inicio sí puede abrirla.
    const startsPage = (seenFragment && !isTable && hasPageBreakBefore(fragment)) ||
      (info.start && (seenFragment || explicitBreak));
    if (startsPage && !pendingPageStart) {
      page += 1;
      pendingPageStart = true;
    }

    const beforeCount = blocks.length;
    if (isTable) {
      const rows: string[][] = [];
      const rowToken = /<w:tr\b[\s\S]*?<\/w:tr>/g;
      let rowMatch: RegExpExecArray | null;

      while ((rowMatch = rowToken.exec(fragment)) !== null) {
        const cells: string[] = [];
        const cellToken = /<w:tc\b[\s\S]*?<\/w:tc>/g;
        let cellMatch: RegExpExecArray | null;

        while ((cellMatch = cellToken.exec(rowMatch[0])) !== null) {
          cells.push(docxXmlToText(cellMatch[0]));
        }
        if (cells.some(Boolean)) rows.push(cells);
      }

      if (rows.length) {
        blocks.push({
          kind: 'table',
          text: rows.map((row) => row.join(' | ')).join('\n'),
          page,
          rows
        });
      }
    } else {
      const text = docxXmlToText(fragment);
      if (text) {
        const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/i.exec(fragment);
        const styleName = style ? style[1].toLowerCase() : '';
        const heading = /^(heading|t[ií]?tulo|titulo|title|subtitle)/i.test(styleName);
        const list = /<w:numPr\b/i.test(fragment) ||
          /^[•·▪◦*\-–—]\s+/.test(text) ||
          /^\d+[.)]\s+/.test(text);

        blocks.push({
          kind: heading ? 'heading' : list ? 'list' : 'paragraph',
          text,
          page,
          ...(list ? { items: [listItemText(text)] } : {})
        });
      }
    }

    if (blocks.length > beforeCount) pendingPageStart = false;

    if (info.middle || info.end) {
      page += 1;
      pendingPageStart = true;
    }
    seenFragment = true;
  }

  return blocks;
}
