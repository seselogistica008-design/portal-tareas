/* Validación determinista de hechos normalizados (fase 5A).
   No repite la validación de la respuesta del modelo de la fase 3: aquí se
   comprueba la consistencia interna del CvFact[] ya construido contra el
   documento reconstruido. */

import type { DocumentBlock, DocumentUnit, ReconstructedDocument } from '../document.ts';
import { supportsVerifiedSplitIdentity } from '../document.ts';
import {
  CATEGORIES_WITH_REQUIRED_UNIT,
  FACT_CATEGORIES,
  FACT_CATEGORY_FIELDS,
  FACT_COMPATIBLE_UNIT_KINDS,
  MAX_FACT_BLOCK_REFS,
  MAX_FACT_VALUE_CHARS,
  isSafeProfileValue,
  usesProfileValue
} from '../facts/types.ts';
import type { CvFact, FactCategory } from '../facts/types.ts';
import { dedupeWarnings, makeWarning, severityFor } from './warnings.ts';
import type {
  CvWarning,
  FactValidity,
  FactValidationResult,
  ValidatedFact,
  WarningCode
} from './types.ts';

function canonical(value: string): string {
  return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function normalized(value: string): string {
  return canonical(value).toLocaleLowerCase('es');
}

function isTokenChar(char: string): boolean {
  return char.length > 0 && /[\p{L}\p{N}+#_]/u.test(char);
}

/** Exige una aparición literal del valor y evita aceptar subcadenas dentro de
 *  tokens mayores (por ejemplo, `SQL` en `MySQL`, `C` en `C++` o `SQL_Server`). */
function supportedBy(value: string, text: string): boolean {
  const target = normalized(value);
  if (!target) return false;
  const source = normalized(text);
  if (source === target) return true;

  const startsToken = isTokenChar(target[0]);
  const endsToken = isTokenChar(target[target.length - 1]);
  let index = source.indexOf(target);
  while (index !== -1) {
    const before = index === 0 ? '' : source[index - 1];
    const after = source[index + target.length] || '';
    const leftOk = !startsToken || !isTokenChar(before);
    const rightOk = !endsToken || !isTokenChar(after);
    if (leftOk && rightOk) return true;
    index = source.indexOf(target, index + 1);
  }
  return false;
}

function safeEvidence(evidence: unknown): CvFact['evidence'] {
  if (!Array.isArray(evidence)) return [];
  const result: CvFact['evidence'] = [];
  for (const entry of evidence) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const blockId = typeof record.blockId === 'string' ? record.blockId : '';
    if (!blockId) continue;
    result.push({
      blockId,
      page: typeof record.page === 'number' && Number.isFinite(record.page) ? record.page : 0,
      section: typeof record.section === 'string' ? record.section : null,
      // La validación admite texto coercible; la proyección conserva esa
      // misma representación para que la evidencia no quede vacía.
      text: typeof record.text === 'string'
        ? record.text
        : record.text === null || record.text === undefined
          ? ''
          : String(record.text)
    });
  }
  return result;
}

/** Proyecta el hecho a las propiedades del contrato: la salida no arrastra
 *  claves arbitrarias que pudieran venir de la entrada. También se usa en la
 *  ruta de fallo del pipeline. */
export function projectFact(
  fact: CvFact,
  factId: string,
  field: string,
  value: string,
  blockIds: string[],
  profileValue?: string | null
): CvFact {
  const category = fact.category as FactCategory;
  const projected: CvFact = {
    id: factId,
    category: FACT_CATEGORIES.includes(category) ? category : 'additional',
    field,
    value,
    status: fact.status === 'explicit' ? 'explicit' : 'ambiguous',
    unitId: typeof fact.unitId === 'string' && fact.unitId ? fact.unitId : null,
    blockIds: blockIds.slice(),
    evidence: safeEvidence(fact.evidence)
  };
  if (
    usesProfileValue(projected.category, field) &&
    typeof profileValue === 'string' &&
    profileValue.trim() &&
    isSafeProfileValue(projected.category, field, value, profileValue.trim())
  ) {
    projected.profileValue = profileValue.trim().slice(0, MAX_FACT_VALUE_CHARS);
  }
  return projected;
}

function blockText(block: DocumentBlock): string {
  if (block.text) return block.text;
  if (block.kind === 'table' && block.rows) {
    return block.rows.map((row) => row.join(' | ')).join('\n');
  }
  if (block.kind === 'list' && block.items) return block.items.join('\n');
  return '';
}

function indexDocument(document: ReconstructedDocument) {
  const blocks = new Map<string, DocumentBlock>();
  for (const block of document.blocks) {
    if (block.id) blocks.set(block.id, block);
  }

  const units = new Map<string, DocumentUnit>();
  const blockUnits = new Map<string, string[]>();
  for (const unit of document.units) {
    if (!unit.id) continue;
    units.set(unit.id, unit);
    for (const blockId of unit.blockIds) {
      const current = blockUnits.get(blockId) || [];
      current.push(unit.id);
      blockUnits.set(blockId, current);
    }
  }

  return { blocks, units, blockUnits };
}

export function validateFacts(
  facts: CvFact[],
  document: ReconstructedDocument
): FactValidationResult {
  const index = indexDocument(document);
  const issues: CvWarning[] = [];
  const source = Array.isArray(facts) ? facts : [];

  // Primer recorrido: un ID repetido no es inequívoco para ninguno de sus
  // hechos, así que todos se invalidan (no solo el segundo).
  const idCounts = new Map<string, number>();
  for (const fact of source) {
    const id = typeof fact?.id === 'string' ? fact.id.trim() : '';
    if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }

  const validated: ValidatedFact[] = [];

  for (const fact of source) {
    if (!fact || typeof fact !== 'object' || Array.isArray(fact)) {
      issues.push(makeWarning('invalid_fact'));
      continue;
    }
    const codes: WarningCode[] = [];
    const factId = typeof fact?.id === 'string' ? fact.id.trim() : '';
    const blockIds = Array.isArray(fact?.blockIds)
      ? fact.blockIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    const unitIds = typeof fact?.unitId === 'string' && fact.unitId ? [fact.unitId] : [];
    const add = (code: WarningCode) => {
      codes.push(code);
      issues.push(makeWarning(code, {
        factIds: factId ? [factId] : [],
        blockIds,
        unitIds
      }));
    };

    if (!factId) {
      add('empty_fact_id');
    } else if ((idCounts.get(factId) || 0) > 1) {
      add('duplicate_fact_id');
    }

    const category = fact?.category as FactCategory;
    const categoryValid = FACT_CATEGORIES.includes(category);
    if (!categoryValid) add('invalid_category');

    const field = typeof fact?.field === 'string' ? fact.field.trim() : '';
    if (categoryValid && !FACT_CATEGORY_FIELDS[category].includes(field)) add('invalid_field');

    const value = typeof fact?.value === 'string' ? fact.value.trim() : '';
    if (!value) add('empty_value');
    else if (value.length > MAX_FACT_VALUE_CHARS) add('value_too_long');

    // `profile_value` solo se considera en campos genéricos traducibles; en
    // los protegidos (nombres, empresas, instituciones, fechas, certificaciones,
    // productos/tecnologías) se ignora y se conserva `value`. `null` es ausencia
    // válida de traducción.
    const allowsProfileValue = categoryValid && usesProfileValue(category, field);
    const profileValue = allowsProfileValue && typeof fact?.profileValue === 'string'
      ? fact.profileValue.trim()
      : '';
    if (
      allowsProfileValue &&
      fact?.profileValue !== undefined &&
      fact?.profileValue !== null
    ) {
      if (!profileValue) add('empty_value');
      else if (profileValue.length > MAX_FACT_VALUE_CHARS) add('value_too_long');
    }
    const safeProfileValue = allowsProfileValue &&
      profileValue &&
      profileValue.length <= MAX_FACT_VALUE_CHARS &&
      isSafeProfileValue(category, field, value, profileValue)
      ? profileValue
      : '';

    if (fact?.status !== 'explicit' && fact?.status !== 'ambiguous') add('invalid_status');

    if (!blockIds.length) add('missing_evidence');
    if (blockIds.length > MAX_FACT_BLOCK_REFS) add('too_many_refs');
    if (new Set(blockIds).size !== blockIds.length) add('evidence_mismatch');
    for (const blockId of blockIds) {
      if (!index.blocks.has(blockId)) add('unknown_block');
    }

    const evidence = Array.isArray(fact?.evidence) ? fact.evidence : [];
    if (!evidence.length) add('missing_evidence');

    const evidenceBlocks = new Set(
      evidence
        .map((entry) => (typeof entry?.blockId === 'string' ? entry.blockId : ''))
        .filter(Boolean)
    );
    if (
      evidenceBlocks.size !== new Set(blockIds).size ||
      blockIds.some((blockId) => !evidenceBlocks.has(blockId))
    ) {
      add('evidence_mismatch');
    }

    for (const entry of evidence) {
      const block = typeof entry?.blockId === 'string' ? index.blocks.get(entry.blockId) : undefined;
      if (!block) {
        add('unknown_block');
        continue;
      }
      if (!blockIds.includes(entry.blockId)) add('evidence_mismatch');
      if (canonical(entry.text) !== canonical(blockText(block))) add('evidence_mismatch');
      if (entry.page !== block.page) add('evidence_mismatch');
    }

    let associatedUnitIds: string[] = [];
    if (typeof fact?.unitId === 'string' && fact.unitId) {
      const unit = index.units.get(fact.unitId);
      if (!unit) {
        add('unknown_unit');
      } else {
        associatedUnitIds = [unit.id];
        if (categoryValid && !FACT_COMPATIBLE_UNIT_KINDS[category].includes(unit.kind)) {
          add('incompatible_unit');
        }
        for (const blockId of blockIds) {
          if (!unit.blockIds.includes(blockId)) add('block_outside_unit');
        }
      }
    } else if (categoryValid && CATEGORIES_WITH_REQUIRED_UNIT.includes(category)) {
      add('missing_unit');
    } else {
      associatedUnitIds = Array.from(new Set(
        blockIds.flatMap((blockId) => index.blockUnits.get(blockId) || [])
      ));
      for (const unitId of associatedUnitIds) {
        const unit = index.units.get(unitId);
        if (unit && categoryValid && !FACT_COMPATIBLE_UNIT_KINDS[category].includes(unit.kind)) {
          add('incompatible_unit');
        }
      }
    }

    if (associatedUnitIds.some((unitId) => index.units.get(unitId)?.reliability !== 'reliable')) {
      add('unit_not_reliable');
    }

    if (value) {
      const splitIdentity = category === 'identity' && field === 'full_name' && fact.unitId === null &&
        supportsVerifiedSplitIdentity(document, value, blockIds);
      const supported = splitIdentity || evidence.some((entry) => supportedBy(value, entry?.text || ''));
      if (!supported) add('unsupported_value');
    }

    if (category === 'identity' && ['email', 'phone', 'location'].includes(field)) {
      add('not_summarizable');
    }

    const uniqueCodes = Array.from(new Set(codes));
    const hasError = uniqueCodes.some((code) => severityFor(code) === 'error');
    let validity: FactValidity;
    if (hasError) {
      validity = 'invalid';
    } else if (fact?.status === 'ambiguous' || uniqueCodes.includes('unit_not_reliable')) {
      validity = 'ambiguous';
    } else if (uniqueCodes.includes('not_summarizable')) {
      validity = 'not_summarizable';
    } else {
      validity = 'valid';
    }

    validated.push({
      fact: projectFact(fact, factId, field, value, blockIds, safeProfileValue || undefined),
      validity,
      issueCodes: uniqueCodes
    });
  }

  return { facts: validated, issues: dedupeWarnings(issues) };
}
