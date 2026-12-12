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

const MISSING_FIELD = /^no\s+especificad[oa]s?\s*\.?$/i;

function isMissing(value: string): boolean {
  return !value || MISSING_FIELD.test(value);
}

function hasUsefulValue(values: Array<string | string[]>): boolean {
  return values.some((value) =>
    Array.isArray(value)
      ? value.some((item) => !isMissing(item))
      : !isMissing(value)
  );
}

function readExperience(value: unknown): ExperienceItem[] {
  if (!Array.isArray(value)) fail();
  if (value.length > 20) fail();

  return value
    .map((item) => {
      if (!isRecord(item)) fail();
      return {
        company: readString(item.company, 200),
        position: readString(item.position, 200),
        period: readString(item.period, 120),
        responsibilities: readString(item.responsibilities, 2000),
        activities: readString(item.activities, 2000),
        tools: readStringArray(item.tools, 20, 120)
      };
    })
    .filter((item) => hasUsefulValue([
      item.company,
      item.position,
      item.responsibilities,
      item.activities,
      item.tools
    ]));
}

function readEducation(value: unknown): EducationItem[] {
  if (!Array.isArray(value)) fail();
  if (value.length > 10) fail();

  return value
    .map((item) => {
      if (!isRecord(item)) fail();
      return {
        institution: readString(item.institution, 200),
        program: readString(item.program, 200),
        level: readString(item.level, 120),
        period: readString(item.period, 120)
      };
    })
    .filter((item) => hasUsefulValue([item.institution, item.program]));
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
  if (isMissing(name)) return null;
  return name;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const UNSPECIFIED = /\bno\s+especificad[oa]s?\b/i;

/** Palabras que acompañan al marcador o nombran el dato ausente, pero no
 *  aportan un hecho. Se usan solo para decidir si una oración es descartable. */
const FRAMING_WORDS = new Set([
  'a', 'al', 'aparece', 'aparecen', 'apartado', 'area', 'aunque', 'beneficio',
  'beneficios', 'bono', 'bonos', 'campo', 'campos', 'cargo', 'categoria',
  'certificacion', 'certificaciones', 'como', 'con', 'consta', 'constan',
  'curso', 'cursos', 'curriculum', 'cv', 'de', 'del', 'dato', 'datos',
  'disponibilidad', 'documento', 'e', 'economica', 'economico', 'el',
  'embargo', 'empresa', 'en', 'era', 'eran', 'es', 'esa', 'esas', 'ese',
  'esos', 'especificado', 'especificados', 'especificada', 'especificadas',
  'esta', 'estaba', 'estaban', 'estan', 'estas', 'este', 'estos',
  'expectativa', 'expectativas', 'fecha', 'fechas', 'figura', 'figuran',
  'fue', 'fueron', 'funcion', 'funciones', 'idioma', 'idiomas', 'indica',
  'indican', 'informacion', 'institucion', 'la', 'laboral', 'laborales',
  'las', 'logro', 'logros', 'menciona', 'mencionan', 'mientras', 'ni',
  'nivel', 'no', 'o', 'obstante', 'para', 'pero', 'periodo', 'por',
  'pretension', 'puesto', 'que', 'remuneracion', 'responsabilidad',
  'responsabilidades', 'rol', 'salarial', 'salariales', 'salario', 'se',
  'sector', 'segun', 'sin', 'sino', 'sobre', 'son', 'su', 'sus', 'tarea',
  'tareas', 'trabajo', 'u', 'un', 'una', 'unas', 'uno', 'unos', 'ubicacion',
  'vacante', 'y'
]);

const DANGLING_WORDS = new Set([
  'a', 'al', 'aunque', 'como', 'con', 'de', 'del', 'e', 'el', 'en', 'entre',
  'la', 'las', 'los', 'mientras', 'ni', 'o', 'para', 'pero', 'por', 'que',
  'sin', 'sino', 'sobre', 'su', 'sus', 'u', 'un', 'una', 'y'
]);

function normalizeForWords(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function hasUsefulContent(text: string): boolean {
  const words = normalizeForWords(text)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.some((word) => !FRAMING_WORDS.has(word));
}

function endsWithDanglingWord(text: string): boolean {
  const words = normalizeForWords(text)
    .replace(/[^\p{L}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const last = words[words.length - 1] || '';
  return DANGLING_WORDS.has(last);
}

function finishSentence(text: string): string {
  const trimmed = text.replace(/[\s,;:]+$/g, '').trim();
  const capitalized = trimmed.replace(/^\p{Ll}/u, (char) => char.toUpperCase());
  return /[.!?]$/.test(capitalized) ? capitalized : capitalized + '.';
}

/** Último separador de cláusulas antes del marcador. No corta comas decimales. */
function findLastSeparator(text: string): number | null {
  let best = -1;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === ';') {
      best = index;
    } else if (char === ',') {
      const before = text[index - 1] || '';
      const after = text[index + 1] || '';
      if (!(/\d/.test(before) && /\d/.test(after))) best = index;
    }
  }

  const conjunction = /\s(?:sin\s+embargo|no\s+obstante|pero|aunque|mientras|sino|y|e|o|u)\s/gi;
  let match: RegExpExecArray | null;
  while ((match = conjunction.exec(text)) !== null) {
    if (match.index > best) best = match.index;
  }
  return best >= 0 ? best : null;
}

/** Separa la cláusula inicial con el marcador de la cláusula útil siguiente.
 *  Solo acepta punto y coma o una conjunción adversativa, no una coma suelta. */
function findLeadingSeparator(text: string): { start: number; end: number } | null {
  const candidates: Array<{ start: number; end: number }> = [];
  const semicolon = text.indexOf(';');
  if (semicolon >= 0) candidates.push({ start: semicolon, end: semicolon + 1 });

  const adversative = /,\s*(?:pero|aunque|sin embargo|no obstante)\s+/i.exec(text);
  if (adversative) {
    candidates.push({
      start: adversative.index,
      end: adversative.index + adversative[0].length
    });
  }

  if (!candidates.length) return null;
  return candidates.sort((left, right) => left.start - right.start)[0];
}

/** Limpia una oración con el marcador. Devuelve null si solo era el marcador;
 *  lanza schema_invalid si no puede limpiarla sin perder datos útiles. */
function cleanSentence(sentence: string): string | null {
  const marker = UNSPECIFIED.exec(sentence);
  if (!marker) return sentence;

  const before = sentence.slice(0, marker.index);
  const after = sentence.slice(marker.index + marker[0].length);
  if (!hasUsefulContent(sentence.replace(UNSPECIFIED, ' '))) return null;

  if (!hasUsefulContent(after)) {
    const cut = findLastSeparator(before);
    if (cut === null) fail();
    // Si la cláusula descartada contiene algo más que el dato ausente, no se
    // recorta: se rechaza la respuesta para no perder información.
    if (hasUsefulContent(before.slice(cut))) fail();
    const kept = before.slice(0, cut).trim();
    if (!kept || endsWithDanglingWord(kept)) fail();
    return finishSentence(kept);
  }

  const leading = findLeadingSeparator(after);
  if (leading === null) fail();
  // Si delante del marcador ya hay hechos, quitar la cláusula inicial los
  // perdería: no se limpia, se rechaza.
  if (hasUsefulContent(before)) fail();
  if (hasUsefulContent(after.slice(0, leading.start))) fail();
  const kept = after.slice(leading.end).trim();
  if (!kept || endsWithDanglingWord(kept)) fail();
  return finishSentence(kept);
}

const PROFESSIONAL_ABBREVIATIONS = new Set([
  'ing', 'lic', 'licda', 'dr', 'dra', 'mtro', 'mtra', 'arq', 'cp', 'cpa',
  'cont', 'tsu', 'qfb', 'isc', 'lcc', 'lcp', 'psic', 'nut', 'prof', 'profa',
  'sr', 'sra', 'srta', 'phd', 'md', 'mvz', 'ma', 'mc', 'mi', 'mba', 'mpa',
  'msi', 'mph', 'dba', 'edd', 'av', 'tel', 'col'
]);

const COMPANY_ABBREVIATIONS = new Set([
  's', 'sa', 'cv', 'rl', 'sc', 'ac', 'sapi', 'sab', 'sas', 'sap', 'rlc'
]);

function tokenEndingAt(text: string, index: number): string {
  let start = index;
  while (start > 0 && /[\p{L}.]/u.test(text[start - 1])) start -= 1;
  return text.slice(start, index + 1);
}

function nextNonSpace(text: string, index: number): string {
  let cursor = index + 1;
  while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
  return text[cursor] || '';
}

/** Decide si el punto en `index` cierra una oración. Protege decimales,
 *  abreviaturas profesionales y razones sociales; ante duda, no corta. */
function isSentenceEnd(text: string, index: number): boolean {
  const previous = text[index - 1] || '';
  const next = text[index + 1] || '';
  if (/\d/.test(previous) && /\d/.test(next)) return false;
  // Un punto seguido de letra o dígito sin espacio es interno (dominio,
  // inicial, abreviatura) y no cierra oración.
  if (/[\p{L}\p{N}]/u.test(next)) return false;

  const token = tokenEndingAt(text, index);
  const base = token.slice(0, -1);
  if (!base) return true;

  const compact = normalizeForWords(base).replace(/\./g, '');
  const singleUpper = /^\p{Lu}$/u.test(base);
  const hasInnerDot = base.includes('.');
  if (singleUpper) return false;
  if (PROFESSIONAL_ABBREVIATIONS.has(compact)) return false;

  const nextUpper = /^\p{Lu}/u.test(nextNonSpace(text, index));
  if (COMPANY_ABBREVIATIONS.has(compact) || (hasInnerDot && compact.length <= 6)) {
    return nextUpper;
  }
  return true;
}

/** Divide en oraciones sin romper decimales, abreviaturas ni razones sociales. */
function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char !== '.' && char !== '!' && char !== '?') continue;
    if (char === '.' && !isSentenceEnd(text, index)) continue;

    let end = index + 1;
    while (end < text.length && /[.!?]/.test(text[end])) end += 1;
    while (end < text.length && /["'»”’)\]}]+/.test(text[end])) end += 1;
    sentences.push(text.slice(start, end));
    start = end;
    while (start < text.length && /\s/.test(text[start])) start += 1;
    index = start - 1;
  }

  if (start < text.length) sentences.push(text.slice(start));
  return sentences;
}

/** Elimina las referencias al marcador sin descartar hechos útiles. Si una
 *  oración mezcla datos y marcador sin un corte seguro, se rechaza. */
function stripUnspecified(text: string): string {
  if (!UNSPECIFIED.test(text)) return text;

  const cleaned = splitSentences(text)
    .map((sentence) => cleanSentence(sentence))
    .filter((sentence): sentence is string => sentence !== null)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (UNSPECIFIED.test(cleaned)) fail();
  return cleaned;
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
