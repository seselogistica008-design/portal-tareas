/* Validación local de la respuesta de hechos. La evidencia textual se
   reconstruye desde el documento; nunca se acepta texto del proveedor. */

import { AiError } from '../../errors.ts';
import type { DocumentBlock, DocumentSection, DocumentUnit, ReconstructedDocument } from '../document.ts';
import {
  CATEGORIES_WITH_REQUIRED_UNIT,
  FACT_CATEGORIES,
  FACT_CATEGORY_FIELDS,
  FACT_COMPATIBLE_UNIT_KINDS,
  MAX_FACTS,
  MAX_FACT_BLOCK_ID_CHARS,
  MAX_FACT_BLOCK_REFS,
  MAX_FACT_UNIT_ID_CHARS,
  MAX_FACT_VALUE_CHARS,
  isSafeProfileValue,
  usesProfileValue
} from './types.ts';
import type { CvFact, CvFactEvidence, FactCategory, FactStatus } from './types.ts';

const TOP_LEVEL_KEYS = ['facts', 'professional_summary'];
const VISUAL_TOP_LEVEL_KEYS = [...TOP_LEVEL_KEYS, 'visual_pages'];
const REQUIRED_FACT_KEYS = ['category', 'field', 'value', 'status', 'unit_id', 'block_ids'];
const FACT_KEYS = [...REQUIRED_FACT_KEYS, 'profile_value', 'source_id'];

// Closed diagnostic reasons, never evidence, source IDs or provider text.
export type FactRejectionReason =
  | 'shape' | 'source_id' | 'category' | 'field' | 'block_missing'
  | 'unit_missing' | 'unit_required' | 'unit_kind' | 'unit_membership'
  | 'empty_evidence' | 'literal_mismatch' | 'duplicate_conflict';

class FactValidationError extends AiError {
  readonly reason: FactRejectionReason;
  constructor(reason: FactRejectionReason) {
    super('schema_invalid');
    this.reason = reason;
  }
}

function fail(reason: FactRejectionReason = 'shape'): never {
  throw new FactValidationError(reason);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(record);
  return keys.length === allowed.length && keys.every((key) => allowed.includes(key));
}

function hasFactKeys(record: Record<string, unknown>): boolean {
  const keys = Object.keys(record);
  return REQUIRED_FACT_KEYS.every((key) => keys.includes(key)) &&
    keys.every((key) => FACT_KEYS.includes(key));
}

function readString(value: unknown, maxLength: number, allowEmpty = false): string {
  if (typeof value !== 'string') fail();
  const text = value.trim();
  if (!allowEmpty && !text) fail();
  if (text.length > maxLength) fail();
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) fail();
  return text;
}

function readStatus(value: unknown): FactStatus {
  if (value !== 'explicit' && value !== 'ambiguous') fail();
  return value;
}

function readUnitId(value: unknown): string | null {
  if (value === null) return null;
  return readString(value, MAX_FACT_UNIT_ID_CHARS);
}

function readBlockIds(value: unknown): string[] {
  if (!Array.isArray(value)) fail();
  if (value.length < 1 || value.length > MAX_FACT_BLOCK_REFS) fail();
  const ids = value.map((id) => readString(id, MAX_FACT_BLOCK_ID_CHARS));
  if (new Set(ids).size !== ids.length) fail();
  return ids;
}

function evidenceText(block: DocumentBlock): string {
  if (block.text) return block.text;
  if (block.kind === 'table' && block.rows) {
    return block.rows.map((row) => row.join(' | ')).join('\n');
  }
  if (block.kind === 'list' && block.items) return block.items.join('\n');
  return '';
}

function normalizeEvidence(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('es');
}

function collectDocumentIndex(document: ReconstructedDocument) {
  const blocks = new Map<string, DocumentBlock>();
  for (const block of document.blocks) {
    if (!block.id) continue;
    if (blocks.has(block.id)) fail();
    blocks.set(block.id, block);
  }

  const units = new Map<string, DocumentUnit>();
  const blockUnits = new Map<string, string[]>();
  for (const unit of document.units) {
    if (!unit.id || units.has(unit.id)) fail();
    units.set(unit.id, unit);
    for (const blockId of unit.blockIds) {
      const current = blockUnits.get(blockId) || [];
      current.push(unit.id);
      blockUnits.set(blockId, current);
    }
  }

  const sections = new Map<string, DocumentSection>();
  for (const section of document.sections) {
    for (const block of section.blocks) {
      if (block.id && !sections.has(block.id)) sections.set(block.id, section);
    }
  }

  return { blocks, units, blockUnits, sections };
}

