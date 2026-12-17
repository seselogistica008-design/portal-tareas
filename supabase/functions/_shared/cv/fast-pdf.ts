/* Pilot only: local evidence from simple digital PDFs.
 * Fail closed on layout, unsupported PDF operators or extraction uncertainty.
 * Text layer alone is NOT proof that the visual document contains no other data.
 * The original bytes remain untouched for the existing visual fallback.
 */
import { getDocumentProxy, getResolvedPDFJS } from 'npm:unpdf@3.0.0';
import { MAX_PDF_IMAGE_BYTES, MAX_TEXT_CHARS } from './constants.ts';
import { buildDocument, buildPdfPages, documentToEvidencePromptText } from './document.ts';
import type { DocumentBlock, ExtractedPage, PdfTextItem, ReconstructedDocument } from './document.ts';

export type FastPdfReason =
  | 'eligible' | 'file_size' | 'page_count' | 'visual_content'
  | 'layout_uncertain' | 'text_uncertain' | 'evidence_incomplete' | 'inspection_failed'
  | 'visual_annotations' | 'visual_rotation' | 'visual_graphics' | 'visual_color'
  | 'visual_operator' | 'visual_limit';

export type FastPdfPreparation =
  | { reason: 'eligible'; document: ReconstructedDocument }
  | { reason: Exclude<FastPdfReason, 'eligible'>; document?: never };

const MAX_PILOT_BYTES = 1024 * 1024;
export const MAX_FAST_PDF_PAGES = 4;
const MAX_PILOT_ITEMS = 1800;
const MAX_PILOT_OPERATORS = 20000;

// Known text-only operations and inert stroke settings. Unknown operations,
// painted paths, images, transparency, clipping, optional content and forms
// stay on the visual route. A single dark text color is allowed; meaningful
// differences between text colors still require visual analysis.
const TEXT_OPERATORS = new Set([
  'dependency', 'save', 'restore', 'transform', 'beginText', 'endText',
  'setCharSpacing', 'setWordSpacing', 'setHScale', 'setLeading', 'setFont',
  'setTextRise', 'moveText', 'setLeadingMoveText', 'setTextMatrix', 'nextLine',
  'showText', 'showSpacedText', 'nextLineShowText', 'nextLineSetSpacingShowText',
  'setLineWidth', 'setLineCap', 'setLineJoin', 'setMiterLimit', 'setDash',
  'setStrokeRGBColor', 'setStrokeGray'
]);

type PositionedItem = { item: PdfTextItem; x: number; y: number; width: number; size: number };
type Row = { y: number; items: PositionedItem[] };

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function simpleRows(items: PdfTextItem[], view: number[]): Row[] | null {
  if (!Array.isArray(view) || view.length !== 4 || view.some((n) => !Number.isFinite(n))) return null;
  const [x0, y0, x1, y1] = view;
  if (x1 <= x0 || y1 <= y0) return null;
  const rows: Row[] = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const t = item.transform;
    if (!Array.isArray(t) || t.length !== 6 || t.some((n) => !Number.isFinite(n)) ||
        Math.abs(t[1]) > 0.01 || Math.abs(t[2]) > 0.01 || t[0] <= 0 || t[3] <= 0 ||
        typeof item.width !== 'number' || !Number.isFinite(item.width) || item.width <= 0) return null;
    const [x, y] = t.slice(4);
    const size = t[3], width = item.width;
    // No cropped, rotated, overlapping or extremely small/large text.
    if (size < 6 || size > 48 || x < x0 - 1 || x + width > x1 + 1 || y < y0 || y + size > y1 + 1) return null;
    let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ item, x, y, width, size });
  }
  rows.sort((a, b) => b.y - a.y);
  if (rows.length < 8 || rows.length > 180) return null;
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.items.length; i++) {
      const left = row.items[i - 1], right = row.items[i];
      const gap = right.x - (left.x + left.width);
      if (gap < -1 || gap > Math.max(18, Math.min(left.size, right.size) * 2)) return null;
    }
  }
  // Deliberately restrict to left-aligned body lines; centred headers are
  // permitted only in the first two rows. Columns and aligned tables fail.
  const bodyLefts = rows.slice(2).map((row) => row.items[0].x);
  if (Math.max(...bodyLefts) - Math.min(...bodyLefts) > 28) return null;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1].y - rows[i].y < Math.min(...rows[i].items.map((item) => item.size)) * 0.65) return null;
  }
  return rows;
}

