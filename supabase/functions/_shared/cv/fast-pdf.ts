/* Pilot only: local evidence from simple digital PDFs.
 * Fail closed on layout, unsupported PDF operators or extraction uncertainty.
 * Text layer alone is NOT proof that the visual document contains no other data.
 * The original bytes remain untouched for the existing visual fallback.
 */
import { getDocumentProxy, getResolvedPDFJS } from 'npm:unpdf@3.0.0';
import { MAX_PDF_IMAGE_BYTES, MAX_TEXT_CHARS } from './constants.ts';
import { buildDocument, buildPdfPages, documentToEvidencePromptText } from './document.ts';
import type { DocumentBlock, PdfTextItem, ReconstructedDocument } from './document.ts';

export type FastPdfReason =
  | 'eligible' | 'file_size' | 'page_count' | 'visual_content'
  | 'layout_uncertain' | 'text_uncertain' | 'evidence_incomplete' | 'inspection_failed';

export type FastPdfPreparation =
  | { reason: 'eligible'; document: ReconstructedDocument }
  | { reason: Exclude<FastPdfReason, 'eligible'>; document?: never };

const MAX_PILOT_BYTES = 1024 * 1024;
const MAX_PILOT_ITEMS = 1800;
const MAX_PILOT_OPERATORS = 20000;

// Known text-only operations. Unknown operations, paths, images, transparency,
// clipping, optional content, forms and non-black text stay on the visual route.
const TEXT_OPERATORS = new Set([
  'dependency', 'save', 'restore', 'transform', 'beginText', 'endText',
  'setCharSpacing', 'setWordSpacing', 'setHScale', 'setLeading', 'setFont',
  'setTextRise', 'moveText', 'setLeadingMoveText', 'setTextMatrix', 'nextLine',
  'showText', 'showSpacedText', 'nextLineShowText', 'nextLineSetSpacingShowText'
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

export async function prepareFastPdf(bytes: Uint8Array): Promise<FastPdfPreparation> {
  if (!bytes.length || bytes.length > MAX_PILOT_BYTES) return { reason: 'file_size' };
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    const { OPS } = await getResolvedPDFJS();
    const names = new Map<number, string>(Object.entries(OPS).map(([name, id]) => [Number(id), name]));
    if (!names.size) return { reason: 'inspection_failed' };
    // PDF.js may take ownership of its input. Always use a separate copy.
    pdf = await getDocumentProxy(bytes.slice(), {
      maxImageSize: MAX_PDF_IMAGE_BYTES,
      verbosity: 0,
      isEvalSupported: false,
      stopAtErrors: true
    });
    if (pdf.numPages !== 1) return { reason: 'page_count' };
    const page = await pdf.getPage(1);
    if (page.rotate !== 0 || (await page.getAnnotations()).length > 0) return { reason: 'visual_content' };
    const operators = await page.getOperatorList();
    if (!operators.fnArray.length || operators.fnArray.length > MAX_PILOT_OPERATORS) return { reason: 'visual_content' };
    let textShown = false;
    for (let i = 0; i < operators.fnArray.length; i++) {
      const name = names.get(operators.fnArray[i]);
      const args = operators.argsArray[i];
      if (!name) return { reason: 'visual_content' };
      if (name === 'setTextRenderingMode') {
        if (args?.[0] !== 0) return { reason: 'visual_content' };
      } else if (name === 'setFillGray') {
        if (args?.[0] !== 0) return { reason: 'visual_content' };
      } else if (name === 'setFillRGBColor') {
        const color = args?.[0];
        const black = color === '#000000' ||
          (args?.length === 3 && args[0] === 0 && args[1] === 0 && args[2] === 0);
        if (!black) return { reason: 'visual_content' };
      } else if (!TEXT_OPERATORS.has(name)) return { reason: 'visual_content' };
      if (name === 'showText' || name === 'showSpacedText' ||
          name === 'nextLineShowText' || name === 'nextLineSetSpacingShowText') textShown = true;
    }
    if (!textShown) return { reason: 'text_uncertain' };

    const content = await page.getTextContent();
    if (!content.items.length || content.items.length > MAX_PILOT_ITEMS) return { reason: 'text_uncertain' };
    const items = content.items.filter((item) => 'str' in item) as PdfTextItem[];
    const source = items.map((item) => item.str).join(' ');
    if (flat(source).length < 160 || source.length > MAX_TEXT_CHARS ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd\ue000-\uf8ff]/u.test(source)) return { reason: 'text_uncertain' };
    const rows = simpleRows(items, page.view);
    if (!rows) return { reason: 'layout_uncertain' };

    const expected = flat(rows.map((row) => row.items.map(({ item }) => item.str).join(' ')).join(' '));
    // Reject order disagreement rather than silently reorganizing the CV.
    if (flat(source) !== expected) return { reason: 'layout_uncertain' };
    const pages = buildPdfPages([{ page: 1, items }]);
    if (pages.length !== 1) return { reason: 'evidence_incomplete' };
    // Verify reconstruction before grouping. The same literal text and
    // reading order must still be present after grouping the header.
    if (flat(pages[0].blocks.map((block) => block.text).join(' ')) !== expected) return { reason: 'evidence_incomplete' };
    pages[0].blocks = joinLeadingHeader(pages[0].blocks, rows);
    const document = buildDocument(pages);
    if (flat(document.blocks.map((block) => block.text).join(' ')) !== expected) return { reason: 'evidence_incomplete' };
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
