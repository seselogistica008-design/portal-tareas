/* Extracción estructurada de CV. Este módulo no depende de Deno ni de
   librerías externas: recibe páginas/bloques y reconstruye secciones. */

import { normalizeText } from './files.ts';
import { segmentSectionUnits } from './units.ts';

export type DocumentBlockKind = 'heading' | 'paragraph' | 'list' | 'table';

export interface DocumentBlock {
  id?: string;
  kind: DocumentBlockKind;
  text: string;
  page: number;
  items?: string[];
  rows?: string[][];
}

export interface ExtractedPage {
  number: number;
  blocks: DocumentBlock[];
}

export interface ExtractedDocument {
  pages: ExtractedPage[];
  blocks: DocumentBlock[];
  text: string;
  pageCount: number;
  charCount: number;
}

export type SectionKind =
  | 'profile'
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications'
  | 'languages'
  | 'additional'
  | 'unknown';

export interface DocumentSection {
  id?: string;
  kind: SectionKind;
  title: string;
  page: number;
  blocks: DocumentBlock[];
}

export type DocumentUnitReliability = 'reliable' | 'heuristic' | 'unreliable';

/** Unidad documental usada para agrupar hechos. Nunca contiene el texto del CV:
 *  solo identificadores y metadatos de localización. */
export interface DocumentUnit {
  id: string;
  sectionId: string;
  kind: SectionKind;
  pageStart: number;
  pageEnd: number;
  blockIds: string[];
  reliability: DocumentUnitReliability;
}

/** Transient evidence from the original PDF, never supplied by the AI. */
export interface VerifiedSplitIdentity {
  value: string;
  blockIds: [string, string];
}

export interface ReconstructedDocument extends ExtractedDocument {
  sections: DocumentSection[];
  units: DocumentUnit[];
  verifiedSplitIdentity?: VerifiedSplitIdentity;
}

export function supportsVerifiedSplitIdentity(
  document: ReconstructedDocument, value: string, blockIds: string[]
): boolean {
  const proof = document.verifiedSplitIdentity;
  if (!proof || blockIds.length !== 2 ||
      proof.blockIds[0] !== blockIds[0] || proof.blockIds[1] !== blockIds[1]) return false;
  const canonical = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es');
  const index = document.blocks.findIndex((block) => block.id === blockIds[0]);
  const first = document.blocks[index], second = document.blocks[index + 1];
  return index >= 0 && !!first && !!second && second.id === blockIds[1] &&
    first.page === 1 && second.page === 1 &&
    document.sections.some((section) => section.kind === 'profile' &&
      section.blocks.includes(first) && section.blocks.includes(second)) &&
    canonical(value) === canonical(proof.value) &&
    canonical(first.text + ' ' + second.text) === canonical(proof.value);
}