// Only group a two-line typographical header when geometry and the literal
// text both support it. This is a block boundary, not a candidate-name
// inference: the existing evidence validator and the model still decide
// whether it identifies the document's owner. Nothing is generated from a
// filename, and the original bytes remain unchanged.
function joinLeadingHeader(blocks: DocumentBlock[], rows: Row[]): DocumentBlock[] {
  if (blocks.length !== rows.length || blocks.length < 8 ||
      blocks[0].kind !== 'heading' || blocks[1].kind !== 'heading') return blocks;
  const [a, b] = rows;
  const first = blocks[0].text.trim(), second = blocks[1].text.trim();
  if (flat(a.items.map(({ item }) => item.str).join(' ')) !== first ||
      flat(b.items.map(({ item }) => item.str).join(' ')) !== second) return blocks;
  const nameLike = /^[\p{Lu}\p{Lt}][\p{L}\p{M}'’-]*(?: [\p{Lu}\p{Lt}][\p{L}\p{M}'’-]*){0,2}$/u;
  if (!nameLike.test(first) || !nameLike.test(second)) return blocks;
  const combined = first + ' ' + second;
  if (combined.length > 80 || combined.split(' ').length > 5 ||
      /\b(?:curr[ií]culum|curr[ií]culo|vitae|perfil|profesional|experiencia|educaci[oó]n|formaci[oó]n|contacto|ingenier[ií]a|ingeniero|ingeniera|licenciado|licenciada|t[eé]cnico|t[eé]cnica|desarrollador|desarrolladora|director|directora|gerente|administrador|administradora|analista)\b/iu.test(combined)) return blocks;
  const size = a.items[0].size;
  const all = [...a.items, ...b.items];
  if (size < 14 || all.some((item) => Math.abs(item.size - size) > 0.5)) return blocks;
  const bodySizes = rows.slice(2).flatMap((row) => row.items.map((item) => item.size)).sort((x, y) => x - y);
  const body = bodySizes[Math.floor(bodySizes.length / 2)];
  if (!body || size < body * 1.3 || Math.abs(a.items[0].x - b.items[0].x) > 3 ||
      a.y - b.y < size * 0.8 || a.y - b.y > size * 1.6) return blocks;
  return [{ ...blocks[0], text: combined }, ...blocks.slice(2)];
}

// PDF.js delivers RGB as byte triples or hex, depending on its build.
// Refuse unknown encodings and ambiguous colors rather than assume visibility.
function darkColor(name: string, args: unknown): string | null {
  if (!args || typeof args !== 'object' || !('length' in args)) return null;
  const values = args as ArrayLike<unknown>;
  let rgb: number[];
  if (name === 'setFillGray') {
    const gray = values[0];
    if (values.length !== 1 || typeof gray !== 'number' || !Number.isFinite(gray) || gray < 0 || gray > 0.35) return null;
    rgb = Array(3).fill(Math.round(gray * 255));
  } else if (values.length === 1 && typeof values[0] === 'string' && /^#[0-9a-f]{6}$/i.test(values[0])) {
    rgb = [1, 3, 5].map((i) => parseInt((values[0] as string).slice(i, i + 2), 16));
  } else if (values.length === 3) {
    const channels = Array.from(values);
    if (channels.some((v) => typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 255)) return null;
    rgb = channels as number[];
    // A nonzero 0..1 triple could be normalized RGB rather than bytes.
    // Do not accept it without an unambiguous representation.
    if (Math.max(...rgb) > 0 && Math.max(...rgb) <= 1) return null;
  } else return null;
  if (Math.max(...rgb) > 128) return null;
  return rgb.join(',');
}

