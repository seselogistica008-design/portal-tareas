/* Contrato interno de hechos y extracción temporal usado por cv-process. */

import type { AiUsage } from '../ai/types.ts';
import type { ReconstructedDocument, SectionKind } from '../document.ts';

export type FactCategory =
  | 'identity'
  | 'experience'
  | 'education'
  | 'skill'
  | 'certification'
  | 'course'
  | 'language'
  | 'additional';

export type FactStatus = 'explicit' | 'ambiguous';

export interface CvFactEvidence {
  blockId: string;
  page: number;
  section: string | null;
  text: string;
}

export interface CvFact {
  id: string;
  category: FactCategory;
  field: string;
  value: string;
  /** Valor en español para campos genéricos de la ficha; `value` sigue siendo
   *  el texto literal validado contra la evidencia. `null` o ausencia indican
   *  que no hay traducción; en ese caso o en campos protegidos se usa `value`. */
  profileValue?: string | null;
  status: FactStatus;
  unitId: string | null;
  blockIds: string[];
  evidence: CvFactEvidence[];
}

export interface CvFactsExtraction {
  facts: CvFact[];
  /** Resumen IA temporal; sus referencias xN se remapean a hechos validados. */
  professionalSummary?: unknown;
  usage: AiUsage;
  model: string;
  promptVersion: string;
  document?: ReconstructedDocument;
}

export const MAX_FACTS = 200;
export const MAX_FACT_VALUE_CHARS = 500;
export const MAX_FACT_BLOCK_REFS = 3;
export const MAX_FACT_BLOCK_ID_CHARS = 40;
export const MAX_FACT_UNIT_ID_CHARS = 40;
export const FACTS_MAX_OUTPUT_TOKENS = 16384;
export const FACTS_PROMPT_VERSION = 'cv-facts-v5-single-request-visual';

export const FACT_CATEGORY_FIELDS: Record<FactCategory, readonly string[]> = {
  identity: ['full_name', 'email', 'phone', 'location'],
  experience: ['company', 'position', 'period', 'responsibility', 'activity', 'tool', 'achievement'],
  education: ['institution', 'program', 'level', 'period'],
  skill: ['technical', 'tool', 'administrative', 'operational', 'other'],
  certification: ['name', 'issuer', 'period'],
  course: ['name', 'issuer', 'period'],
  language: ['name', 'level'],
  additional: ['availability', 'mobility', 'driver_license', 'salary_expectation', 'note']
};

export const FACT_CATEGORIES = Object.keys(FACT_CATEGORY_FIELDS) as FactCategory[];

export const FACT_FIELDS = Array.from(new Set(
  FACT_CATEGORIES.flatMap((category) => FACT_CATEGORY_FIELDS[category])
));

/** Campos en los que `profile_value` puede aportar una versión en español.
 *  El resto se conserva siempre literal desde `value`: nombres de personas,
 *  empresas, instituciones, contacto/ubicación, fechas y periodos,
 *  certificaciones/cursos y sus emisores, productos, tecnologías, herramientas,
 *  logros, movilidad, licencia de conducir y expectativa salarial. */
export const PROFILE_VALUE_FIELDS: Readonly<Partial<Record<FactCategory, readonly string[]>>> = {
  experience: ['position', 'responsibility', 'activity'],
  education: ['program', 'level'],
  skill: ['administrative', 'operational', 'other'],
  language: ['name', 'level'],
  additional: ['availability', 'note']
};

export function usesProfileValue(category: FactCategory, field: string): boolean {
  const fields = PROFILE_VALUE_FIELDS[category];
  return Array.isArray(fields) && fields.includes(field);
}

const PROFILE_VALUE_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const PROFILE_VALUE_MISSING_RE = /^(no\s+especificad[oa]s?|not\s+specified)\.?$/i;
const PROFILE_VALUE_NEGATION_RE =
  /\b(no|not|sin|without|nunca|never|ningun|ninguna|ninguno|ningunos|ningunas|ni|nor|neither|nadie|nada|jamas|tampoco)\b/;

/** Grupos de términos de jerarquía/seniority equivalentes entre inglés y
 *  español. Una traducción no puede introducir, quitar ni cambiar de grupo
 *  estos términos. */
