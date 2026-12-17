/* Corroborate a model-proposed split name against the original PDF text
 * layer and its first-page header geometry. This never infers a name or
 * creates a fact. If there is any doubt, existing validation still applies.
 */
import { getDocumentProxy } from 'npm:unpdf@3.0.0';
import { MAX_PDF_IMAGE_BYTES } from './constants.ts';
import type { PdfTextItem, ReconstructedDocument, VerifiedSplitIdentity } from './document.ts';

const MAX_HEADER_PDF_BYTES = 2 * 1024 * 1024;
const MAX_HEADER_ITEMS = 3000;
type Run = { text: string; x: number; y: number; width: number; size: number };
type Row = { y: number; runs: Run[] };

function flat(text: string): string { return text.normalize('NFC').replace(/\s+/g, ' ').trim(); }
function canonical(text: string): string { return flat(text).toLocaleLowerCase('es'); }
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nameLike(text: string): boolean {
  return /^[\p{Lu}\p{Lt}][\p{L}\p{M}'’-]*(?: [\p{Lu}\p{Lt}][\p{L}\p{M}'’-]*){0,4}$/u.test(text) &&
    !/\b(?:curr[ií]culum|curr[ií]culo|vitae|perfil|profesional|profile|resume|experiencia|experience|educaci[oó]n|education|formaci[oó]n|contacto|contact|ingenier[ií]a|ingeniero|ingeniera|licenciado|licenciada|t[eé]cnico|t[eé]cnica|desarrollador|desarrolladora|director|directora|gerente|administrador|administradora|analista|engineer|developer|manager|assistant|analyst|designer|software|marketing|sales|consultant)\b/iu.test(text);
}

function proposedPair(response: unknown, document: ReconstructedDocument): {
  first: string; second: string; proof: VerifiedSplitIdentity;
} | null {
  if (!record(response) || !Array.isArray(response.facts)) return null;
  const names = response.facts.filter((fact) => record(fact) &&
    fact.category === 'identity' && fact.field === 'full_name');
  // Do not resolve competing identities, even when only one would pass
  // the downstream validator.
  if (!names.length || names.some((fact) => typeof fact.value !== 'string')) return null;
  const values = new Set(names.map((fact) => canonical(fact.value as string)));
  if (values.size !== 1) return null;
  const candidates: Array<{ first: string; second: string; proof: VerifiedSplitIdentity }> = [];
  for (const fact of names) {
    if (fact.status !== 'explicit' || fact.unit_id !== null ||
        !Array.isArray(fact.block_ids) || fact.block_ids.length !== 2 ||
        fact.block_ids.some((id) => typeof id !== 'string')) continue;
    const ids = fact.block_ids as string[];
    const index = document.blocks.findIndex((block) => block.id === ids[0]);
    const a = document.blocks[index], b = document.blocks[index + 1];
    if (index < 0 || !a?.id || !b?.id || b.id !== ids[1] || a.page !== 1 || b.page !== 1 ||
        !['heading', 'paragraph'].includes(a.kind) || !['heading', 'paragraph'].includes(b.kind)) continue;
    if (!document.sections.some((section) => section.kind === 'profile' &&
        section.blocks.includes(a) && section.blocks.includes(b))) continue;
    const first = flat(a.text), second = flat(b.text), combined = first + ' ' + second;
    if (!nameLike(first) || !nameLike(second) || combined.length > 80 ||
        combined.split(' ').length > 5 || canonical(combined) !== canonical(fact.value as string)) continue;
    candidates.push({ first, second, proof: { value: combined, blockIds: [a.id, b.id] } });
  }
  // An exact duplicate is harmless, but multiple distinct block pairs
  // for the same value do not identify a unique header.
  const distinct = new Map(candidates.map((entry) => [entry.proof.blockIds.join('|'), entry]));
  return distinct.size === 1 ? [...distinct.values()][0] : null;
}