export interface PdfTextItem {
  str: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

export const SECTION_LABELS: Record<SectionKind, string> = {
  profile: 'Perfil profesional',
  experience: 'Experiencia profesional',
  education: 'Formación académica',
  skills: 'Habilidades y conocimientos',
  certifications: 'Certificaciones',
  languages: 'Idiomas',
  additional: 'Información adicional',
  unknown: 'Contenido general'
};

const SECTION_PATTERNS: Array<{ kind: SectionKind; patterns: string[] }> = [
  { kind: 'profile', patterns: ['perfil profesional', 'perfil', 'acerca de mi', 'sobre mi', 'resumen profesional', 'objetivo profesional', 'presentacion'] },
  { kind: 'experience', patterns: ['experiencia profesional', 'experiencia laboral', 'trayectoria laboral', 'historial de empleo', 'historial laboral', 'experiencia'] },
  { kind: 'education', patterns: ['formacion academica', 'formacion', 'educacion', 'estudios', 'estudios realizados'] },
  { kind: 'skills', patterns: ['habilidades y competencias', 'habilidades', 'competencias', 'conocimientos tecnicos', 'conocimientos', 'herramientas', 'tecnologias'] },
  { kind: 'certifications', patterns: ['certificaciones', 'certificados', 'cursos', 'licencias'] },
  { kind: 'languages', patterns: ['idiomas', 'lenguas'] },
  { kind: 'additional', patterns: ['informacion adicional', 'otros datos', 'referencias', 'intereses'] }
];

export function normalizeHeading(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sectionKindForHeading(value: string): SectionKind | null {
  const text = normalizeHeading(value);
  if (!text || text.length > 80) return null;

  for (const group of SECTION_PATTERNS) {
    for (const pattern of group.patterns) {
      if (text === pattern || text.startsWith(pattern + ' ')) return group.kind;
    }
  }
  return null;
}

function sectionKindForExactHeading(value: string): SectionKind | null {
  const text = normalizeHeading(value);
  if (!text || text.length > 80) return null;

  for (const group of SECTION_PATTERNS) {
    if (group.patterns.includes(text)) return group.kind;
  }
  return null;
}

function blockPlainText(block: DocumentBlock): string {
  if (block.kind === 'list' && block.items) return block.items.join('\n');
  if (block.kind === 'table' && block.rows) {
    return block.rows.map((row) => row.join(' | ')).join('\n');
  }
  return block.text;
}

export function createDocument(pages: ExtractedPage[]): ExtractedDocument {
  const blocks = pages.flatMap((page) => page.blocks);
  const text = normalizeText(blocks.map(blockPlainText).join('\n\n'));
  return {
    pages,
    blocks,
    text,
    pageCount: pages.length,
    charCount: text.length
  };
}

function normalizeForMatch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function strongSectionKind(text: string, allowInstitution = true): SectionKind | null {
  const value = normalizeForMatch(text);
  if (/(responsabilidades|actividades|logros|funciones|empresa|puesto)\s*[:\-]/.test(value)) {
    return 'experience';
  }
  if (
    allowInstitution &&
    value.length <= 90 &&
    /(licenciatura|ingenieria|maestria|master|magister|doctorado|posgrado|diplomado|grado|bachillerato|preparatoria|tecnico superior)\b/.test(value)
  ) {
    return 'education';
  }
  if (/(habilidades|competencias|conocimientos|herramientas|tecnologias)\s*[:\-]/.test(value)) {
    return 'skills';
  }
  if (/(certificaciones|certificados|cursos|licencias)\s*[:\-]/.test(value)) {
    return 'certifications';
  }
  if (/(idiomas|lenguas)\s*[:\-]/.test(value)) {
    return 'languages';
  }
  return null;
}

function inferKindFromText(text: string): SectionKind {
  const value = normalizeForMatch(text);
  if (/(19|20)\d{2}\s*(a|-|–|—|hasta)\s*((19|20)\d{2}|actual|presente)/.test(value)) {
    return 'experience';
  }
  if (/(empresa|puesto|responsabilidad|actividad|practica|servicio social|empleo)/.test(value)) {
    return 'experience';
  }
  if (/(universidad|instituto|escuela|colegio|licenciatura|ingenieria|grado|master|doctorado|bachillerato|preparatoria)/.test(value)) {
    return 'education';
  }
  return 'additional';
}

/** Línea que parece el nombre de una institución educativa, no un puesto ni
 *  una actividad. Solo se usa para arrastrarla cuando después aparece un
 *  título de grado. */
function isInstitutionLine(text: string): boolean {
  const value = normalizeForMatch(text).trim();
  if (!value || value.length > 90) return false;
  if (value.includes(':') || /[–—]| - /.test(value)) return false;
  return /^(universidad|instituto|escuela|colegio|centro de estudios|tecnologico|politecnico)\b/.test(value);
}

function classifyWithoutHeadings(blocks: DocumentBlock[]): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let current: DocumentSection | null = null;
  let seenExperience = false;
  let seenEducation = false;

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    const next = blocks[index + 1];
    let kind = strongSectionKind(block.text) || inferKindFromText(block.text);

    // Una empresa suele aparecer justo antes de su periodo o puesto.
    if (
      kind === 'additional' &&
      next &&
      /(19|20)\d{2}\s*(a|-|–|—|hasta)\s*((19|20)\d{2}|actual|presente)/i.test(next.text) &&
      block.text.length <= 80
    ) {
      kind = 'experience';
    }

    if (!seenExperience && !seenEducation && kind === 'additional') kind = 'profile';
    if (kind === 'additional' && current && current.kind !== 'additional') kind = current.kind;
    if (kind === 'experience') seenExperience = true;
    if (kind === 'education') seenEducation = true;

    if (!current || current.kind !== kind) {
      current = {
        kind,
        title: SECTION_LABELS[kind],
        page: block.page,
        blocks: []
      };
      sections.push(current);
    }
    current.blocks.push(block);
  }

  return sections;
}

