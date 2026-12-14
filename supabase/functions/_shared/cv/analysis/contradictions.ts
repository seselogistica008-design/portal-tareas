/* Detección conservadora de contradicciones (fase 5A). Sin IA y sin completar
   fechas: solo compara valores ya validados y explica cada advertencia. */

import { severityFor } from './warnings.ts';
import type { CvContradiction, ValidatedFact, WarningCode } from './types.ts';

interface ParsedPeriod {
  start: number | null;
  end: number | null;
  openEnd: boolean;
  precision: 'year' | 'month' | 'unknown';
  /** Ambos extremos tienen mes identificable. */
  monthComparable: boolean;
}

const MONTHS: Record<string, number> = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6,
  jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12
};

function normalized(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePeriod(raw: string): ParsedPeriod {
  const text = normalized(raw);
  const years: Array<{ value: number; index: number }> = [];
  const yearToken = /\b(19|20)\d{2}\b/g;
  let match: RegExpExecArray | null;
  while ((match = yearToken.exec(text)) !== null) {
    years.push({ value: Number(match[0]), index: match.index });
  }

  const months: Array<{ value: number; index: number }> = [];
  const monthToken = /\b(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)\b/g;
  while ((match = monthToken.exec(text)) !== null) {
    months.push({ value: MONTHS[match[1]], index: match.index });
  }

  const openEnd = /\b(actual|presente|hoy|vigente)\b/.test(text);
  if (!years.length) {
    return {
      start: null,
      end: null,
      openEnd,
      precision: 'unknown',
      monthComparable: false
    };
  }

  // Cada mes se asigna al año más cercano y no se reutiliza: el mes inicial no
  // se copia al extremo final.
  const assigned = new Map<number, number>();
  for (const month of months) {
    let best = -1;
    let bestDistance = Infinity;
    years.forEach((year, index) => {
      if (assigned.has(index)) return;
      const distance = Math.abs(month.index - year.index);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    if (best >= 0) assigned.set(best, month.value);
  }

  const toMonths = (year: number, month: number | null) =>
    year * 12 + ((month || 1) - 1);
  const startMonth = assigned.has(0) ? assigned.get(0) as number : null;
  const endMonth = years.length >= 2 && assigned.has(1) ? assigned.get(1) as number : null;

  if (years.length === 1) {
    return {
      start: toMonths(years[0].value, startMonth),
      end: null,
      openEnd,
      precision: startMonth ? 'month' : 'year',
      monthComparable: false
    };
  }

  return {
    start: toMonths(years[0].value, startMonth),
    end: toMonths(years[1].value, endMonth),
    openEnd: false,
    precision: startMonth !== null && endMonth !== null ? 'month' : 'year',
    monthComparable: startMonth !== null && endMonth !== null
  };
}

function rangesOverlap(left: ParsedPeriod, right: ParsedPeriod): boolean {
  if (left.start === null || right.start === null) return false;
  const leftEnd = left.openEnd ? Infinity : left.end;
  const rightEnd = right.openEnd ? Infinity : right.end;
  if (leftEnd === null || rightEnd === null) return false;
  return left.start <= rightEnd && right.start <= leftEnd;
}

export function detectContradictions(facts: ValidatedFact[]): CvContradiction[] {
  const result: CvContradiction[] = [];
  const seen = new Set<string>();
  const usable = facts.filter((entry) => entry.validity !== 'invalid');

  const add = (
    code: WarningCode,
    factIds: string[],
    unitIds: string[],
    blocking = false
  ) => {
    const key = [code, factIds.slice().sort().join(','), blocking ? '1' : '0'].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      code,
      severity: severityFor(code),
      factIds: Array.from(new Set(factIds)),
      unitIds: Array.from(new Set(unitIds)),
      blocking
    });
  };

  // Periodos imposibles y fechas incompletas.
  for (const entry of usable) {
    if (entry.fact.field !== 'period') continue;
    const parsed = parsePeriod(entry.fact.value);
    const startYear = parsed.start !== null ? Math.floor(parsed.start / 12) : null;
    const endYear = parsed.end !== null ? Math.floor(parsed.end / 12) : null;
    const sameYear = startYear !== null && endYear !== null && startYear === endYear;
    const impossible =
      startYear !== null && endYear !== null &&
      (endYear < startYear ||
        (sameYear && (parsed.end as number) < (parsed.start as number) && parsed.monthComparable));

    if (impossible) {
      add('period_invalid', [entry.fact.id], entry.fact.unitId ? [entry.fact.unitId] : [], true);
    } else if (
      parsed.start === null ||
      (!parsed.openEnd && parsed.end === null)
    ) {
      // Un periodo abierto sin año de inicio sigue siendo incompleto; en
      // cambio `2018 - presente` no lo es. No se inventan fechas.
      add('incomplete_period', [entry.fact.id], entry.fact.unitId ? [entry.fact.unitId] : []);
    }
  }

  // Valores distintos del mismo campo dentro de una misma unidad real.
  const byUnitField = new Map<string, ValidatedFact[]>();
  for (const entry of usable) {
    const unitId = entry.fact.unitId;
    if (!unitId) continue;
    const key = [unitId, entry.fact.category, entry.fact.field].join('|');
    const current = byUnitField.get(key) || [];
    current.push(entry);
    byUnitField.set(key, current);
  }

  for (const group of byUnitField.values()) {
    const values = new Set(group.map((entry) => normalized(entry.fact.value)));
    if (values.size <= 1) continue;

    const factIds = group.map((entry) => entry.fact.id);
    const unitIds = group
      .map((entry) => entry.fact.unitId)
      .filter((unitId): unitId is string => Boolean(unitId));
    const field = group[0].fact.field;

    if (field === 'period') {
      add('period_conflict', factIds, unitIds);
    } else if (field === 'position') {
      // Dos puestos distintos pueden ser un ascenso o un cambio legítimo.
      add('position_variation', factIds, unitIds);
    } else if (field === 'company' || field === 'institution') {
      // No se puede decidir cuál es el empleador/institución correcto.
      add('field_conflict', factIds, unitIds, true);
    } else {
      add('field_conflict', factIds, unitIds);
    }
  }

  // Identidades potencialmente incompatibles (solo aviso).
  const names = usable.filter((entry) =>
    entry.fact.category === 'identity' && entry.fact.field === 'full_name'
  );
  const distinctNames = new Set(names.map((entry) => normalized(entry.fact.value)));
  if (distinctNames.size > 1) {
    add('identity_conflict', names.map((entry) => entry.fact.id), []);
  }

  // Valores duplicados entre hechos distintos.
  const byValue = new Map<string, ValidatedFact[]>();
  for (const entry of usable) {
    const key = [entry.fact.category, entry.fact.field, normalized(entry.fact.value)].join('|');
    const current = byValue.get(key) || [];
    current.push(entry);
    byValue.set(key, current);
  }
  for (const group of byValue.values()) {
    if (group.length > 1) {
      add('duplicate_value', group.map((entry) => entry.fact.id), []);
    }
  }

  // Periodos superpuestos entre unidades distintas: puede ser simultaneidad
  // legítima, nunca un error por sí solo.
  const periods = usable.filter((entry) => entry.fact.field === 'period');
  for (let left = 0; left < periods.length; left += 1) {
    for (let right = left + 1; right < periods.length; right += 1) {
      const a = periods[left];
      const b = periods[right];
      // Solo entre unidades reales distintas: sin unidad o en la misma unidad
      // no hay relación documental que comparar.
      if (!a.fact.unitId || !b.fact.unitId || a.fact.unitId === b.fact.unitId) continue;
      if (!rangesOverlap(parsePeriod(a.fact.value), parsePeriod(b.fact.value))) continue;
      add(
        'period_overlap',
        [a.fact.id, b.fact.id],
        [a.fact.unitId, b.fact.unitId].filter((unitId): unitId is string => Boolean(unitId))
      );
    }
  }

  return result;
}
