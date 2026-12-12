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
export const FACTS_PROMPT_VERSION = 'cv-facts-v1';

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
