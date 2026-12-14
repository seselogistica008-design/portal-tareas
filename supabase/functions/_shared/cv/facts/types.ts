/* Contrato interno de hechos de la fase 3. No se persiste todavía ni se conecta
   al flujo legacy de cv-process. */

import type { AiUsage } from '../ai/types.ts';
import type { SectionKind } from '../document.ts';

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
  usage: AiUsage;
  model: string;
  promptVersion: string;
}

export const MAX_FACTS = 200;
export const MAX_FACT_VALUE_CHARS = 500;
export const MAX_FACT_BLOCK_REFS = 3;
export const MAX_FACT_BLOCK_ID_CHARS = 40;
export const MAX_FACT_UNIT_ID_CHARS = 40;
export const FACTS_MAX_OUTPUT_TOKENS = 8192;
export const FACTS_PROMPT_VERSION = 'cv-facts-v2';

export const FACT_CATEGORY_FIELDS: Record<FactCategory, readonly string[]> = {
  identity: ['full_name', 'email', 'phone', 'location'],
  experience: ['company', 'position', 'period', 'responsibility', 'activity', 'tool'],
  education: ['institution', 'program', 'level', 'period'],
  skill: ['technical', 'tool', 'administrative', 'operational', 'other'],
  certification: ['name', 'issuer', 'period'],
  course: ['name', 'issuer', 'period'],
  language: ['name', 'level'],
  additional: ['availability', 'note']
};

export const FACT_CATEGORIES = Object.keys(FACT_CATEGORY_FIELDS) as FactCategory[];

export const FACT_FIELDS = Array.from(new Set(
  FACT_CATEGORIES.flatMap((category) => FACT_CATEGORY_FIELDS[category])
));

/** Campos en los que `profile_value` puede aportar una versión en español.
 *  El resto se conserva siempre literal desde `value`: nombres de personas,
 *  empresas, instituciones, contacto/ubicación, fechas y periodos,
 *  certificaciones/cursos y sus emisores, productos, tecnologías y herramientas. */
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

/** Texto visible de un hecho para la ficha y el resumen. Solo los campos
 *  genéricos pueden usar `profileValue`; los datos protegidos, `null` o una
 *  ausencia usan `value` aunque el proveedor haya enviado otra cosa. */
export function factDisplayValue(fact: CvFact): string {
  if (!usesProfileValue(fact.category, fact.field)) return fact.value;
  const profileValue = typeof fact.profileValue === 'string' ? fact.profileValue.trim() : '';
  return profileValue || fact.value;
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
