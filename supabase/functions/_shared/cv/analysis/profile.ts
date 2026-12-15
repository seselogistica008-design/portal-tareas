/* Fase 4A: adaptador determinista de hechos validados a cv-profile-v2.
   No llama a proveedores de IA, no reconstruye el documento y no inventa
   campos. Solo usa hechos con validity = 'valid', status = 'explicit' y que
   no estén bloqueados por una contradicción bloqueante. */

import { AiError } from '../../errors.ts';
import type {
  CvAnalysisResult,
  ProfessionalSummary,
  ProfessionalSummarySectionKind,
  ValidatedFact
} from './types.ts';
import type { CvFact } from '../facts/types.ts';
import { factDisplayValue } from '../facts/types.ts';

export const CV_PROFILE_SCHEMA_VERSION = 'cv-profile-v2';

export type CvExperienceType = 'formal' | 'internship' | 'social_service' | 'freelance';

export interface CvProfileCandidate {
  full_name: string | null;
  age: number | null;
  email: string | null;
  phone: string | null;
  location: string | null;
}

export interface CvProfileExperience {
  company: string | null;
  position: string | null;
  type: CvExperienceType | null;
  period: string | null;
  responsibilities: string[];
  activities: string[];
  tools: string[];
}

export interface CvProfileEducation {
  institution: string | null;
  program: string | null;
  level: string | null;
  period: string | null;
  status: string | null;
}

export interface CvProfileSkills {
  technical: string[];
  professional: string[];
  tools: string[];
}

export interface CvProfileLanguage {
  name: string;
  level: string | null;
}

export interface CvProfileCertification {
  name: string;
  institution: string | null;
  date: string | null;
}

export interface CvProfileCourse {
  name: string;
  institution: string | null;
  date: string | null;
}

export interface CvProfileAdditional {
  availability: string | null;
  mobility: string | null;
  driver_license: string | null;
  salary_expectation: string | null;
  achievements: string[];
}

export interface CvProfileV2 {
  schema_version: typeof CV_PROFILE_SCHEMA_VERSION;
  candidate: CvProfileCandidate;
  summary: string;
  experience: CvProfileExperience[];
  education: CvProfileEducation[];
  skills: CvProfileSkills;
  languages: CvProfileLanguage[];
  certifications: CvProfileCertification[];
  courses: CvProfileCourse[];
  additional: CvProfileAdditional;
}

export const EXPERIENCE_TYPES: readonly CvExperienceType[] = [
  'formal',
  'internship',
  'social_service',
  'freelance'
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clean(value: string | null | undefined): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return /^no especificado$/i.test(text) ? '' : text;
}