const PROFILE_VALUE_HIERARCHY_GROUPS: readonly (readonly string[])[] = [
  ['intern', 'internship', 'trainee', 'practicante', 'pasante', 'becario', 'becaria'],
  ['assistant', 'asistente'],
  ['junior', 'jr'],
  ['senior', 'sr'],
  ['analyst', 'analista'],
  ['specialist', 'especialista'],
  ['coordinator', 'coordinador', 'coordinadora'],
  ['supervisor', 'supervisora'],
  ['manager', 'gerente', 'jefe', 'jefa', 'encargado', 'encargada', 'responsable', 'chief', 'head'],
  ['director', 'directora', 'directivo', 'directiva'],
  ['leader', 'lead', 'lider', 'lideresa'],
  ['engineer', 'ingeniero', 'ingeniera'],
  ['developer', 'desarrollador', 'desarrolladora'],
  ['technician', 'tecnico', 'tecnica'],
  ['consultant', 'consultor', 'consultora'],
  ['architect', 'arquitecto', 'arquitecta'],
  ['designer', 'disenador', 'disenadora'],
  ['administrator', 'administrador', 'administradora'],
  ['officer', 'oficial']
];

function normalizeProfileTranslation(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .replace(/\s+/g, ' ')
    .trim();
}

function translationTokens(value: string): string[] {
  return normalizeProfileTranslation(value).match(/[a-z0-9]+/g) || [];
}

function translationNumbers(value: string): string[] {
  return translationTokens(value)
    .filter((token) => /\d/.test(token))
    .sort();
}

function translationHierarchyGroups(value: string): number[] {
  const tokens = new Set(translationTokens(value));
  const groups: number[] = [];
  PROFILE_VALUE_HIERARCHY_GROUPS.forEach((group, index) => {
    if (group.some((term) => tokens.has(term))) groups.push(index);
  });
  return groups;
}

function hasNegation(value: string): boolean {
  const text = normalizeProfileTranslation(value);
  // "no" en inglés/español se compara como presencia de cualquier marcador.
  return PROFILE_VALUE_NEGATION_RE.test(text);
}

/** Valida que una traducción opcional sea fiel y no sustituya datos
 *  protegidos. Ante cualquier duda se conserva `value` (texto original). */
export function isSafeProfileValue(
  category: FactCategory,
  field: string,
  value: string,
  profileValue: string
): boolean {
  if (!usesProfileValue(category, field)) return false;
  const original = String(value || '').replace(/\s+/g, ' ').trim();
  const translated = String(profileValue || '').replace(/\s+/g, ' ').trim();
  if (!original || !translated || translated.length > MAX_FACT_VALUE_CHARS) return false;
  if (PROFILE_VALUE_CONTROL_RE.test(translated)) return false;
  if (PROFILE_VALUE_MISSING_RE.test(translated)) return false;
  if (translationNumbers(original).join('|') !== translationNumbers(translated).join('|')) {
    return false;
  }
  const originalGroups = translationHierarchyGroups(original).join(',');
  const translatedGroups = translationHierarchyGroups(translated).join(',');
  if (originalGroups !== translatedGroups) return false;
  if (hasNegation(original) !== hasNegation(translated)) return false;
  return true;
}

/** Texto visible de un hecho para la ficha y el resumen. Solo los campos
 *  genéricos pueden usar `profileValue`; los datos protegidos, `null`, una
 *  traducción ausente o una traducción que no supera la comprobación de
 *  fidelidad usan siempre `value` (texto original). */
/** Se conserva el valor original hasta contar con una validación
 *  semántica fiable de traducciones. Las comprobaciones léxicas de jerarquía,
 *  números y negaciones no bastan para demostrar equivalencia de significado. */
export function factDisplayValue(fact: CvFact): string {
  if (!usesProfileValue(fact.category, fact.field)) return fact.value;
  const profileValue = typeof fact.profileValue === 'string' ? fact.profileValue.trim() : '';
  return profileValue && isSafeProfileValue(fact.category, fact.field, fact.value, profileValue)
    ? profileValue
    : fact.value;
}

export const CATEGORIES_WITH_REQUIRED_UNIT: readonly FactCategory[] = [
  'experience',
  'education'
];

/** Tipos de unidad documental compatibles con cada categoría. Los nombres
 *  provienen de `SectionKind` en `document.ts`; no se inventan tipos nuevos.
 *  `course` se apoya en `certifications` porque el reconstructor incluye los
 *  cursos en esa sección. */
export const FACT_COMPATIBLE_UNIT_KINDS: Record<FactCategory, readonly SectionKind[]> = {
  identity: ['profile'],
  experience: ['experience'],
  education: ['education'],
  skill: ['skills'],
  certification: ['certifications'],
  course: ['certifications'],
  language: ['languages'],
  additional: ['additional']
};
