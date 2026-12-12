/* Validación en servidor de la respuesta del proveedor. Structured Outputs
   garantiza la forma, pero no los límites de negocio ni la longitud del
   resumen; esto se comprueba antes de escribir en PostgreSQL. */

import { AiError } from '../../errors.ts';
import { SUMMARY_HARD_MAX_WORDS } from '../constants.ts';
import type {
  AdditionalInfo,
  CvAnalysis,
  EducationItem,
  ExperienceItem,
  Skills
} from './types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(): never {
  throw new AiError('schema_invalid');
}

function readString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') fail();
  const text = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .trim();
  if (text.length > maxLength) fail();
  return text;
}

function readStringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) fail();
  if (value.length > maxItems) fail();
  return value.map((item) => readString(item, maxLength));
}

function readExperience(value: unknown): ExperienceItem[] {
  if (!Array.isArray(value)) fail();
  if (value.length > 20) fail();

  return value.map((item) => {
    if (!isRecord(item)) fail();
    return {
      company: readString(item.company, 200),
      position: readString(item.position, 200),
      period: readString(item.period, 120),
      responsibilities: readString(item.responsibilities, 2000),
      activities: readString(item.activities, 2000),
      tools: readStringArray(item.tools, 20, 120)
    };
  });
}

function readEducation(value: unknown): EducationItem[] {
  if (!Array.isArray(value)) fail();
  if (value.length > 10) fail();

  return value.map((item) => {
    if (!isRecord(item)) fail();
    return {
      institution: readString(item.institution, 200),
      program: readString(item.program, 200),
      level: readString(item.level, 120),
      period: readString(item.period, 120)
    };
  });
}

function readSkills(value: unknown): Skills {
  if (!isRecord(value)) fail();
  return {
    technical: readStringArray(value.technical, 40, 120),
    tools: readStringArray(value.tools, 40, 120),
    administrative: readStringArray(value.administrative, 40, 120),
    operational: readStringArray(value.operational, 40, 120),
    other: readStringArray(value.other, 40, 120)
  };
}

function readAdditional(value: unknown): AdditionalInfo {
  if (!isRecord(value)) fail();
  return {
    languages: readStringArray(value.languages, 10, 80),
    certifications: readStringArray(value.certifications, 20, 200),
    courses: readStringArray(value.courses, 20, 200),
    availability: readString(value.availability, 300),
    notes: readStringArray(value.notes, 10, 500)
  };
}

function normalizeName(value: unknown): string | null {
  const name = readString(value, 160);
  if (!name || name.toLowerCase() === 'no especificado') return null;
  return name;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Elimina frases que solo aportan el marcador de dato ausente. */
function stripUnspecified(text: string): string {
  return (text.match(/[^.!?]+[.!?]?/g) || [])
    .filter((sentence) => !/No especificad[oa]s?/i.test(sentence))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateCvAnalysis(value: unknown): CvAnalysis {
  if (!isRecord(value)) fail();

  const summary = stripUnspecified(readString(value.summary, 4000));
  const words = wordCount(summary);
  if (words < 1 || words > SUMMARY_HARD_MAX_WORDS) {
    throw new AiError('summary_length');
  }

  return {
    candidateName: normalizeName(value.candidate_name),
    summary,
    experience: readExperience(value.experience),
    education: readEducation(value.education),
    skills: readSkills(value.skills),
    additional: readAdditional(value.additional)
  };
}
