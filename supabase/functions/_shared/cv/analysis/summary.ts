/* Resumen seguro y determinista (fase 5A). Solo usa hechos válidos y
   explícitos, no afectados por contradicciones bloqueantes. Cada afirmación
   conserva los IDs de los hechos que la respaldan. No hay IA ni relleno.
   El texto visible sale de `factDisplayValue`: solo los campos genéricos usan
   `profileValue`; los protegidos conservan siempre `value`. */

import type { CvFact } from '../facts/types.ts';
import { factDisplayValue } from '../facts/types.ts';
import type {
  CvContradiction,
  SafeSummary,
  SummarySection,
  SummarySectionKind,
  ValidatedFact
} from './types.ts';

const MISSING_VALUE = /^no\s+especificad[oa]s?\.?$/i;

const SKILL_LABELS: Record<string, string> = {
  technical: 'Habilidades técnicas',
  tool: 'Herramientas',
  administrative: 'Habilidades administrativas',
  operational: 'Conocimientos operativos',
  other: 'Otros conocimientos'
};

function normalized(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es');
}

function isUsableValue(value: string): boolean {
  const text = String(value || '').trim();
  return Boolean(text) && !MISSING_VALUE.test(text);
}

function blockingFactIds(contradictions: CvContradiction[]): Set<string> {
  const ids = new Set<string>();
  for (const contradiction of contradictions) {
    if (!contradiction.blocking) continue;
    for (const id of contradiction.factIds) ids.add(id);
  }
  return ids;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const groupKey = key(item);
    const current = map.get(groupKey) || [];
    current.push(item);
    map.set(groupKey, current);
  }
  return map;
}

function first(facts: CvFact[], field: string): CvFact | undefined {
  return facts.find((fact) => fact.field === field);
}

function all(facts: CvFact[], field: string): CvFact[] {
  return facts.filter((fact) => fact.field === field);
}

function sortedKeys(map: Map<string, unknown>): string[] {
  return Array.from(map.keys()).sort((left, right) =>
    left.localeCompare(right, 'es', { numeric: true })
  );
}

function makeSection(kind: SummarySectionKind, heading: string): SummarySection {
  return { kind, heading, statements: [] };
}

function addStatement(
  section: SummarySection,
  text: string,
  factIds: string[]
): void {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  const existing = section.statements.find(
    (statement) => normalized(statement.text) === normalized(clean)
  );
  if (existing) {
    existing.factIds = Array.from(new Set([...existing.factIds, ...factIds]));
    return;
  }
  section.statements.push({ text: clean, factIds: Array.from(new Set(factIds)) });
}

function pushSection(sections: SummarySection[], section: SummarySection): void {
  if (section.statements.length) sections.push(section);
}

export function emptySummary(status: SafeSummary['status'] = 'insufficient'): SafeSummary {
  return { status, sections: [], factIds: [], excludedFactIds: [] };
}