function literal(value: string | null | undefined): string {
  return String(value || '').trim();
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = clean(value);
    if (!text) continue;
    const key = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function blockingFactIds(result: CvAnalysisResult): Set<string> {
  const ids = new Set<string>();
  for (const contradiction of result.contradictions) {
    if (!contradiction.blocking) continue;
    for (const id of contradiction.factIds) ids.add(id);
  }
  return ids;
}

function usableFacts(result: CvAnalysisResult): CvFact[] {
  const blocked = blockingFactIds(result);
  return result.facts
    .filter((entry: ValidatedFact) =>
      entry.validity === 'valid' &&
      entry.fact.status === 'explicit' &&
      !blocked.has(entry.fact.id)
    )
    .map((entry) => entry.fact);
}

function groupByUnit(facts: CvFact[]): Map<string, CvFact[]> {
  const groups = new Map<string, CvFact[]>();
  for (const fact of facts) {
    // Sin unidad no se mezclan campos de entradas distintas.
    const key = fact.unitId || `fact:${fact.id}`;
    const current = groups.get(key) || [];
    current.push(fact);
    groups.set(key, current);
  }
  return groups;
}

function firstValue(facts: CvFact[], field: string): string | null {
  const fact = facts.find((entry) => entry.field === field);
  const value = fact ? clean(factDisplayValue(fact)) : '';
  return value || null;
}

function firstLiteral(facts: CvFact[], field: string): string | null {
  const fact = facts.find((entry) => entry.field === field);
  const value = fact ? literal(factDisplayValue(fact)) : '';
  return value || null;
}

function allValues(facts: CvFact[], field: string): string[] {
  return unique(facts.filter((entry) => entry.field === field).map(factDisplayValue));
}

/** Devuelve un valor solo si todos los hechos válidos del campo coinciden.
 *  Si hay dos correos, dos teléfonos o dos nombres distintos, no se elige
 *  arbitrariamente uno. */
function singleValue(facts: CvFact[], field: string): string | null {
  const values = unique(facts.filter((entry) => entry.field === field).map(factDisplayValue));
  return values.length === 1 ? values[0] : null;
}

function candidate(result: CvAnalysisResult, facts: CvFact[]): CvProfileCandidate {
  const identity = facts.filter((entry) => entry.category === 'identity');
  const hasIdentityConflict = result.contradictions.some(
    (contradiction) => contradiction.code === 'identity_conflict'
  );
  return {
    full_name: hasIdentityConflict ? null : singleValue(identity, 'full_name'),
    age: null, // El contrato de hechos no expone edad; no se calcula.
    email: singleValue(identity, 'email'),
    phone: singleValue(identity, 'phone'),
    location: singleValue(identity, 'location')
  };
}

function summary(result: CvAnalysisResult, professionalSummary?: ProfessionalSummary): string {
  const professionalSections = professionalSummary && Array.isArray(professionalSummary.sections)
    ? professionalSummary.sections
    : [];
  const byKind = new Map(professionalSections.map((section) => [section.kind, section] as const));
  const paragraphs: string[] = [];
  const seenStatements = new Set<string>();
  const paragraphGroups: ProfessionalSummarySectionKind[][] = [
    ['profile', 'experience'],
    ['education', 'skills'],
    ['certifications_languages', 'additional']
  ];

  // Agrupa afirmaciones por tema para que RH lea párrafos naturales, no una
  // lista de frases sueltas. La salida queda limitada a cuatro párrafos.
  for (const kinds of paragraphGroups) {
    const statements = kinds.flatMap((kind) => byKind.get(kind)?.statements || [])
      .map((statement) => clean(statement.text))
      .filter((text) => {
        if (!text || seenStatements.has(text)) return false;
        seenStatements.add(text);
        return true;
      });
    if (statements.length) paragraphs.push(statements.join(' '));
  }

  const pending = byKind.get('missing_information');
  const pendingNotes = pending?.statements
    .slice(0, 2)
    .map((statement) => clean(statement.text))
    .filter(Boolean) || [];
  const pendingParagraph = pendingNotes.length
    ? 'Aspectos por validar: ' + pendingNotes.join(' ')
    : '';

  if (!paragraphs.length) {
    const fallback: string[] = [];
    for (const section of result.summary.sections) {
      for (const statement of section.statements) {
        const text = clean(String(statement.text || '').replace(/\r?\n/g, ' '));
        if (text && !fallback.includes(text)) fallback.push(text);
        if (fallback.length >= 5) break;
      }
      if (fallback.length >= 5) break;
    }
    if (fallback.length) paragraphs.push(...fallback);
  }

  // El prompt apunta a 150–250 palabras cuando hay información suficiente.
  // Se impone un máximo local de 250 para evitar que una respuesta extensa
  // termine convertida en un informe largo dentro de la ficha RH.
  const mainText = paragraphs.join('\n');
  const mainLimit = pendingParagraph ? 220 : 250;
  const mainWords = mainText.split(/\s+/).filter(Boolean);
  const boundedMain = mainWords.length > mainLimit
    ? mainWords.slice(0, mainLimit).join(' ').replace(/[.,;:]?$/, '') + '…'
    : mainText;
  const usedWords = boundedMain.split(/\s+/).filter(Boolean).length;
  const remaining = Math.max(0, 250 - usedWords);
  const pendingWords = pendingParagraph.split(/\s+/).filter(Boolean);
  const boundedPending = pendingWords.length > remaining
    ? pendingWords.slice(0, remaining).join(' ').replace(/[.,;:]?$/, '') + (remaining ? '…' : '')
    : pendingParagraph;
  return [boundedMain, boundedPending].filter(Boolean).join('\n').slice(0, 5000);
}

function experience(facts: CvFact[]): CvProfileExperience[] {
  const entries: CvProfileExperience[] = [];
  for (const group of groupByUnit(facts.filter((entry) => entry.category === 'experience')).values()) {
    const company = firstValue(group, 'company');
    const position = firstValue(group, 'position');
    // Un periodo o una herramienta sueltos no demuestran una entrada laboral.
    if (!company && !position) continue;
    entries.push({
      company,
      position,
      // El contrato actual no extrae el tipo de experiencia. No se infiere.
      type: null,
      period: firstLiteral(group, 'period'),
      responsibilities: allValues(group, 'responsibility'),
      activities: allValues(group, 'activity'),
      tools: allValues(group, 'tool')
    });
  }
  return entries;
}

function education(facts: CvFact[]): CvProfileEducation[] {
  const entries: CvProfileEducation[] = [];
  for (const group of groupByUnit(facts.filter((entry) => entry.category === 'education')).values()) {
    const institution = firstValue(group, 'institution');
    const program = firstValue(group, 'program');
    if (!institution && !program) continue;
    entries.push({
      institution,
      program,
      level: firstValue(group, 'level'),
      period: firstLiteral(group, 'period'),
      // El contrato actual no extrae el estado de finalización.
      status: null
    });
  }
  return entries;
}

function skills(facts: CvFact[]): CvProfileSkills {
  const byField = new Map<string, string[]>();
  for (const fact of facts.filter((entry) => entry.category === 'skill')) {
    const current = byField.get(fact.field) || [];
    current.push(factDisplayValue(fact));
    byField.set(fact.field, current);
  }
  return {
    technical: unique(byField.get('technical') || []),
    professional: unique([
      ...(byField.get('administrative') || []),
      ...(byField.get('operational') || []),
      ...(byField.get('other') || [])
    ]),
    tools: unique(byField.get('tool') || [])
  };
}

function languages(facts: CvFact[]): CvProfileLanguage[] {
  const result: CvProfileLanguage[] = [];
  const seen = new Set<string>();
  for (const group of groupByUnit(facts.filter((entry) => entry.category === 'language')).values()) {
    const names = group.filter((entry) => entry.field === 'name');
    const levels = group.filter((entry) => entry.field === 'level');
    const count = Math.max(names.length, levels.length);
    for (let index = 0; index < count; index += 1) {
      const nameFact = names[index];
      const levelFact = levels[index];
      const name = clean(nameFact ? factDisplayValue(nameFact) : undefined);
      if (!name) continue;
      const level = clean(levelFact ? factDisplayValue(levelFact) : undefined) || null;
      const key = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es') +
        '|' + (level || '').toLocaleLowerCase('es');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ name, level });
    }
  }
  return result;
}