function readRuns(items: PdfTextItem[], view: number[]): Run[] | null {
  if (!Array.isArray(view) || view.length !== 4 || view.some((n) => !Number.isFinite(n))) return null;
  const [x0, y0, x1, y1] = view;
  if (x1 <= x0 || y1 <= y0) return null;
  const runs: Run[] = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const t = item.transform;
    if (!Array.isArray(t) || t.length !== 6 || t.some((n) => !Number.isFinite(n))) return null;
    if (Math.abs(t[1]) > 0.01 || Math.abs(t[2]) > 0.01 || t[0] <= 0 || t[3] <= 0) continue;
    const x = t[4], y = t[5], size = t[3], width = item.width;
    if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0 || size < 6 ||
        x < x0 - 1 || x + width > x1 + 1 || y < y0 || y + size > y1 + 1) continue;
    runs.push({ text: flat(item.str), x, y, width, size });
  }
  return runs;
}

function geometryAgrees(runs: Run[], view: number[], first: string, second: string): boolean {
  if (runs.length < 8) return false;
  const top = view[3] - (view[3] - view[1]) * 0.30;
  const header = runs.filter((run) => run.y >= top);
  if (header.length < 2) return false;
  const largest = Math.max(...header.map((run) => run.size));
  const sizes = runs.map((run) => run.size).sort((a, b) => a - b);
  if (largest < 14 || largest > 90 || largest < sizes[Math.floor(sizes.length / 2)] * 1.3) return false;
  const prominent = header.filter((run) => run.size >= largest * 0.90);
  const rows: Row[] = [];
  for (const run of prominent) {
    let row = rows.find((entry) => Math.abs(entry.y - run.y) <= 2.5);
    if (!row) { row = { y: run.y, runs: [] }; rows.push(row); }
    row.runs.push(run);
  }
  if (rows.length !== 2) return false;
  rows.sort((a, b) => b.y - a.y);
  const describe = (row: Row) => {
    row.runs.sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.runs.length; i++) {
      const left = row.runs[i - 1], right = row.runs[i];
      const gap = right.x - left.x - left.width;
      if (gap < -1 || gap > largest) return null;
    }
    const left = row.runs[0].x, right = Math.max(...row.runs.map((run) => run.x + run.width));
    return { text: flat(row.runs.map((run) => run.text).join(' ')), left, center: (left + right) / 2 };
  };
  const a = describe(rows[0]), b = describe(rows[1]);
  if (!a || !b || canonical(a.text) !== canonical(first) || canonical(b.text) !== canonical(second)) return false;
  if (Math.abs(a.left - b.left) > 3 && Math.abs(a.center - b.center) > Math.max(4, largest * 0.15)) return false;
  const spacing = rows[0].y - rows[1].y;
  return spacing >= largest * 0.65 && spacing <= largest * 1.8;
}

export async function corroboratePdfSplitIdentity(
  bytes: Uint8Array, document: ReconstructedDocument, response: unknown
): Promise<VerifiedSplitIdentity | undefined> {
  if (!bytes.length || bytes.length > MAX_HEADER_PDF_BYTES) return undefined;
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    const proposal = proposedPair(response, document);
    if (!proposal) return undefined;
    pdf = await getDocumentProxy(bytes.slice(), {
      maxImageSize: MAX_PDF_IMAGE_BYTES, isEvalSupported: false, stopAtErrors: true, verbosity: 0
    });
    if (!pdf.numPages) return undefined;
    const page = await pdf.getPage(1);
    if (page.rotate !== 0) return undefined;
    const content = await page.getTextContent();
    if (!content.items.length || content.items.length > MAX_HEADER_ITEMS) return undefined;
    const runs = readRuns(content.items.filter((item) => 'str' in item) as PdfTextItem[], page.view);
    if (!runs || !geometryAgrees(runs, page.view, proposal.first, proposal.second)) return undefined;
    return proposal.proof;
  } catch {
    // Do not log identity, PDF content or parser exception text.
    return undefined;
  } finally {
    if (pdf) {
      try { await pdf.loadingTask.destroy(); } catch { /* best effort */ }
    }
  }
}