export function validateFactsResponse(
  value: unknown,
  document: ReconstructedDocument
): CvFact[] {
  if (!isRecord(value) || (!hasExactKeys(value, ['facts']) && !hasExactKeys(value, TOP_LEVEL_KEYS) && !hasExactKeys(value, VISUAL_TOP_LEVEL_KEYS))) fail();
  if (!Array.isArray(value.facts)) fail();
  if (value.facts.length > MAX_FACTS) fail();

  const index = collectDocumentIndex(document);
  const seen = new Set<string>();
  const facts: CvFact[] = [];

  for (const raw of value.facts) {
    if (!isRecord(raw) || !hasFactKeys(raw)) fail();

    if (raw.source_id !== undefined) {
      const sourceId = readString(raw.source_id, 40);
      if (!/^x[1-9][0-9]*$/.test(sourceId)) fail('source_id');
    }
    const category = raw.category;
    if (typeof category !== 'string' || !FACT_CATEGORIES.includes(category as FactCategory)) {
      fail('category');
    }
    const factCategory = category as FactCategory;

    const field = readString(raw.field, 80);
    if (!FACT_CATEGORY_FIELDS[factCategory].includes(field)) fail('field');

    const factValue = readString(raw.value, MAX_FACT_VALUE_CHARS);
    const profileValue = Object.prototype.hasOwnProperty.call(raw, 'profile_value') &&
      raw.profile_value !== null
      ? readString(raw.profile_value, MAX_FACT_VALUE_CHARS)
      : null;
    let status = readStatus(raw.status);
    const unitId = readUnitId(raw.unit_id);
    const blockIds = readBlockIds(raw.block_ids);

    const referenced: DocumentBlock[] = [];
    for (const blockId of blockIds) {
      const block = index.blocks.get(blockId);
      if (!block) fail('block_missing');
      referenced.push(block);
    }

    let associatedUnitIds: string[] = [];

    if (unitId !== null) {
      const unit = index.units.get(unitId);
      if (!unit) fail('unit_missing');
      if (!FACT_COMPATIBLE_UNIT_KINDS[factCategory].includes(unit.kind)) fail('unit_kind');
      for (const blockId of blockIds) {
        if (!unit.blockIds.includes(blockId)) fail('unit_membership');
      }
      associatedUnitIds = [unitId];
    } else if (CATEGORIES_WITH_REQUIRED_UNIT.includes(factCategory)) {
      fail('unit_required');
    } else {
      associatedUnitIds = Array.from(new Set(
        blockIds.flatMap((blockId) => index.blockUnits.get(blockId) || [])
      ));
      // Si el bloque pertenece a una unidad, su tipo también debe ser
      // compatible. Si no hay unidad asociada, no se inventa una.
      for (const id of associatedUnitIds) {
        const unit = index.units.get(id);
        if (unit && !FACT_COMPATIBLE_UNIT_KINDS[factCategory].includes(unit.kind)) {
          fail('unit_kind');
        }
      }
    }

    // Una unidad heurística o no fiable puede respaldar el texto, pero no
    // convertir el hecho en confirmado.
    if (status === 'explicit') {
      if (associatedUnitIds.some((id) => index.units.get(id)?.reliability !== 'reliable')) {
        status = 'ambiguous';
      }
    }

    const evidence: CvFactEvidence[] = referenced.map((block) => {
      const text = evidenceText(block);
      if (!text) fail('empty_evidence');
      return {
        blockId: block.id as string,
        page: block.page,
        section: index.sections.get(block.id as string)?.title || null,
        text
      };
    });

    // El valor completo debe aparecer en al menos un bloque individual. No se
    // concatenan bloques: eso permitiría construir valores artificialmente.
    const normalizedValue = normalizeEvidence(factValue);
    if (!evidence.some((entry) => normalizeEvidence(entry.text).includes(normalizedValue))) {
      fail('literal_mismatch');
    }

    const duplicateKey = [
      factCategory,
      field,
      factValue.toLocaleLowerCase('es'),
      status,
      unitId || '',
      blockIds.slice().sort().join(',')
    ].join('|');
    if (seen.has(duplicateKey)) continue;
    seen.add(duplicateKey);

    const fact: CvFact = {
      id: `f${facts.length + 1}`,
      category: factCategory,
      field,
      value: factValue,
      status,
      unitId,
      blockIds,
      evidence
    };
    // Solo los campos genéricos consumen `profile_value`. `null`, la ausencia
    // o una traducción que no supera la comprobación de fidelidad se descartan
    // para conservar siempre `value` (texto original).
    if (
      profileValue !== null &&
      usesProfileValue(factCategory, field) &&
      isSafeProfileValue(factCategory, field, factValue, profileValue)
    ) {
      fact.profileValue = profileValue;
    }
    facts.push(fact);
  }

  return facts;
}


