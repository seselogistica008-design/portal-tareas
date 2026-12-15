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
const EXPERIENCE_ROLE = /asistente|analista|gerente|jefe|supervisor|coordinador|ingeniero|licenciado|contador|administrador|operador|auxiliar|t[eé]cnico|becario|practicante|director|subdirector|especialista|consultor|agente|promotor|vendedor|recepcionista|secretari[oa]|chofer|operario|montacarguista|almacenista|producci[oó]n|log[ií]stica|calidad|mantenimiento|ventas|compras|recursos\s+humanos|puesto|cargo/i;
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


function isHeaderText(block: DocumentBlock): boolean {
  if (block.kind === 'list' || block.kind === 'table') return false;
  const text = compact(block.text);
  if (text.length < 3 || text.length > 90) return false;
  if (text.split(' ').length > 12) return false;
  if (/^[•·▪◦*\-–—]\s+/.test(text)) return false;
  return !/[.;!?]$/.test(text) || /(?:s\.a\.|s\. de r\.l\.|c\.v\.|sapi|sab)$/i.test(text);
}

type HeaderSignal =
  | 'organization'
  | 'role'
  | 'institution'
  | 'degree'
  | 'certification'
  | 'issuer';

/** Nombre propio plausible: al menos dos palabras capitalizadas o una sigla.
 *  No exige palabras como «Empresa» o «Universidad». */
function isProperName(text: string): boolean {
  const words = compact(text).split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 8) return false;
  if (!/^\p{Lu}/u.test(words[0])) return false;
  const capitalized = words.filter((word) => /^\p{Lu}/u.test(word)).length;
  return capitalized >= 2 || /^[\p{Lu}\d&.-]{2,}$/u.test(words[0]);
}

function headerSignal(kind: DocumentSection['kind'], text: string): HeaderSignal | null {
  if (kind === 'experience') {
    if (EXPERIENCE_ROLE.test(text)) return 'role';
    if (EXPERIENCE_ORG.test(text) || isProperName(text)) return 'organization';
    return null;
  }

  if (kind === 'education') {
    const degree = EDUCATION_DEGREE.test(text);
    const institution = EDUCATION_INSTITUTION.test(text);
    if (degree && !institution) return 'degree';
    if (institution && !degree) return 'institution';
    if (degree && institution) return null;
    return isProperName(text) ? 'institution' : null;
  }

  if (kind === 'certifications') {
    const name = CERTIFICATION_NAME.test(text);
    const issuer = CERTIFICATION_ISSUER.test(text);
    if (name && !issuer) return 'certification';
    if (issuer && !name) return 'issuer';
    if (name && issuer) return null;
    return isProperName(text) ? 'issuer' : null;
  }

  return null;
}

/** Busca señales complementarias cerca del periodo. En PDFs es común que
 *  la empresa/institución y la fecha compartan la misma línea visual, o que
 *  existan líneas descriptivas entre la cabecera y el periodo. La unidad solo
 *  se considera fiable cuando hay dos señales distintas del tipo esperado. */
function validEntryHeaderIndexes(
  section: DocumentSection,
  periodIndex: number
): number[] | null {
  const candidates: Array<{ index: number; signal: HeaderSignal }> = [];
  for (let index = periodIndex; index >= 0 && candidates.length < 8; index -= 1) {
    const block = section.blocks[index];
    if (block.kind === 'list' || block.kind === 'table') break;
    if (index !== periodIndex && isPeriodAnchor(block)) break;
    if (!isHeaderText(block)) continue;
    if (
      section.kind === 'experience' || section.kind === 'education'
    ) {
      if (DESCRIPTION_MARKERS.test(block.text)) continue;
    } else if (CERTIFICATION_DESCRIPTION.test(block.text)) {
      continue;
    }
    const signal = headerSignal(section.kind, block.text);
    if (signal) candidates.push({ index, signal });
  }

  const expected = section.kind === 'experience'
    ? new Set<HeaderSignal>(['organization', 'role'])
    : section.kind === 'education'
      ? new Set<HeaderSignal>(['institution', 'degree'])
      : section.kind === 'certifications'
        ? new Set<HeaderSignal>(['certification', 'issuer'])
        : new Set<HeaderSignal>();
  const pairs: Array<{ indexes: number[]; distance: number }> = [];
  for (let left = 0; left < candidates.length; left += 1) {
    for (let right = left + 1; right < candidates.length; right += 1) {
      const a = candidates[left];
      const b = candidates[right];
      if (a.signal === b.signal || !expected.has(a.signal) || !expected.has(b.signal)) continue;
      pairs.push({
        indexes: [a.index, b.index].sort((x, y) => x - y),
        distance: Math.abs(a.index - b.index)
      });
    }
  }
  if (!pairs.length) return null;
  pairs.sort((a, b) => a.distance - b.distance);
  if (pairs.length > 1 && pairs[0].distance === pairs[1].distance) return null;
  return pairs[0].indexes;
}