function certificationLike(
  facts: CvFact[],
  category: 'certification' | 'course'
): Array<CvProfileCertification> {
  const result: Array<CvProfileCertification> = [];
  const seen = new Set<string>();
  for (const group of groupByUnit(facts.filter((entry) => entry.category === category)).values()) {
    const names = group.filter((entry) => entry.field === 'name');
    const institutions = group.filter((entry) => entry.field === 'issuer');
    const dates = group.filter((entry) => entry.field === 'period');
    for (let index = 0; index < names.length; index += 1) {
      const nameFact = names[index];
      const institutionFact = institutions[index];
      const dateFact = dates[index];
      const name = clean(factDisplayValue(nameFact));
      if (!name) continue;
      const institution = clean(institutionFact ? factDisplayValue(institutionFact) : undefined) || null;
      const date = literal(dateFact ? factDisplayValue(dateFact) : undefined) || null;
      const key = [name, institution || '', date || ''].join('|').toLocaleLowerCase('es');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ name, institution, date });
    }
  }
  return result;
}

function additional(facts: CvFact[]): CvProfileAdditional {
  const additionalFacts = facts.filter((entry) => entry.category === 'additional');
  const achievementFacts = facts.filter((entry) =>
    entry.category === 'experience' && entry.field === 'achievement'
  );
  return {
    availability: firstValue(additionalFacts, 'availability'),
    mobility: firstValue(additionalFacts, 'mobility'),
    driver_license: firstValue(additionalFacts, 'driver_license'),
    salary_expectation: firstValue(additionalFacts, 'salary_expectation'),
    achievements: unique(achievementFacts.map(factDisplayValue))
  };
}

/** Construye el perfil normalizado. La ausencia de un hecho produce null o [],
 *  nunca un valor inventado. */
export function buildCvProfile(
  result: CvAnalysisResult,
  professionalSummary?: ProfessionalSummary
): CvProfileV2 {
  const facts = usableFacts(result);
  const profile: CvProfileV2 = {
    schema_version: CV_PROFILE_SCHEMA_VERSION,
    candidate: candidate(result, facts),
    summary: summary(result, professionalSummary),
    experience: experience(facts),
    education: education(facts),
    skills: skills(facts),
    languages: languages(facts),
    certifications: certificationLike(facts, 'certification'),
    courses: certificationLike(facts, 'course'),
    additional: additional(facts)
  };
  assertCvProfile(profile);
  return profile;
}

