/* Catálogo estático de advertencias. Los mensajes no interpolan texto del CV ni
   datos personales: solo describen el código. */

import type { CvWarning, WarningCode, WarningSeverity } from './types.ts';

const MESSAGES: Record<WarningCode, string> = {
  invalid_fact: 'Se descartó un hecho con forma inválida.',
  empty_fact_id: 'Un hecho no tiene identificador.',
  duplicate_fact_id: 'Hay hechos con el mismo identificador.',
  invalid_category: 'Un hecho usa una categoría no permitida.',
  invalid_field: 'Un hecho usa un campo no permitido para su categoría.',
  invalid_status: 'Un hecho usa un estado no permitido.',
  empty_value: 'Un hecho tiene un valor vacío.',
  value_too_long: 'Un hecho supera la longitud máxima del valor.',
  too_many_refs: 'Un hecho cita demasiados bloques.',
  missing_evidence: 'Un hecho no tiene evidencia.',
  missing_unit: 'Un hecho de una categoría que exige unidad no la indica.',
  unknown_block: 'Un hecho referencia un bloque inexistente.',
  unknown_unit: 'Un hecho referencia una unidad inexistente.',
  block_outside_unit: 'Un bloque citado no pertenece a la unidad indicada.',
  incompatible_unit: 'La categoría del hecho no es compatible con el tipo de unidad.',
  evidence_mismatch: 'La evidencia no coincide con los bloques o el documento.',
  unsupported_value: 'El valor no está respaldado por la evidencia reconstruida.',
  unit_not_reliable: 'La unidad de evidencia es heurística o no fiable.',
  not_summarizable: 'El hecho es válido pero no debe incluirse en el resumen.',
  period_invalid: 'Un periodo tiene un rango imposible.',
  period_conflict: 'Hay periodos distintos para una misma unidad.',
  period_overlap: 'Hay periodos que se superponen entre unidades.',
  incomplete_period: 'Un periodo está incompleto o es ambiguo.',
  field_conflict: 'Hay valores distintos para un mismo campo dentro de una unidad.',
  position_variation: 'Hay varios puestos en una misma unidad; puede ser un cambio legítimo.',
  identity_conflict: 'Hay nombres de candidato potencialmente incompatibles.',
  duplicate_value: 'Hay valores duplicados entre hechos.',
  summary_unavailable: 'No se pudo construir el resumen seguro.',
  summary_insufficient: 'No hay información suficiente para el resumen.',
  professional_summary_fallback: 'No se pudo generar el resumen profesional con IA; se conserva el resumen determinista de respaldo.',
  professional_summary_partial: 'El resumen profesional excluyó afirmaciones sin respaldo o dejó hechos sin representar.',
  validation_failed: 'Falló la validación del análisis.'
};

const SEVERITIES: Record<WarningCode, WarningSeverity> = {
  invalid_fact: 'error',
  empty_fact_id: 'error',
  duplicate_fact_id: 'error',
  invalid_category: 'error',
  invalid_field: 'error',
  invalid_status: 'error',
  empty_value: 'error',
  value_too_long: 'error',
  too_many_refs: 'error',
  missing_evidence: 'error',
  missing_unit: 'error',
  unknown_block: 'error',
  unknown_unit: 'error',
  block_outside_unit: 'error',
  incompatible_unit: 'error',
  evidence_mismatch: 'error',
  unsupported_value: 'error',
  unit_not_reliable: 'warning',
  not_summarizable: 'info',
  period_invalid: 'error',
  period_conflict: 'warning',
  period_overlap: 'info',
  incomplete_period: 'info',
  field_conflict: 'warning',
  position_variation: 'info',
  identity_conflict: 'info',
  duplicate_value: 'info',
  summary_unavailable: 'error',
  summary_insufficient: 'info',
  professional_summary_fallback: 'warning',
  professional_summary_partial: 'info',
  validation_failed: 'error'
};

export function severityFor(code: WarningCode): WarningSeverity {
  return SEVERITIES[code];
}

export function messageFor(code: WarningCode): string {
  return MESSAGES[code];
}

export function makeWarning(
  code: WarningCode,
  refs: { factIds?: string[]; blockIds?: string[]; unitIds?: string[] } = {}
): CvWarning {
  return {
    code,
    severity: severityFor(code),
    message: messageFor(code),
    factIds: refs.factIds || [],
    blockIds: refs.blockIds || [],
    unitIds: refs.unitIds || []
  };
}

/** Deduplica advertencias idénticas y conserva un orden estable por código. */
export function dedupeWarnings(warnings: CvWarning[]): CvWarning[] {
  const seen = new Set<string>();
  const result: CvWarning[] = [];
  for (const warning of warnings) {
    const key = [
      warning.code,
      warning.factIds.slice().sort().join(','),
      warning.blockIds.slice().sort().join(','),
      warning.unitIds.slice().sort().join(',')
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(warning);
  }
  return result.sort((left, right) =>
    left.code.localeCompare(right.code) ||
    left.factIds.join(',').localeCompare(right.factIds.join(','))
  );
}