function validEntryHeaders(
  section: DocumentSection,
  periodIndex: number
): boolean {
  return validEntryHeaderIndexes(section, periodIndex) !== null;
}

/** Una sección sin fechas puede seguir representar una única entrada si hay
 *  exactamente una pareja de señales complementarias cercanas. Varias parejas
 *  posibles dejan la relación ambigua y no se agrupan. */
function singleEntryHeaderIndexes(section: DocumentSection): number[] | null {
  const expected = section.kind === 'experience'
    ? new Set<HeaderSignal>(['organization', 'role'])
    : section.kind === 'education'
      ? new Set<HeaderSignal>(['institution', 'degree'])
      : section.kind === 'certifications'
        ? new Set<HeaderSignal>(['certification', 'issuer'])
        : new Set<HeaderSignal>();
  const candidates: Array<{ index: number; signal: HeaderSignal }> = [];
  section.blocks.forEach((block, index) => {
    if (!isHeaderText(block)) return;
    if (
      section.kind === 'experience' || section.kind === 'education'
    ) {
      if (DESCRIPTION_MARKERS.test(block.text)) return;
    } else if (CERTIFICATION_DESCRIPTION.test(block.text)) {
      return;
    }
    const signal = headerSignal(section.kind, block.text);
    if (signal) candidates.push({ index, signal });
  });

  const pairs: number[][] = [];
  for (let left = 0; left < candidates.length; left += 1) {
    for (let right = left + 1; right < candidates.length; right += 1) {
      const a = candidates[left];
      const b = candidates[right];
      if (a.signal === b.signal || !expected.has(a.signal) || !expected.has(b.signal)) continue;
      if (Math.abs(a.index - b.index) > 4) continue;
      pairs.push([a.index, b.index].sort((x, y) => x - y));
    }
  }
  return pairs.length === 1 ? pairs[0] : null;
}

/** Una única fecha no debe hacer que una segunda entrada sin fecha quede
 *  absorbida en la misma unidad. Para marcarla fiable, la pareja próxima al
 *  periodo debe ser también la única pareja complementaria de toda la sección. */
function hasSingleAnchoredEntry(
  section: DocumentSection,
  periodIndex: number
): boolean {
  const anchored = validEntryHeaderIndexes(section, periodIndex);
  const unique = singleEntryHeaderIndexes(section);
  return Boolean(
    anchored && unique &&
    anchored[0] === unique[0] &&
    anchored[1] === unique[1]
  );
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
    const anchored = periods.length === 1
      ? hasSingleAnchoredEntry(section, periods[0])
      : singleEntryHeaderIndexes(section) !== null;
    return [{
      blockIds: blockIds(section.blocks),
      reliability: exact && anchored ? 'reliable' : 'heuristic'
    }];
  }

  const starts: number[] = [];
  for (const periodIndex of periods) {
    const headers = validEntryHeaderIndexes(section, periodIndex);
    // Una entrada independiente necesita señales complementarias de cabecera.
    // La empresa/fecha pueden compartir línea y puede haber texto descriptivo.
    if (!headers) {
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