function assertStringOrNull(value: unknown, field: string): void {
  if (value !== null && typeof value !== 'string') {
    throw new AiError('analysis_invalid', `profile_${field}`);
  }
}

function assertStringArray(value: unknown, field: string): void {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new AiError('analysis_invalid', `profile_${field}`);
  }
}

function assertRecord(value: unknown, field: string): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new AiError('analysis_invalid', `profile_${field}`);
}

/** Valida el contrato antes de persistirlo o antes de consumirlo en la UI. */
export function assertCvProfile(value: unknown): asserts value is CvProfileV2 {
  assertRecord(value, 'root');
  if (value.schema_version !== CV_PROFILE_SCHEMA_VERSION) {
    throw new AiError('analysis_invalid', 'profile_schema');
  }
  assertRecord(value.candidate, 'candidate');
  assertStringOrNull(value.candidate.full_name, 'full_name');
  if (value.candidate.age !== null && (typeof value.candidate.age !== 'number' || !Number.isFinite(value.candidate.age))) {
    throw new AiError('analysis_invalid', 'profile_age');
  }
  assertStringOrNull(value.candidate.email, 'email');
  assertStringOrNull(value.candidate.phone, 'phone');
  assertStringOrNull(value.candidate.location, 'location');
  if (typeof value.summary !== 'string') throw new AiError('analysis_invalid', 'profile_summary');

  for (const [index, item] of (Array.isArray(value.experience) ? value.experience : []).entries()) {
    assertRecord(item, `experience_${index}`);
    assertStringOrNull(item.company, 'company');
    assertStringOrNull(item.position, 'position');
    if (item.type !== null && !EXPERIENCE_TYPES.includes(item.type as CvExperienceType)) {
      throw new AiError('analysis_invalid', 'profile_experience_type');
    }
    assertStringOrNull(item.period, 'period');
    assertStringArray(item.responsibilities, 'responsibilities');
    assertStringArray(item.activities, 'activities');
    assertStringArray(item.tools, 'tools');
  }
  if (!Array.isArray(value.experience)) throw new AiError('analysis_invalid', 'profile_experience');

  for (const [index, item] of (Array.isArray(value.education) ? value.education : []).entries()) {
    assertRecord(item, `education_${index}`);
    assertStringOrNull(item.institution, 'institution');
    assertStringOrNull(item.program, 'program');
    assertStringOrNull(item.level, 'level');
    assertStringOrNull(item.period, 'period');
    assertStringOrNull(item.status, 'status');
  }
  if (!Array.isArray(value.education)) throw new AiError('analysis_invalid', 'profile_education');

  assertRecord(value.skills, 'skills');
  assertStringArray(value.skills.technical, 'skills_technical');
  assertStringArray(value.skills.professional, 'skills_professional');
  assertStringArray(value.skills.tools, 'skills_tools');

  if (!Array.isArray(value.languages)) throw new AiError('analysis_invalid', 'profile_languages');
  for (const item of value.languages) {
    assertRecord(item, 'language');
    if (typeof item.name !== 'string' || !item.name.trim()) {
      throw new AiError('analysis_invalid', 'profile_language_name');
    }
    assertStringOrNull(item.level, 'language_level');
  }

  for (const key of ['certifications', 'courses'] as const) {
    if (!Array.isArray(value[key])) throw new AiError('analysis_invalid', `profile_${key}`);
    for (const item of value[key]) {
      assertRecord(item, key);
      if (typeof item.name !== 'string' || !item.name.trim()) {
        throw new AiError('analysis_invalid', `profile_${key}_name`);
      }
      assertStringOrNull(item.institution, `${key}_institution`);
      assertStringOrNull(item.date, `${key}_date`);
    }
  }

  assertRecord(value.additional, 'additional');
  assertStringOrNull(value.additional.availability, 'availability');
  assertStringOrNull(value.additional.mobility, 'mobility');
  assertStringOrNull(value.additional.driver_license, 'driver_license');
  assertStringOrNull(value.additional.salary_expectation, 'salary_expectation');
  assertStringArray(value.additional.achievements, 'achievements');
}