export function buildSafeSummary(
  facts: ValidatedFact[],
  contradictions: CvContradiction[]
): SafeSummary {
  const blocked = blockingFactIds(contradictions);
  const usable: CvFact[] = [];
  const excluded = new Set<string>();

  for (const entry of facts) {
    const fact = entry.fact;
    if (
      entry.validity !== 'valid' ||
      fact.status !== 'explicit' ||
      blocked.has(fact.id) ||
      !isUsableValue(fact.value) ||
      !isUsableValue(factDisplayValue(fact))
    ) {
      excluded.add(fact.id);
      continue;
    }
    usable.push(fact);
  }

  const sections: SummarySection[] = [];

  const experienceFacts = usable.filter((fact) => fact.category === 'experience');
  const experienceSection = makeSection('experience', 'Experiencia profesional');
  const experienceGroups = groupBy(experienceFacts, (fact) => fact.unitId || 'sin-unidad');
  for (const key of sortedKeys(experienceGroups)) {
    const group = experienceGroups.get(key) || [];
    const company = first(group, 'company');
    const positions = all(group, 'position');
    const period = first(group, 'period');

    if (positions.length && company) {
      for (const position of positions) {
        addStatement(
          experienceSection,
          `${factDisplayValue(position)} en ${factDisplayValue(company)}.`,
          [position.id, company.id]
        );
      }
    } else if (positions.length) {
      for (const position of positions) {
        addStatement(experienceSection, `Puesto: ${factDisplayValue(position)}.`, [position.id]);
      }
    } else if (company) {
      addStatement(experienceSection, `Experiencia en ${factDisplayValue(company)}.`, [company.id]);
    }

    if (period) addStatement(experienceSection, `Periodo: ${factDisplayValue(period)}.`, [period.id]);
    for (const fact of all(group, 'responsibility')) {
      addStatement(experienceSection, `Responsabilidades: ${factDisplayValue(fact)}.`, [fact.id]);
    }
    for (const fact of all(group, 'activity')) {
      addStatement(experienceSection, `Actividades: ${factDisplayValue(fact)}.`, [fact.id]);
    }
    for (const fact of all(group, 'tool')) {
      addStatement(experienceSection, `Herramientas: ${factDisplayValue(fact)}.`, [fact.id]);
    }
    for (const fact of all(group, 'achievement')) {
      addStatement(experienceSection, `Logro: ${factDisplayValue(fact)}.`, [fact.id]);
    }
  }
  pushSection(sections, experienceSection);

  const educationFacts = usable.filter((fact) => fact.category === 'education');
  const educationSection = makeSection('education', 'Formación académica');
  const educationGroups = groupBy(educationFacts, (fact) => fact.unitId || 'sin-unidad');
  for (const key of sortedKeys(educationGroups)) {
    const group = educationGroups.get(key) || [];
    const institution = first(group, 'institution');
    const program = first(group, 'program');
    const level = first(group, 'level');
    const period = first(group, 'period');

    if (program && institution) {
      addStatement(
        educationSection,
        `${factDisplayValue(program)} en ${factDisplayValue(institution)}.`,
        [program.id, institution.id]
      );
    } else if (institution) {
      addStatement(educationSection, `Formación en ${factDisplayValue(institution)}.`, [institution.id]);
    } else if (program) {
      addStatement(educationSection, `Formación: ${factDisplayValue(program)}.`, [program.id]);
    }

    if (level) addStatement(educationSection, `Nivel: ${factDisplayValue(level)}.`, [level.id]);
    if (period) addStatement(educationSection, `Periodo: ${factDisplayValue(period)}.`, [period.id]);
  }
  pushSection(sections, educationSection);

  const skillFacts = usable.filter((fact) => fact.category === 'skill');
  const skillsSection = makeSection('skills', 'Habilidades');
  const skillGroups = groupBy(skillFacts, (fact) => fact.field);
  for (const field of sortedKeys(skillGroups)) {
    const group = skillGroups.get(field) || [];
    const label = SKILL_LABELS[field] || 'Conocimientos';
    addStatement(
      skillsSection,
      `${label}: ${group.map(factDisplayValue).join(', ')}.`,
      group.map((fact) => fact.id)
    );
  }
  pushSection(sections, skillsSection);

  const certificationFacts = usable.filter((fact) =>
    fact.category === 'certification' || fact.category === 'course'
  );
  const certificationsSection = makeSection('certifications', 'Certificaciones y cursos');
  const certificationGroups = groupBy(
    certificationFacts,
    // Sin unidad no hay relación documental: cada hecho es independiente.
    (fact) => fact.unitId
      ? `unit|${fact.category}|${fact.unitId}`
      : `fact|${fact.id}`
  );
  for (const key of sortedKeys(certificationGroups)) {
    const group = certificationGroups.get(key) || [];
    const names = all(group, 'name');
    const issuers = all(group, 'issuer');
    const periods = all(group, 'period');
    const label = group[0]?.category === 'course' ? 'Curso' : 'Certificación';

    // Igual que en idiomas: una unidad de sección no demuestra qué emisor o
    // periodo corresponde a cada nombre. Solo se combinan si hay un único
    // nombre y como máximo un emisor y un periodo; en caso contrario cada
    // hecho se presenta por separado.
    const onlyName = names.length === 1 ? names[0] : undefined;
    if (onlyName && issuers.length <= 1 && periods.length <= 1) {
      const issuer = issuers[0];
      const period = periods[0];
      const detail = [
        issuer ? factDisplayValue(issuer) : '',
        period ? factDisplayValue(period) : ''
      ].filter(Boolean).join(' · ');
      addStatement(
        certificationsSection,
        `${label}: ${factDisplayValue(onlyName)}${detail ? ' · ' + detail : ''}.`,
        [onlyName.id, issuer?.id, period?.id].filter((id): id is string => Boolean(id))
      );
      continue;
    }

    for (const name of names) {
      addStatement(certificationsSection, `${label}: ${factDisplayValue(name)}.`, [name.id]);
    }
    for (const issuer of issuers) {
      addStatement(certificationsSection, `Emisor: ${factDisplayValue(issuer)}.`, [issuer.id]);
    }
    for (const period of periods) {
      addStatement(certificationsSection, `Periodo: ${factDisplayValue(period)}.`, [period.id]);
    }
  }
  pushSection(sections, certificationsSection);

  const languageFacts = usable.filter((fact) => fact.category === 'language');
  const languagesSection = makeSection('languages', 'Idiomas');
  const languageGroups = groupBy(
    languageFacts,
    // Sin unidad no se asocian niveles con nombres: cada hecho va aparte.
    (fact) => fact.unitId ? `unit|${fact.unitId}` : `fact|${fact.id}`
  );
  for (const key of sortedKeys(languageGroups)) {
    const group = languageGroups.get(key) || [];
    const names = all(group, 'name');
    const levels = all(group, 'level');

    // Compartir la unidad de sección no demuestra una relación individual.
    // Solo asociamos un nombre y un nivel si son los únicos candidatos y
    // comparten al menos un bloque de evidencia.
    const onlyName = names.length === 1 ? names[0] : undefined;
    const onlyLevel = levels.length === 1 ? levels[0] : undefined;
    const sharedBlock = Boolean(onlyName && onlyLevel && onlyName.blockIds.some(
      (blockId) => onlyLevel.blockIds.includes(blockId)
    ));

    if (onlyName && onlyLevel && sharedBlock) {
      addStatement(
        languagesSection,
        `${factDisplayValue(onlyName)} (nivel: ${factDisplayValue(onlyLevel)}).`,
        [onlyName.id, onlyLevel.id]
      );
      continue;
    }

    for (const name of names) {
      addStatement(languagesSection, `${factDisplayValue(name)}.`, [name.id]);
    }
    for (const level of levels) {
      addStatement(languagesSection, `Nivel de idioma: ${factDisplayValue(level)}.`, [level.id]);
    }
  }
  pushSection(sections, languagesSection);

  const additionalFacts = usable.filter((fact) => fact.category === 'additional');
  const additionalSection = makeSection('additional', 'Información adicional');
  const additionalLabels: Record<string, string> = {
    availability: 'Disponibilidad',
    mobility: 'Movilidad',
    driver_license: 'Licencia de conducir',
    salary_expectation: 'Expectativa salarial'
  };
  for (const fact of additionalFacts) {
    const label = additionalLabels[fact.field];
    if (label) {
      addStatement(additionalSection, `${label}: ${factDisplayValue(fact)}.`, [fact.id]);
    } else {
      addStatement(additionalSection, `Nota: ${factDisplayValue(fact)}.`, [fact.id]);
    }
  }
  pushSection(sections, additionalSection);

  const factIds: string[] = [];
  for (const section of sections) {
    for (const statement of section.statements) {
      for (const id of statement.factIds) {
        if (!factIds.includes(id)) factIds.push(id);
      }
    }
  }

  // Ningún hecho usable queda fuera en silencio: si no se pudo representar,
  // se informa como excluido. Los datos de identidad no forman parte del
  // resumen profesional y no lo degradan.
  const used = new Set(factIds);
  const unrepresented: CvFact[] = [];
  for (const fact of usable) {
    if (used.has(fact.id)) continue;
    excluded.add(fact.id);
    if (fact.category !== 'identity') unrepresented.push(fact);
  }

  const hasUncertainty =
    facts.some((entry) => entry.validity === 'ambiguous' || entry.validity === 'invalid') ||
    contradictions.some((contradiction) => contradiction.blocking);

  const status = !sections.length
    ? 'insufficient'
    : hasUncertainty || unrepresented.length
      ? 'partial'
      : 'ok';

  return {
    status,
    sections,
    factIds,
    excludedFactIds: Array.from(excluded)
  };
}
