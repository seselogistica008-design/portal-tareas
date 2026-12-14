/* Orquestación determinista de la fase 5A. Cualquier fallo inesperado se
   convierte en un resultado seguro: se conservan los hechos disponibles como
   ambiguos, se advierte y el resumen queda insuficiente. */

import type { ReconstructedDocument } from '../document.ts';
import type { CvFact } from '../facts/types.ts';
import { detectContradictions } from './contradictions.ts';
import { buildSafeSummary, emptySummary } from './summary.ts';
import { projectFact, validateFacts } from './validate.ts';
import { dedupeWarnings, makeWarning } from './warnings.ts';
import type { CvAnalysisResult, CvWarning, SafeSummary } from './types.ts';

export function runCvAnalysis(
  facts: CvFact[],
  document: ReconstructedDocument
): CvAnalysisResult {
  try {
    const validation = validateFacts(facts, document);
    const contradictions = detectContradictions(validation.facts);

    const warnings: CvWarning[] = [...validation.issues];
    for (const contradiction of contradictions) {
      warnings.push(makeWarning(contradiction.code, {
        factIds: contradiction.factIds,
        unitIds: contradiction.unitIds
      }));
    }

    let summary: SafeSummary;
    try {
      summary = buildSafeSummary(validation.facts, contradictions);
    } catch {
      summary = emptySummary('insufficient');
      warnings.push(makeWarning('summary_unavailable'));
    }
    if (summary.status === 'insufficient') {
      warnings.push(makeWarning('summary_insufficient'));
    }

    return {
      facts: validation.facts,
      contradictions,
      warnings: dedupeWarnings(warnings),
      summary
    };
  } catch {
    const warnings: CvWarning[] = [makeWarning('validation_failed')];
    const projected: CvFact[] = [];

    for (const fact of Array.isArray(facts) ? facts : []) {
      if (!fact || typeof fact !== 'object' || Array.isArray(fact)) {
        warnings.push(makeWarning('invalid_fact'));
        continue;
      }
      const factId = typeof fact.id === 'string' ? fact.id.trim() : '';
      if (!factId) {
        warnings.push(makeWarning('empty_fact_id'));
        continue;
      }
      const blockIds = Array.isArray(fact.blockIds)
        ? fact.blockIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
      projected.push(projectFact(
        fact,
        factId,
        typeof fact.field === 'string' ? fact.field.trim() : '',
        typeof fact.value === 'string' ? fact.value.trim() : '',
        blockIds,
        typeof fact.profileValue === 'string' ? fact.profileValue.trim() : undefined
      ));
    }

    const idCounts = new Map<string, number>();
    for (const fact of projected) {
      idCounts.set(fact.id, (idCounts.get(fact.id) || 0) + 1);
    }
    for (const [id, count] of idCounts) {
      if (count > 1) {
        warnings.push(makeWarning('duplicate_fact_id', { factIds: [id] }));
      }
    }

    const safeFacts = projected
      .filter((fact) => idCounts.get(fact.id) === 1)
      .map((fact) => ({
        fact,
        validity: 'ambiguous' as const,
        issueCodes: ['validation_failed' as const]
      }));
    const excludedFactIds = safeFacts.map((entry) => entry.fact.id);

    return {
      facts: safeFacts,
      contradictions: [],
      warnings: dedupeWarnings(warnings),
      summary: { ...emptySummary('insufficient'), excludedFactIds }
    };
  }
}