/**
 * Valida cada hecho de forma independiente. Una sola referencia incorrecta o
 * un campo semánticamente inválido no debe descartar todos los hechos válidos
 * del CV. La evidencia de cada hecho aceptado sigue pasando por el validador
 * estricto original; los hechos inválidos se excluyen, nunca se "corrigen".
 */
/**
 * Compact visual pilot only. The provider guesses unit IDs before the server
 * constructs them. Recover a wrong ID only when every cited block belongs
 * to one unique reliable compatible unit, and the original strict validator
 * accepts the unchanged literal and all evidence. Do not move facts that
 * already pass validation, merge blocks, or guess a missing unit.
 */
export function reconcileVisualUnitReferences(
  rawFacts: unknown, document: ReconstructedDocument
): { facts: unknown; recovered: number } {
  if (!Array.isArray(rawFacts) || rawFacts.length > MAX_FACTS) return { facts: rawFacts, recovered: 0 };
  let recovered = 0;
  const facts = rawFacts.map((raw: unknown) => {
    if (!isRecord(raw) || !hasFactKeys(raw) ||
        (raw.category !== 'experience' && raw.category !== 'education') ||
        typeof raw.unit_id !== 'string' || !/^u[1-9][0-9]*$/.test(raw.unit_id)) return raw;
    try {
      if (validateFactsResponse({ facts: [raw] }, document).length === 1) return raw;
    } catch (error) {
      if (!(error instanceof AiError) || error.code !== 'schema_invalid') throw error;
    }
    if (!Array.isArray(raw.block_ids) || !raw.block_ids.length ||
        raw.block_ids.some((id) => typeof id !== 'string')) return raw;
    const blocks = raw.block_ids as string[];
    const category = raw.category;
    const matching = document.units.filter((unit) =>
      FACT_COMPATIBLE_UNIT_KINDS[category].includes(unit.kind) &&
      blocks.every((id) => unit.blockIds.includes(id))
    );
    if (matching.length !== 1 || matching[0].reliability !== 'reliable' ||
        matching[0].id === raw.unit_id) return raw;
    // Reject any competing compatible unit that shares a cited block.
    if (document.units.some((unit) => unit.id !== matching[0].id &&
        FACT_COMPATIBLE_UNIT_KINDS[category].includes(unit.kind) &&
        blocks.some((id) => unit.blockIds.includes(id)))) return raw;
    const corrected = { ...raw, unit_id: matching[0].id };
    try {
      if (validateFactsResponse({ facts: [corrected] }, document).length !== 1) return raw;
    } catch (error) {
      if (!(error instanceof AiError) || error.code !== 'schema_invalid') throw error;
      return raw;
    }
    recovered += 1;
    return corrected;
  });
  return { facts, recovered };
}

export interface ValidatedFactsResponse {
  facts: CvFact[];
  professionalSummary: unknown;
}

const SUMMARY_SECTION_KEYS = [
  'profile', 'experience', 'education', 'skills', 'certifications_languages', 'additional'
] as const;

function remapSummaryFactIds(value: unknown, sourceToFact: Map<string, string>): unknown {
  if (!isRecord(value) || !hasExactKeys(value, [...SUMMARY_SECTION_KEYS])) return value;
  const mapped: Record<string, unknown> = {};
  for (const section of SUMMARY_SECTION_KEYS) {
    const entries = value[section];
    if (!Array.isArray(entries) || entries.length > 12) {
      mapped[section] = entries;
      continue;
    }
    mapped[section] = entries.map((entry) => {
      if (!isRecord(entry) || !Array.isArray(entry.fact_ids)) return entry;
      return {
        ...entry,
        fact_ids: entry.fact_ids.map((id) =>
          typeof id === 'string' ? (sourceToFact.get(id) || id) : id
        )
      };
    });
  }
  return mapped;
}

/**
 * Valida cada hecho de forma independiente y remapea las referencias xN del
 * proveedor a IDs internos fN. El resumen permanece temporal: solo se devuelve
 * para validarlo en memoria contra los hechos que sobrevivieron.
 */