export function reconstructSections(blocks: DocumentBlock[]): DocumentSection[] {
  if (!blocks.length) return [];

  const sections: DocumentSection[] = [];
  const pending: DocumentBlock[] = [];
  let current: DocumentSection | null = null;

  const flushPending = () => {
    if (!pending.length) return;
    sections.push(...classifyWithoutHeadings(pending));
    pending.length = 0;
  };

  for (const block of blocks) {
    const exactKind = sectionKindForExactHeading(block.text);
    // Solo un título exacto abre sección. Un párrafo con estilo de título pero
    // texto descriptivo se conserva como contenido: ante ambigüedad, no se
    // descarta información.
    const isHeading = exactKind !== null && block.kind !== 'list' && block.kind !== 'table';

    if (isHeading) {
      flushPending();
      current = {
        kind: exactKind,
        title: block.text,
        page: block.page,
        blocks: []
      };
      sections.push(current);
      continue;
    }

    if (!current) {
      pending.push(block);
      continue;
    }

    const strong = strongSectionKind(block.text, block.kind !== 'list');
    if (strong && strong !== current.kind) {
      const carried: DocumentBlock[] = [];
      if (strong === 'education' && current) {
        const previous = current.blocks[current.blocks.length - 1];
        if (previous && previous.kind !== 'list' && isInstitutionLine(previous.text)) {
          carried.push(current.blocks.pop() as DocumentBlock);
        }
      }
      current = {
        kind: strong,
        title: SECTION_LABELS[strong],
        page: carried.length ? carried[0].page : block.page,
        blocks: carried
      };
      sections.push(current);
    }
    current.blocks.push(block);
  }

  flushPending();

  if (!sections.length) return classifyWithoutHeadings(blocks);

  if (
    sections[0].kind === 'unknown' &&
    sections.some((section) => section.kind === 'experience' || section.kind === 'education')
  ) {
    sections[0].kind = 'profile';
    sections[0].title = SECTION_LABELS.profile;
  }

  return sections;
}

export function buildDocument(pages: ExtractedPage[]): ReconstructedDocument {
  const document = createDocument(pages);
  const sections = reconstructSections(document.blocks);

  document.blocks.forEach((block, index) => {
    block.id = `b${index + 1}`;
  });
  sections.forEach((section, index) => {
    section.id = `s${index + 1}`;
  });

  return {
    ...document,
    sections,
    units: buildDocumentUnits(sections)
  };
}

function blockContent(block: DocumentBlock): string {
  if (block.kind === 'table' && block.rows) {
    return block.rows.map((row) => '| ' + row.join(' | ') + ' |').join('\n');
  }
  if (block.kind === 'list' && block.items) {
    return block.items.map((item) => '- ' + item).join('\n');
  }
  if (block.kind === 'heading') return '### ' + block.text;
  return block.text;
}

function formatBlock(block: DocumentBlock): string {
  const prefix = block.page ? `[p.${block.page}] ` : '';
  return prefix + blockContent(block);
}

/** Construye las unidades segmentadas por tipo de sección. No incluye texto
 *  del CV, solo IDs y metadatos. Los documentos de una sola entrada conservan
 *  una unidad por sección. */
export function buildDocumentUnits(sections: DocumentSection[]): DocumentUnit[] {
  const units: DocumentUnit[] = [];

  for (const section of sections) {
    const drafts = segmentSectionUnits(
      section,
      (title) => sectionKindForExactHeading(title) !== null
    );
    for (const draft of drafts) {
      const ids = new Set(draft.blockIds);
      const pages = section.blocks
        .filter((block) => block.id && ids.has(block.id))
        .map((block) => block.page)
        .filter((page) => page > 0);
      units.push({
        id: `u${units.length + 1}`,
        sectionId: section.id || '',
        kind: section.kind,
        pageStart: pages.length ? Math.min(...pages) : section.page,
        pageEnd: pages.length ? Math.max(...pages) : section.page,
        blockIds: draft.blockIds,
        reliability: draft.reliability
      });
    }
  }

  return units;
}

export function documentToPromptText(document: ReconstructedDocument): string {
  const sections = document.sections.length
    ? document.sections
    : [{
        kind: 'unknown' as SectionKind,
        title: SECTION_LABELS.unknown,
        page: 1,
        blocks: document.blocks
      }];

  return sections.map((section) => {
    const title = section.title || SECTION_LABELS[section.kind] || SECTION_LABELS.unknown;
    const content = section.blocks.map(formatBlock).join('\n');
    return '## ' + title + '\n' + content;
  }).join('\n\n');
}

