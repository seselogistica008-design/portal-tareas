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
const DESCRIPTION_MARKERS = /responsabilidad|actividad|funci[oó]n(?:es)?|logro|encargad[oa]\s+de|realic[eéó]|gesti[oó]n\s+de|apoyo\s+a|soporte\s+a|manejo\s+de|conocimientos|habilidades|experiencia\s+en|dedicad[oa]\s+a/i;
const EXPERIENCE_ROLE = /asistente|analista|gerente|jefe|supervisor|coordinador|ingeniero|licenciado|contador|administrador|operador|auxiliar|t[eé]cnico|becario|practicante|director|subdirector|especialista|consultor|agente|promotor|vendedor|recepcionista|secretari[oa]|chofer|operario|montacarguista|almacenista|producci[oó]n|log[ií]stica|calidad|mantenimiento|ventas|compras|recursos\s+humanos/i;
const EXPERIENCE_ORG = /empresa|compañ[ií]a|corporativo|grupo|industrias|servicios|log[ií]stica|s\.a\.|s\.\s+de\s+r\.l\.|c\.v\.|sapi|sab|banco|hotel|tienda|planta|f[aá]brica|manufactura|transporte|distribuci[oó]n|comercial|consultor[ií]a|instituto|universidad|escuela/i;
const EDUCATION_INSTITUTION = /universidad|instituto|escuela|colegio|centro|tecnol[oó]gico|politecnico|facultad|academia/i;
const EDUCATION_DEGREE = /licenciatura|ingenier[ií]a|maestr[ií]a|doctorado|grado|bachillerato|preparatoria|t[eé]cnico\s+superior|diplomado|especialidad|posgrado/i;
const CERTIFICATION_NAME = /certificaci[oó]n|certificado|curso|diplomado|seminario|taller|programa|acreditaci[oó]n/i;
const CERTIFICATION_ISSUER = /instituto|universidad|escuela|centro|colegio|organismo|asociaci[oó]n|secretar[ií]a|gobierno|empresa|fundaci[oó]n|academia|c[aá]mara|consejo/i;
const CERTIFICATION_DESCRIPTION = /responsabilidad|actividad|funci[oó]n(?:es)?|logro/i;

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

function isHeaderText(block: DocumentBlock): boolean {
  if (block.kind === 'list' || block.kind === 'table') return false;
  const text = compact(block.text);
  if (text.length < 3 || text.length > 90) return false;
  if (text.split(' ').length > 12) return false;
  if (/^[•·▪◦*\-–—]\s+/.test(text)) return false;
  return !/[.;!?]$/.test(text) || /(?:s\.a\.|s\. de r\.l\.|c\.v\.|sapi|sab)$/i.test(text);
}

/** Dos líneas contiguas solo son una cabecera de entrada si además tienen
 *  señales del tipo de sección. No se aceptan dos responsabilidades o
 *  descripciones como cabecera. */
function validEntryHeaders(
  section: DocumentSection,
  periodIndex: number
): boolean {
  const headers = headersBefore(section.blocks, periodIndex);
  if (headers.length !== 2) return false;
  const pair = headers.map((index) => section.blocks[index]);
  if (!pair.every(isHeaderText)) return false;

  if (section.kind === 'experience') {
    if (pair.some((block) => DESCRIPTION_MARKERS.test(block.text))) return false;
    return pair.some((block) => EXPERIENCE_ROLE.test(block.text)) ||
      pair.some((block) => EXPERIENCE_ORG.test(block.text));
  }

  if (section.kind === 'education') {
    if (pair.some((block) => DESCRIPTION_MARKERS.test(block.text))) return false;
    return pair.some((block) => EDUCATION_INSTITUTION.test(block.text)) ||
      pair.some((block) => EDUCATION_DEGREE.test(block.text));
  }

  if (section.kind === 'certifications') {
    if (pair.some((block) => CERTIFICATION_DESCRIPTION.test(block.text))) return false;
    return pair.some((block) => CERTIFICATION_NAME.test(block.text)) ||
      pair.some((block) => CERTIFICATION_ISSUER.test(block.text));
  }

  return false;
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

/** Experiencia, formación y certificaciones comparten estructura: periodos
 *  como anclas y una cabecera de exactamente dos líneas con señales del tipo de
 *  sección. Varios periodos sin cabeceras independientes no se separan. */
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

  const exact = isExactTitle(section.title);
  if (periods.length <= 1) {
    if (!section.blocks.length) {
      return [{ blockIds: [], reliability: 'unreliable' }];
    }
    const anchored = periods.length === 1 && validEntryHeaders(section, periods[0]);
    return [{
      blockIds: blockIds(section.blocks),
      reliability: exact && anchored ? 'reliable' : 'heuristic'
    }];
  }

  const starts: number[] = [];
  for (const periodIndex of periods) {
    const headers = headersBefore(section.blocks, periodIndex);
    // Una entrada independiente necesita exactamente dos cabeceras válidas.
    // No basta con dos líneas contiguas ni con un periodo suelto.
    if (headers.length !== 2 || !validEntryHeaders(section, periodIndex)) {
      return [{
        blockIds: blockIds(section.blocks),
        reliability: 'heuristic'
      }];
    }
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
      reliability: exact ? 'reliable' : 'heuristic'
    });
  }

  return drafts.length ? drafts : [{
    blockIds: blockIds(section.blocks),
    reliability: 'heuristic'
  }];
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
    case 'certifications':
      drafts = segmentEntrySection(section, isExactTitle);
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
