/* Adaptadores de extracción. Este archivo es el único que importa las
   dependencias npm y solo se ejecuta en Supabase Edge Functions (Deno).
   Las versiones están fijadas a propósito. */

import { getDocumentProxy } from 'npm:unpdf@3.0.0';
import { unzipSync } from 'npm:fflate@0.8.4';

import { ExtractError } from '../errors.ts';
import {
  MAX_DOCX_XML_BYTES,
  MAX_PDF_IMAGE_BYTES,
  MAX_PDF_PAGES,
  MAX_ZIP_ENTRIES,
  MIME_PDF
} from './constants.ts';
import { docxXmlToBlocks, docxXmlToText, validateZipEntries } from './files.ts';
import type { ZipEntryInfo } from './files.ts';
import { buildDocument, buildPdfPages, documentToPromptText } from './document.ts';
import type { PdfTextItem, ReconstructedDocument } from './document.ts';

// Compact vision verifies the number of pages independently of the AI.
export async function inspectPdfPageCount(bytes: Uint8Array): Promise<number | null> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    const options = { maxImageSize: MAX_PDF_IMAGE_BYTES, verbosity: 0, isEvalSupported: false, stopAtErrors: true };
    pdf = await getDocumentProxy(bytes.slice(), options);
    const pages = Number(pdf.numPages);
    return Number.isInteger(pages) && pages >= 1 && pages <= MAX_PDF_PAGES ? pages : null;
  } catch {
    return null;
  } finally {
    if (pdf) {
      try { await pdf.loadingTask.destroy(); } catch { /* best effort */ }
    }
  }
}

export async function extractPdfDocument(bytes: Uint8Array): Promise<ReconstructedDocument> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;

  try {
    const options = { maxImageSize: MAX_PDF_IMAGE_BYTES, verbosity: 0, isEvalSupported: false };
    pdf = await getDocumentProxy(bytes, options);
  } catch {
    throw new ExtractError('extract_failed');
  }

  try {
    const pages = Number(pdf.numPages);
    if (!Number.isFinite(pages) || pages < 1) throw new ExtractError('extract_failed');
    if (pages > MAX_PDF_PAGES) throw new ExtractError('pdf_too_many_pages');

    const pageData: Array<{ page: number; items: PdfTextItem[] }> = [];
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pageData.push({
        page: pageNumber,
        items: content.items as PdfTextItem[]
      });
    }

    return buildDocument(buildPdfPages(pageData));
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

function readDocxXml(bytes: Uint8Array): string {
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

  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(documentXml);
  } catch {
    throw new ExtractError('extract_failed');
  }
}

export function extractDocxDocument(bytes: Uint8Array): ReconstructedDocument {
  const blocks = docxXmlToBlocks(readDocxXml(bytes));
  if (!blocks.length) throw new ExtractError('extract_failed');

  const pageNumbers = Array.from(new Set(blocks.map((block) => block.page)))
    .sort((left, right) => left - right);
  const pages = pageNumbers.map((number) => ({
    number,
    blocks: blocks.filter((block) => block.page === number)
  }));

  return buildDocument(pages);
}

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  return (await extractPdfDocument(bytes)).text;
}

export function extractDocxText(bytes: Uint8Array): string {
  const text = docxXmlToText(readDocxXml(bytes));
  if (!text) throw new ExtractError('extract_failed');
  return text;
}

export async function extractCvDocument(
  bytes: Uint8Array,
  mimeType: string
): Promise<ReconstructedDocument> {
  if (mimeType === MIME_PDF) return await extractPdfDocument(bytes);
  return extractDocxDocument(bytes);
}

export async function extractCvText(
  bytes: Uint8Array,
  mimeType: string
): Promise<string> {
  const document = await extractCvDocument(bytes, mimeType);
  // Deja que cv-process aplique su umbral mínimo sobre el texto real.
  if (document.text.length < 40) return document.text;
  return documentToPromptText(document);
}
