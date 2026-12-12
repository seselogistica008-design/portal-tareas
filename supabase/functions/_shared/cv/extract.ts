/* Adaptadores de extracción. Este archivo es el único que importa las
   dependencias npm y solo se ejecuta en Supabase Edge Functions (Deno).
   Las versiones están fijadas a propósito. */

import { extractText, getDocumentProxy } from 'npm:unpdf@3.0.0';
import { unzipSync } from 'npm:fflate@0.8.4';

import { ExtractError } from '../errors.ts';
import {
  MAX_DOCX_XML_BYTES,
  MAX_PDF_IMAGE_BYTES,
  MAX_PDF_PAGES,
  MAX_ZIP_ENTRIES,
  MIME_PDF
} from './constants.ts';
import {
  docxXmlToText,
  validateZipEntries
} from './files.ts';
import type { ZipEntryInfo } from './files.ts';

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;

  try {
    pdf = await getDocumentProxy(bytes, {
      maxImageSize: MAX_PDF_IMAGE_BYTES,
      verbosity: 0,
      isEvalSupported: false
    });
  } catch {
    throw new ExtractError('extract_failed');
  }

  try {
    const pages = Number(pdf.numPages);
    if (!Number.isFinite(pages) || pages < 1) throw new ExtractError('extract_failed');
    if (pages > MAX_PDF_PAGES) throw new ExtractError('pdf_too_many_pages');

    const pageNumbers = Array.from({ length: pages }, (_, index) => index + 1);
    const result = await extractText(pdf, { mergePages: true, pages: pageNumbers });
    const text = Array.isArray(result.text) ? result.text.join('\n') : result.text;
    return typeof text === 'string' ? text : '';
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    throw new ExtractError('extract_failed');
  } finally {
    try {
      await pdf.loadingTask.destroy();
    } catch {
      // Liberar memoria es best-effort.
    }
  }
}

export function extractDocxText(bytes: Uint8Array): string {
  const entries: ZipEntryInfo[] = [];

  try {
    unzipSync(bytes, {
      filter: (file) => {
        entries.push({
          name: file.name,
          compression: file.compression,
          size: file.size,
          originalSize: file.originalSize
        });
        if (entries.length > MAX_ZIP_ENTRIES) throw new ExtractError('invalid_file');
        return false;
      }
    });
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    throw new ExtractError('invalid_file');
  }

  validateZipEntries(entries);

  let documentXml: Uint8Array | undefined;
  try {
    const files = unzipSync(bytes, {
      filter: (file) =>
        file.name === 'word/document.xml' &&
        file.originalSize <= MAX_DOCX_XML_BYTES
    });
    documentXml = files['word/document.xml'];
  } catch {
    throw new ExtractError('extract_failed');
  }

  if (!documentXml) throw new ExtractError('invalid_file');

  let xml: string;
  try {
    xml = new TextDecoder('utf-8', { fatal: false }).decode(documentXml);
  } catch {
    throw new ExtractError('extract_failed');
  }

  const text = docxXmlToText(xml);
  if (!text) throw new ExtractError('extract_failed');
  return text;
}

export async function extractCvText(
  bytes: Uint8Array,
  mimeType: string
): Promise<string> {
  if (mimeType === MIME_PDF) return await extractPdfText(bytes);
  return extractDocxText(bytes);
}