export function validateFactsAndSummaryResponse(
  value: unknown,
  document: ReconstructedDocument,
  acceptedSourceIds?: Map<string, string>,
  rejectedSourceReasons?: Map<string, FactRejectionReason>
): ValidatedFactsResponse {
  if (!isRecord(value) || (!hasExactKeys(value, ['facts']) && !hasExactKeys(value, TOP_LEVEL_KEYS) && !hasExactKeys(value, VISUAL_TOP_LEVEL_KEYS))) fail();
  if (!Array.isArray(value.facts) || value.facts.length > MAX_FACTS) fail();

  validateFactsResponse({ facts: [] }, document);

  const facts: CvFact[] = [];
  const sourceToFact = new Map<string, string>();
  acceptedSourceIds?.clear();
  rejectedSourceReasons?.clear();
  const seen = new Map<string, CvFact>();
  const aliases = new Map<string, string>();
  const occurrences = new Map<string, number>();
  const hasSummary = Object.prototype.hasOwnProperty.call(value, 'professional_summary');
  for (let index = 0; index < value.facts.length; index += 1) {
    const entry = value.facts[index];
    if (!isRecord(entry)) continue;
    const id = typeof entry.source_id === 'string'
      ? entry.source_id.trim()
      : !hasSummary ? `x${index + 1}` : null;
    if (id !== null) occurrences.set(id, (occurrences.get(id) || 0) + 1);
  }
  for (let index = 0; index < value.facts.length; index += 1) {
    const original = value.facts[index];
    let diagnosticSourceId: string | undefined;
    try {
      if (!isRecord(original)) continue;
      const raw = !hasSummary && typeof original.source_id !== 'string'
        ? { ...original, source_id: `x${index + 1}` }
        : original;
      const sourceId = readString(raw.source_id, 40);
      diagnosticSourceId = sourceId;
      if (!/^x[1-9][0-9]*$/.test(sourceId) || sourceToFact.has(sourceId)) continue;
      const validated = validateFactsResponse({ facts: [raw] }, document)[0];
      if (!validated) continue;

      const duplicateKey = [
        validated.category,
        validated.field,
        validated.value.toLocaleLowerCase('es'),
        validated.status,
        validated.unitId || '',
        validated.blockIds.slice().sort().join(',')
      ].join('|');
      const prior = seen.get(duplicateKey);
      if (prior) {
        // Only alias an identical validated fact, never a conflicting ID.
        if (occurrences.get(sourceId) === 1 &&
            prior.category === validated.category && prior.field === validated.field &&
            prior.value === validated.value && prior.status === validated.status &&
            prior.unitId === validated.unitId &&
            (prior.profileValue ?? null) === (validated.profileValue ?? null) &&
            prior.blockIds.length === validated.blockIds.length &&
            prior.blockIds.every((id) => validated.blockIds.includes(id))) {
          aliases.set(sourceId, prior.id);
        } else if (occurrences.get(sourceId) === 1) {
          rejectedSourceReasons?.set(sourceId, 'duplicate_conflict');
        }
        continue;
      }

      const fact = { ...validated, id: `f${facts.length + 1}` };
      facts.push(fact);
      seen.set(duplicateKey, fact);
      sourceToFact.set(sourceId, fact.id);
    } catch (error) {
      if (error instanceof AiError && error.code === 'schema_invalid') {
        if (diagnosticSourceId && occurrences.get(diagnosticSourceId) === 1) {
          rejectedSourceReasons?.set(diagnosticSourceId, error instanceof FactValidationError ? error.reason : 'shape');
        }
        continue;
      }
      throw error;
    }
  }

  // Optional in-memory mapping for additional outputs of the same request.
  // The historical return shape and validation are unchanged.
  for (const [sourceId, factId] of sourceToFact) {
    if (occurrences.get(sourceId) === 1) acceptedSourceIds?.set(sourceId, factId);
  }
  // Only the unified chat mapping gets aliases. Facts and the original
  // professional_summary mapping retain exactly their historical behavior.
  for (const [sourceId, factId] of aliases) {
    if (!sourceToFact.has(sourceId) && occurrences.get(sourceId) === 1) acceptedSourceIds?.set(sourceId, factId);
  }
  return {
    facts,
    professionalSummary: Object.prototype.hasOwnProperty.call(value, 'professional_summary')
      ? remapSummaryFactIds(value.professional_summary, sourceToFact)
      : null
  };
}

/** Compatibilidad de la API interna anterior: devuelve solo hechos validados. */
export function validateFactsResponseSafely(
  value: unknown,
  document: ReconstructedDocument
): CvFact[] {
  if (!isRecord(value)) fail();
  const normalized = hasExactKeys(value, ['facts']) && Array.isArray(value.facts)
    ? {
        facts: value.facts.map((fact, index) =>
          isRecord(fact) && typeof fact.source_id !== 'string'
            ? { ...fact, source_id: `x${index + 1}` }
            : fact
        )
      }
    : value;
  return validateFactsAndSummaryResponse(normalized, document).facts;
}