export async function prepareFastPdf(bytes: Uint8Array): Promise<FastPdfPreparation> {
  if (!bytes.length || bytes.length > MAX_PILOT_BYTES) return { reason: 'file_size' };
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    const { OPS } = await getResolvedPDFJS();
    const names = new Map<number, string>(Object.entries(OPS).map(([name, id]) => [Number(id), name]));
    if (!names.size) return { reason: 'inspection_failed' };
    // PDF.js may take ownership of its input. Always use a separate copy.
    const options = { maxImageSize: MAX_PDF_IMAGE_BYTES, verbosity: 0, isEvalSupported: false, stopAtErrors: true };
    pdf = await getDocumentProxy(bytes.slice(), options);
    if (pdf.numPages < 1 || pdf.numPages > MAX_FAST_PDF_PAGES) return { reason: 'page_count' };
    const pageInputs: Array<{ page: number; items: PdfTextItem[] }> = [];
    const expectedPages: string[] = [];
    let firstRows: Row[] | undefined;
    let itemCount = 0, operatorCount = 0, totalChars = 0;
    let documentColor: string | undefined;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      if (page.rotate !== 0) return { reason: 'visual_rotation' };
      if ((await page.getAnnotations()).length > 0) return { reason: 'visual_annotations' };
      const operators = await page.getOperatorList();
      operatorCount += operators.fnArray.length;
      if (!operators.fnArray.length || operatorCount > MAX_PILOT_OPERATORS) return { reason: 'visual_limit' };
      let textShown = false, color = '0,0,0';
      const colors: string[] = [];
      for (let i = 0; i < operators.fnArray.length; i++) {
        const name = names.get(operators.fnArray[i]);
        const args = operators.argsArray[i];
        if (!name) return { reason: 'visual_operator' };
        if (name === 'save') colors.push(color);
        else if (name === 'restore') {
          const saved = colors.pop();
          if (saved === undefined) return { reason: 'visual_operator' };
          color = saved;
        } else if (name === 'setTextRenderingMode') {
          if (args?.[0] !== 0) return { reason: 'visual_graphics' };
        } else if (name === 'setFillGray' || name === 'setFillRGBColor') {
          const parsed = darkColor(name, args);
          if (!parsed) return { reason: 'visual_color' };
          color = parsed;
        } else if (!TEXT_OPERATORS.has(name)) {
          return { reason: /^(paint|constructPath|stroke|fill|eoFill|close|clip|eoClip|shading|beginGroup|endGroup)/.test(name)
            ? 'visual_graphics' : 'visual_operator' };
        }
        if (name === 'showText' || name === 'showSpacedText' ||
            name === 'nextLineShowText' || name === 'nextLineSetSpacingShowText') {
          textShown = true;
          if (documentColor !== undefined && documentColor !== color) return { reason: 'visual_color' };
          documentColor = color;
        }
      }
      if (colors.length) return { reason: 'visual_operator' };
      if (!textShown) return { reason: 'text_uncertain' };

      const content = await page.getTextContent();
      itemCount += content.items.length;
      if (!content.items.length || itemCount > MAX_PILOT_ITEMS) return { reason: 'text_uncertain' };
      const items = content.items.filter((item) => 'str' in item) as PdfTextItem[];
      const source = items.map((item) => item.str).join(' ');
      totalChars += source.length;
      if (flat(source).length < 160 || totalChars > MAX_TEXT_CHARS ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd\ue000-\uf8ff]/u.test(source)) return { reason: 'text_uncertain' };
      const rows = simpleRows(items, page.view);
      if (!rows) return { reason: 'layout_uncertain' };
      const expected = flat(rows.map((row) => row.items.map(({ item }) => item.str).join(' ')).join(' '));
      if (flat(source) !== expected) return { reason: 'layout_uncertain' };
      if (number === 1) firstRows = rows;
      expectedPages.push(expected);
      pageInputs.push({ page: number, items });
    }
    const pages: ExtractedPage[] = buildPdfPages(pageInputs);
    if (pages.length !== pdf.numPages || !firstRows) return { reason: 'evidence_incomplete' };
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].number !== i + 1 || flat(pages[i].blocks.map((block) => block.text).join(' ')) !== expectedPages[i]) {
        return { reason: 'evidence_incomplete' };
      }
    }
    pages[0].blocks = joinLeadingHeader(pages[0].blocks, firstRows);
    const document = buildDocument(pages);
    if (document.pageCount !== pdf.numPages || document.text.length > MAX_TEXT_CHARS) return { reason: 'evidence_incomplete' };
    // Page-local agreement avoids accepting a missing, reordered or merged page.
    for (let i = 0; i < pages.length; i++) {
      if (flat(document.blocks.filter((block) => block.page === i + 1).map((block) => block.text).join(' ')) !== expectedPages[i]) {
        return { reason: 'evidence_incomplete' };
      }
    }
    const prompt = documentToEvidencePromptText(document);
    for (const block of document.blocks) {
      const reference = '[' + block.id + '|p.' + block.page + ']';
      const occurrences = prompt.split(reference).length - 1;
      // Exact section headings are represented by the section title, not a
      // fact reference. All other source blocks must appear exactly once.
      if (occurrences !== 1 &&
          !(occurrences === 0 && document.sections.some((section) =>
            section.page === block.page && section.title === block.text &&
            !section.blocks.includes(block)))) return { reason: 'evidence_incomplete' };
    }
    return { reason: 'eligible', document };
  } catch {
    // Inspection never logs CV contents or exception text.
    return { reason: 'inspection_failed' };
  } finally {
    if (pdf) {
      try { await pdf.loadingTask.destroy(); } catch { /* best effort */ }
    }
  }
}
