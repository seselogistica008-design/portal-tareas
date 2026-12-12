/* Segmentación determinista de unidades documentales (fase 4).
   No usa el texto para "adivinar" relaciones por proximidad: solo anclas
   explícitas (periodo, cabecera de entrada, bloque de certificación) y límites
   de sección. Cada bloque de la sección queda en exactamente una unidad. */

import type {
  DocumentBlock,
  DocumentSection,
  DocumentUnitReliability
} from './document.ts';

export interface UnitDraft {
  blockIds: string[];
  reliability: DocumentUnitReliability;
}

const PERIOD_RANGE = /(19|20)\d{2}\s*(?:-|–|—|a|hasta)\s*(?:(19|20)\d{2}|actual|presente|hoy)/i;
const MONTHS = /(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)/i;

function compact(text: string): string {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function isPeriodAnchor(block: DocumentBlock): boolean {
  if (block.kind === 'list' || block.kind === 'table') return false;
  const text = compact(block.text);
  if (!text) return false;
  const years = text.match(/\b(19|20)\d{2}\b/g) || [];
  if (PERIOD_RANGE.test(text)) return true;
  if (years.length >= 2 && /[-–—]|\ba\b|\bhasta\b/i.test(text) && text.split(' ').length <= 10) {
    return true;
  }
  if (years.length === 1 && MONTHS.test(text) && text.split(' ').length <= 6) return true;
  return years.length === 1 && /^(?:desde|de|hasta|año|ano)?\s*(19|20)\d{2}$/i.test(text);
}

/** Cabeceras inmediatamente anteriores al periodo, sin atravesar listas,
 *  tablas ni otro periodo. Se recogen hasta tres para detectar cabeceras
 *  ambiguas; solo dos se consideran una entrada independiente. */
function headersBefore(blocks: DocumentBlock[], periodIndex: number): number[] {
  const headers: number[] = [];
  for (let index = periodIndex - 1; index >= 0 && headers.length < 3; index -= 1) {
    const block = blocks[index];
    if (block.kind === 'list' || block.kind === 'table') break;
    if (isPeriodAnchor(block)) break;
    headers.unshift(index);
  }
  return headers;
}

function blockIds(blocks: DocumentBlock[]): string[] {
  return blocks
    .map((block) => block.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

function hasTable(blocks: DocumentBlock[]): boolean {
  return blocks.some((block) => block.kind === 'table');
}

function singleReliability(
  section: DocumentSection,
  isExactTitle: (title: string) => boolean
): DocumentUnitReliability {
  if (section.kind === 'unknown' || !section.blocks.length) return 'unreliable';
  if (hasTable(section.blocks)) return 'unreliable';
  return isExactTitle(section.title) ? 'reliable' : 'heuristic';
}

function fallbackUnit(
  section: DocumentSection,
  isExactTitle: (title: string) => boolean
): UnitDraft[] {
  return [{
    blockIds: blockIds(section.blocks),
    reliability: singleReliability(section, isExactTitle)
  }];
}

/** Experiencia y formación comparten estructura: periodos como anclas y una
 *  cabecera de al menos dos líneas por entrada. Varios periodos sin cabeceras
 *  independientes no se separan: se conservan en una unidad heurística. */
function segmentEntrySection(
  section: DocumentSection,
  isExactTitle: (title: string) => boolean
): UnitDraft[] {
  if (hasTable(section.blocks)) return [{
    blockIds: blockIds(section.blocks),
    reliability: 'unreliable'
  }];

  const periods = section.blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => isPeriodAnchor(block))
    .map(({ index }) => index);

  if (periods.length <= 1) return fallbackUnit(section, isExactTitle);

  const starts: number[] = [];
  for (const periodIndex of periods) {
    const headers = headersBefore(section.blocks, periodIndex);
    // Una entrada independiente necesita exactamente una cabecera de empresa +
    // puesto (o institución + programa). Más líneas contiguas son ambiguas:
    // podrían ser parte de la entrada anterior. No se separa a ciegas.
    if (headers.length !== 2) return [{
      blockIds: blockIds(section.blocks),
      reliability: 'heuristic'
    }];
    const start = headers[0];
    if (starts.length && start <= starts[starts.length - 1]) {
      return [{
        blockIds: blockIds(section.blocks),
        reliability: 'heuristic'
      }];
    }
    starts.push(start);
  }

  const drafts: UnitDraft[] = [];
  if (starts[0] > 0) {
    drafts.push({
      blockIds: blockIds(section.blocks.slice(0, starts[0])),
      reliability: 'unreliable'
    });
  }

  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const end = index + 1 < starts.length ? starts[index + 1] : section.blocks.length;
    drafts.push({
      blockIds: blockIds(section.blocks.slice(start, end)),
      reliability: isExactTitle(section.title) ? 'reliable' : 'heuristic'
    });
  }

  return drafts.length ? drafts : fallbackUnit(section, isExactTitle);
}

/** Certificaciones y cursos: cada bloque es una entrada independiente. Si un
 *  bloque contiene varios ítems de lista o es una tabla, no se puede partir sin
 *  granularidad de evidencia; se degrada la confiabilidad. */
function segmentCertificationSection(
  section: DocumentSection,
  isExactTitle: (title: string) => boolean
): UnitDraft[] {
  if (!section.blocks.length) return fallbackUnit(section, isExactTitle);
  if (hasTable(section.blocks)) return [{
    blockIds: blockIds(section.blocks),
    reliability: 'unreliable'
  }];

  return section.blocks.map((block) => {
    const multipleItems = block.kind === 'list' && Array.isArray(block.items) && block.items.length > 1;
    return {
      blockIds: block.id ? [block.id] : [],
      reliability: isExactTitle(section.title) && !multipleItems ? 'reliable' : 'heuristic'
    };
  });
}

/** Garantiza una sola aparición por bloque y agrega un residual degradado si
 *  alguna rama dejó bloques fuera. */
function finalizeDrafts(section: DocumentSection, drafts: UnitDraft[]): UnitDraft[] {
  const seen = new Set<string>();
  const result: UnitDraft[] = [];
  for (const draft of drafts) {
    const ids: string[] = [];
    for (const id of draft.blockIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    if (ids.length) result.push({ ...draft, blockIds: ids });
  }

  const missing = blockIds(section.blocks).filter((id) => !seen.has(id));
  if (missing.length) {
    result.push({ blockIds: missing, reliability: 'unreliable' });
  }
  return result.length ? result : fallbackUnit(section, () => false);
}

export function segmentSectionUnits(
  section: DocumentSection,
  isExactTitle: (title: string) => boolean
): UnitDraft[] {
  let drafts: UnitDraft[];
  switch (section.kind) {
    case 'experience':
    case 'education':
      drafts = segmentEntrySection(section, isExactTitle);
      break;
    case 'certifications':
      drafts = segmentCertificationSection(section, isExactTitle);
      break;
    case 'profile':
    case 'skills':
    case 'languages':
    case 'additional':
    case 'unknown':
      drafts = fallbackUnit(section, isExactTitle);
      break;
    default:
      drafts = fallbackUnit(section, isExactTitle);
      break;
  }
  return finalizeDrafts(section, drafts);
}