/** Serialización para hechos con IDs de bloque y unidad. No se usa en el modo
 *  legacy; el prompt actual sigue siendo documentToPromptText. */
export function documentToEvidencePromptText(document: ReconstructedDocument): string {
  const sections = document.sections.length
    ? document.sections
    : [{
        kind: 'unknown' as SectionKind,
        title: SECTION_LABELS.unknown,
        page: 1,
        blocks: document.blocks
      }];

  const blockById = new Map<string, DocumentBlock>();
  for (const block of document.blocks) {
    if (block.id) blockById.set(block.id, block);
  }

  const unitsBySection = new Map<string, DocumentUnit[]>();
  for (const unit of document.units || []) {
    const current = unitsBySection.get(unit.sectionId) || [];
    current.push(unit);
    unitsBySection.set(unit.sectionId, current);
  }

  return sections.map((section) => {
    const title = section.title || SECTION_LABELS[section.kind] || SECTION_LABELS.unknown;
    const units = section.id ? unitsBySection.get(section.id) || [] : [];

    if (!units.length) {
      const content = section.blocks.map((block) => {
        const blockId = block.id || '?';
        return `[${blockId}|p.${block.page}] ` + blockContent(block);
      }).join('\n');
      return '## ' + title + '\n' + content;
    }

    return units.map((unit) => {
      const content = unit.blockIds
        .map((blockId) => blockById.get(blockId))
        .filter((block): block is DocumentBlock => Boolean(block))
        .map((block) => {
          const blockId = block.id || '?';
          return `[${blockId}|p.${block.page}] ` + blockContent(block);
        })
        .join('\n');
      return '## [' + unit.id + '] ' + title + '\n' + content;
    }).join('\n\n');
  }).join('\n\n');
}

interface PdfLine {
  y: number;
  size: number;
  items: Array<{ str: string; x: number }>;
}

function groupPdfLines(items: PdfTextItem[]): PdfLine[] {
  const lines: PdfLine[] = [];

  for (const item of items) {
    const text = typeof item.str === 'string' ? item.str.trim() : '';
    if (!text) continue;

    const transform = item.transform || [];
    const x = Number(transform[4]) || 0;
    const y = Number(transform[5]) || 0;
    const size = Math.abs(Number(transform[3])) || Number(item.height) || 10;
    let line = lines.find((candidate) => Math.abs(candidate.y - y) <= 2.5);
    if (!line) {
      line = { y, size, items: [] };
      lines.push(line);
    }
    line.items.push({ str: text, x });
    if (size > line.size) line.size = size;
  }

  return lines
    .sort((left, right) => right.y - left.y)
    .map((line) => {
      line.items.sort((left, right) => left.x - right.x);
      return line;
    });
}

function pdfItemX(item: PdfTextItem): number {
  return Number(item.transform?.[4]) || 0;
}

/** Solo propone un corte cuando hay un hueco horizontal claro y al menos tres
 *  fragmentos de texto a cada lado. Las comprobaciones de lectura se hacen
 *  después, línea a línea. */
function detectColumnSplit(items: PdfTextItem[]): number | null {
  const usable = items.filter((item) => typeof item.str === 'string' && item.str.trim());
  if (usable.length < 6) return null;

  const xs = usable.map(pdfItemX).sort((left, right) => left - right);
  let gap = 0;
  let split = 0;
  for (let index = 0; index < xs.length - 1; index += 1) {
    const candidate = xs[index + 1] - xs[index];
    if (candidate > gap) {
      gap = candidate;
      split = (xs[index] + xs[index + 1]) / 2;
    }
  }

  const width = xs[xs.length - 1] - xs[0];
  if (gap < Math.max(30, width * 0.12)) return null;

  const leftItems = usable.filter((item) => pdfItemX(item) < split);
  const rightItems = usable.filter((item) => pdfItemX(item) >= split);
  if (leftItems.length < 3 || rightItems.length < 3) return null;

  return split;
}

/** Separa columnas solo con evidencia suficiente: hueco claro, líneas de ambos
 *  lados con rango vertical compartido, ritmo vertical comparable y sin líneas
 *  mixtas dentro del cuerpo. Las líneas mixtas de cabecera o pie se conservan
 *  en su posición, y los títulos centrados intercalados no se separan. */
