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
    const safeFacts = (Array.isArray(facts) ? facts : [])
      .filter((fact): fact is CvFact =>
        Boolean(fact) && typeof fact === 'object' && !Array.isArray(fact)
      )
      .map((fact) => {
        const blockIds = Array.isArray(fact.blockIds)
          ? fact.blockIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
          : [];
        return {
          fact: projectFact(
            fact,
            typeof fact.id === 'string' ? fact.id.trim() : '',
            typeof fact.field === 'string' ? fact.field.trim() : '',
            typeof fact.value === 'string' ? fact.value.trim() : '',
            blockIds
          ),
          validity: 'ambiguous' as const,
          issueCodes: ['validation_failed' as const]
        };
      });
    const excludedFactIds = Array.from(new Set(
      safeFacts.map((entry) => entry.fact.id).filter(Boolean)
    ));

    return {
      facts: safeFacts,
      contradictions: [],
      warnings: [makeWarning('validation_failed')],
      summary: { ...emptySummary('insufficient'), excludedFactIds }
    };
  }
}
