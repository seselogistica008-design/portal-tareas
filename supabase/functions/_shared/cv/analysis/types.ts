/* Contratos de la fase 5A: validación determinista, contradicciones,
   advertencias y resumen seguro. No se persiste ni se conecta al flujo legacy. */

import type { CvFact } from '../facts/types.ts';

export type WarningSeverity = 'info' | 'warning' | 'error';

export type WarningCode =
  // Validación de hechos.
  | 'invalid_fact'
  | 'empty_fact_id'
  | 'duplicate_fact_id'
  | 'invalid_category'
  | 'invalid_field'
  | 'invalid_status'
  | 'empty_value'
  | 'value_too_long'
  | 'too_many_refs'
  | 'missing_evidence'
  | 'missing_unit'
  | 'unknown_block'
  | 'unknown_unit'
  | 'block_outside_unit'
  | 'incompatible_unit'
  | 'evidence_mismatch'
  | 'unsupported_value'
  | 'unit_not_reliable'
  | 'not_summarizable'
  // Contradicciones.
  | 'period_invalid'
  | 'period_conflict'
  | 'period_overlap'
  | 'incomplete_period'
  | 'field_conflict'
  | 'position_variation'
  | 'identity_conflict'
  | 'duplicate_value'
  // Resumen y orquestación.
  | 'summary_unavailable'
  | 'summary_insufficient'
  | 'professional_summary_fallback'
  | 'professional_summary_partial'
  | 'validation_failed';

export interface CvWarning {
  code: WarningCode;
  severity: WarningSeverity;
  message: string;
  factIds: string[];
  blockIds: string[];
  unitIds: string[];
}

/** `valid` puede usarse; `ambiguous` existe pero no confirma; `invalid` no
 *  cumple el contrato; `not_summarizable` es válido pero no debe ir al resumen
 *  (por ejemplo, contacto). */
export type FactValidity = 'valid' | 'ambiguous' | 'invalid' | 'not_summarizable';

export interface ValidatedFact {
  fact: CvFact;
  validity: FactValidity;
  issueCodes: WarningCode[];
}

export interface FactValidationResult {
  facts: ValidatedFact[];
  issues: CvWarning[];
}

export interface CvContradiction {
  code: WarningCode;
  severity: WarningSeverity;
  factIds: string[];
  unitIds: string[];
  /** Una contradicción bloqueante excluye sus hechos del resumen. */
  blocking: boolean;
}

export type SummaryStatus = 'ok' | 'partial' | 'insufficient';

export interface SummaryStatement {
  text: string;
  factIds: string[];
}

export type SummarySectionKind =
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications'
  | 'languages'
  | 'additional';

export interface SummarySection {
  kind: SummarySectionKind;
  heading: string;
  statements: SummaryStatement[];
}

export interface SafeSummary {
  status: SummaryStatus;
  sections: SummarySection[];
  /** Hechos usados en alguna afirmación, en orden de aparición. */
  factIds: string[];
  /** Todos los hechos de entrada que no se representaron en el resumen:
   *  inválidos, ambiguos, no resumibles, bloqueados por contradicción o
   *  válidos que no llegaron a una afirmación. */
  excludedFactIds: string[];
}

export type ProfessionalSummarySectionKind =
  | 'profile'
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications_languages'
  | 'additional'
  | 'missing_information';

export interface ProfessionalSummaryStatement {
  text: string;
  factIds: string[];
}

export interface ProfessionalSummarySection {
  kind: ProfessionalSummarySectionKind;
  heading: string;
  statements: ProfessionalSummaryStatement[];
}

/** Resumen profesional redactado a partir de hechos validados. `source`
 *  distingue la redacción asistida por IA del respaldo determinista.
 *  Las afirmaciones de las secciones narrativas siempre citan hechos;
 *  `missing_information` es una sección generada por el servidor con
 *  `factIds: []` para describir ausencias sin convertirlas en afirmaciones
 *  negativas sobre la persona. */
export interface ProfessionalSummary {
  status: SummaryStatus;
  source: 'ai' | 'deterministic';
  promptVersion: string;
  model?: string;
  sections: ProfessionalSummarySection[];
  factIds: string[];
  excludedFactIds: string[];
}

export interface CvAnalysisResult {
  facts: ValidatedFact[];
  contradictions: CvContradiction[];
  warnings: CvWarning[];
  summary: SafeSummary;
}