function arrangePdfLines(items: PdfTextItem[]): PdfLine[] {
  const lines = groupPdfLines(items);
  const split = detectColumnSplit(items);
  if (split === null) return lines;

  const mixesColumns = (line: PdfLine) =>
    line.items.some((item) => item.x < split) && line.items.some((item) => item.x >= split);
  const firstBody = lines.findIndex((line) => !mixesColumns(line));
  if (firstBody < 0) return lines;

  let lastBody = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!mixesColumns(lines[index])) {
      lastBody = index;
      break;
    }
  }
  if (lastBody <= firstBody) return lines;

  for (let index = firstBody; index <= lastBody; index += 1) {
    if (mixesColumns(lines[index])) return lines;
  }

  const body = lines.slice(firstBody, lastBody + 1);
  const left = body.filter((line) => line.items[0].x < split);
  const right = body.filter((line) => line.items[0].x >= split);
  if (left.length < 3 || right.length < 3) return lines;

  const range = (column: PdfLine[]) => ({
    min: Math.min(...column.map((line) => line.y)),
    max: Math.max(...column.map((line) => line.y))
  });
  const leftRange = range(left);
  const rightRange = range(right);
  const overlap = Math.min(leftRange.max, rightRange.max) - Math.max(leftRange.min, rightRange.min);
  if (overlap <= 0) return lines;

  const leftSpan = leftRange.max - leftRange.min;
  const rightSpan = rightRange.max - rightRange.min;
  if (Math.min(leftSpan, rightSpan) < Math.max(leftSpan, rightSpan) * 0.4) return lines;

  const gap = (column: PdfLine[]) => {
    const gaps = column.slice(1).map((line, index) => Math.abs(line.y - column[index].y));
    return median(gaps);
  };
  const leftGap = gap(left);
  const rightGap = gap(right);
  if (leftGap <= 0 || rightGap <= 0) return lines;
  if (Math.max(leftGap, rightGap) > Math.min(leftGap, rightGap) * 1.8) return lines;

  // Un título centrado cambia su x según su longitud; una columna real está
  // alineada a la izquierda.
  const rightLefts = right.map((line) => line.items[0].x);
  if (Math.max(...rightLefts) - Math.min(...rightLefts) > 8) return lines;

  // Fechas alineadas a la derecha en líneas propias se conservan junto a su
  // empresa/puesto en lugar de agruparse al final.
  const dateLines = (column: PdfLine[]) => column.filter((line) => {
    const text = line.items.map((item) => item.str).join(' ').trim();
    return /(19|20)\d{2}/.test(text) && text.split(/\s+/).length <= 6;
  }).length;
  if (dateLines(left) >= Math.ceil(left.length * 0.6) ||
    dateLines(right) >= Math.ceil(right.length * 0.6)) {
    return lines;
  }

  return [
    ...lines.slice(0, firstBody),
    ...left,
    ...right,
    ...lines.slice(lastBody + 1)
  ];
}

function median(values: number[]): number {
  if (!values.length) return 10;
  const sorted = values.slice().sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] || 10;
}

function isListLine(text: string): boolean {
  return /^[•·▪◦*\-–—]\s+/.test(text) || /^\d+[.)]\s+/.test(text);
}

function listItems(text: string): string[] {
  return [text.replace(/^[•·▪◦*\-–—]\s+/, '').replace(/^\d+[.)]\s+/, '').trim()];
}

export function buildPdfPages(
  pages: Array<{ page: number; items: PdfTextItem[] }>
): ExtractedPage[] {
  const prepared = pages.map((page) => ({
    page: page.page,
    lines: arrangePdfLines(page.items)
  }));
  const allSizes = prepared.flatMap((page) => page.lines.map((line) => line.size));
  const bodySize = median(allSizes);

  return prepared.map((page) => ({
    number: page.page,
    blocks: page.lines.map((line) => {
      const text = line.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ').trim();
      if (!text) return null;
      if (isListLine(text)) {
        return {
          kind: 'list' as const,
          text,
          page: page.page,
          items: listItems(text)
        };
      }
      const knownHeading = sectionKindForExactHeading(text) !== null;
      const largeHeading = text.length <= 90 && line.size >= bodySize * 1.25;
      return {
        kind: knownHeading || largeHeading ? 'heading' as const : 'paragraph' as const,
        text,
        page: page.page
      };
    }).filter((block): block is DocumentBlock => block !== null)
  }));
}
