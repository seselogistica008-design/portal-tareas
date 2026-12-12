/* Extracción estructurada de CV. Este módulo no depende de Deno ni de
   librerías externas: recibe páginas/bloques y reconstruye secciones. */

import { normalizeText } from './files.ts';

export type DocumentBlockKind = 'heading' | 'paragraph' | 'list' | 'table';

export interface DocumentBlock {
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
  kind: SectionKind;
  title: string;
  page: number;
  blocks: DocumentBlock[];
}

export interface ReconstructedDocument extends ExtractedDocument {
  sections: DocumentSection[];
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

function inferKindFromText(text: string): SectionKind {
  const value = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/(19|20)\d{2}\s*(a|-|–|—|hasta)\s*((19|20)\d{2}|actual|presente)/.test(value)) {
    return 'experience';
  }
  if (/(empresa|puesto|responsabilidad|actividad|experiencia|trabajo|empleo|practica|servicio social)/.test(value)) {
    return 'experience';
  }
  if (/(universidad|instituto|escuela|colegio|licenciatura|ingenieria|grado|master|doctorado|formacion|educacion)/.test(value)) {
    return 'education';
  }
  if (/(habilidad|competencia|conocimiento|herramienta|tecnologia|software)/.test(value)) {
    return 'skills';
  }
  if (/(certificacion|certificado|curso|licencia)/.test(value)) {
    return 'certifications';
  }
  if (/(idioma|ingles|espanol|frances|aleman)/.test(value)) {
    return 'languages';
  }
  return 'additional';
}

function classifyWithoutHeadings(blocks: DocumentBlock[]): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let current: DocumentSection | null = null;
  let seenExperience = false;
  let seenEducation = false;

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    const next = blocks[index + 1];
    let kind = inferKindFromText(block.text);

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
  let current: DocumentSection | null = null;

  for (const block of blocks) {
    const kind = sectionKindForHeading(block.text);
    const exactKind = sectionKindForExactHeading(block.text);
    const headingLike = block.kind === 'heading' ||
      (exactKind !== null && block.text.length <= 80 && block.kind !== 'list' && block.kind !== 'table');

    if (exactKind && headingLike) {
      current = {
        kind: exactKind,
        title: block.text,
        page: block.page,
        blocks: []
      };
      sections.push(current);
      continue;
    }

    if (kind && block.kind === 'heading') {
      current = {
        kind,
        title: block.text,
        page: block.page,
        blocks: []
      };
      sections.push(current);
      continue;
    }

    if (!current) {
      current = {
        kind: 'unknown',
        title: SECTION_LABELS.unknown,
        page: block.page,
        blocks: []
      };
      sections.push(current);
    }
    current.blocks.push(block);
  }

  const recognized = sections.filter((section) => section.kind !== 'unknown');
  if (!recognized.length) return classifyWithoutHeadings(blocks);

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
  return {
    ...document,
    sections: reconstructSections(document.blocks)
  };
}

function formatBlock(block: DocumentBlock): string {
  const prefix = block.page ? `[p.${block.page}] ` : '';
  if (block.kind === 'table' && block.rows) {
    return prefix + block.rows.map((row) => '| ' + row.join(' | ') + ' |').join('\n');
  }
  if (block.kind === 'list' && block.items) {
    return prefix + block.items.map((item) => '- ' + item).join('\n');
  }
  if (block.kind === 'heading') return prefix + '### ' + block.text;
  return prefix + block.text;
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
    lines: groupPdfLines(page.items)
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
      const knownHeading = sectionKindForHeading(text) !== null;
      const largeHeading = text.length <= 90 && line.size >= bodySize * 1.25;
      return {
        kind: knownHeading || largeHeading ? 'heading' as const : 'paragraph' as const,
        text,
        page: page.page
      };
    }).filter((block): block is DocumentBlock => block !== null)
  }));
}
