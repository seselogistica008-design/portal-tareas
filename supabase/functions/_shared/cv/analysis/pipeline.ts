/* Orquestación determinista de la fase 5A. Cualquier fallo inesperado se
   convierte en un resultado seguro: se conservan los hechos disponibles como
   ambiguos, se advierte y el resumen queda insuficiente. */

import type { ReconstructedDocument } from '../document.ts';
import type { CvFact } from '../facts/types.ts';
import { detectContradictions } from './contradictions.ts';
import { buildSafeSummary, emptySummary } from './summary.ts';
import { validateFacts } from './validate.ts';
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
    const safeFacts = (Array.isArray(facts) ? facts : []).map((fact) => ({
      fact,
      validity: 'ambiguous' as const,
      issueCodes: ['validation_failed' as const]
    }));

    return {
      facts: safeFacts,
      contradictions: [],
      warnings: [makeWarning('validation_failed')],
      summary: emptySummary('insufficient')
    };
  }
}
