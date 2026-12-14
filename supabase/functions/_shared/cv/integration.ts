/* Fase 5C: integración del pipeline de hechos y análisis con cv-process.
   Este adaptador no reimplementa reglas: compone los módulos de las fases 3,
   4, 5A y 5B y construye una vista legacy compatible con cv_documents.
   La persistencia completa del análisis se realiza en `analysis/persistence.ts`
   y se guarda en `analysis_status`/`analysis_result`; la vista legacy se mantiene
   por compatibilidad con la interfaz existente. */

import { AiError } from '../errors.ts';
import { runCvAnalysis } from './analysis/pipeline.ts';
import {
  buildPersistedAnalysis,
  serializeAnalysisResult
} from './analysis/persistence.ts';
import type { PersistedCvAnalysis } from './analysis/persistence.ts';
import type {
  CvAnalysisResult,
  CvContradiction,
  CvWarning
} from './analysis/types.ts';
import { extractCvFacts } from './facts/pipeline.ts';
import type { CvFact, CvFactsExtraction } from './facts/types.ts';
import { buildCvProfile } from './analysis/profile.ts';
import type { CvProfileV2 } from './analysis/profile.ts';
import type {
  AdditionalInfo,
  AiResult,
  CvAnalysis,
  EducationItem,
  ExperienceItem,
  Skills,
  StructuredProvider
} from './ai/types.ts';
import type { ReconstructedDocument } from './document.ts';

const MAX_PERSISTED_SUMMARY_CHARS = 12000;

export interface CvPipelineCounts {
  valid: number;
  ambiguous: number;
  rejected: number;
  notSummarizable: number;
}

export interface CvPipelineResult {
  /** Vista compatible con las columnas actuales de cv_documents. */
  analysis: AiResult;
  extraction: CvFactsExtraction;
  result: CvAnalysisResult;
  status: CvAnalysisResult['summary']['status'];
  counts: CvPipelineCounts;
  warnings: CvWarning[];
  contradictions: CvContradiction[];
  /** El resumen persistido se recortó por el límite de la columna. */
  persistenceTruncated: boolean;
  persistedAnalysis: PersistedCvAnalysis;
  profile?: CvProfileV2;
  persistedBytes: number;
}

function clean(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map(clean).filter(Boolean)));
}

function first(facts: CvFact[], field: string): CvFact | undefined {
  return facts.find((fact) => fact.field === field);
}

function all(facts: CvFact[], field: string): CvFact[] {
  return facts.filter((fact) => fact.field === field);
}

function blockingIds(contradictions: CvContradiction[]): Set<string> {
  const ids = new Set<string>();
  for (const contradiction of contradictions) {
    if (!contradiction.blocking) continue;
    for (const id of contradiction.factIds) ids.add(id);
  }
  return ids;
}

function groupByUnit(facts: CvFact[]): Map<string, CvFact[]> {
  const groups = new Map<string, CvFact[]>();
  for (const fact of facts) {
    // Sin unidad no se asocian campos de entradas distintas.
    const key = fact.unitId || `fact:${fact.id}`;
    const current = groups.get(key) || [];
    current.push(fact);
    groups.set(key, current);
  }
  return groups;
}

/** Texto persistible del resumen seguro: solo afirmaciones ya validadas. Se
 *  detiene antes de la afirmación que excedería el límite de la columna y
 *  conserva los IDs realmente incluidos. El proceso lo trata como parcial. */
function summaryText(result: CvAnalysisResult): {
  text: string;
  truncated: boolean;
  factIds: Set<string>;
} {
  const parts: string[] = [];
  const factIds = new Set<string>();
  let length = 0;
  let truncated = false;

  outer: for (const section of result.summary.sections) {
    for (const statement of section.statements) {
      const text = statement.text.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const extra = (parts.length ? 1 : 0) + text.length;
      if (length + extra > MAX_PERSISTED_SUMMARY_CHARS) {
        truncated = true;
        break outer;
      }
      parts.push(text);
      for (const id of statement.factIds) factIds.add(id);
      length += extra;
    }
  }

  return { text: parts.join(' '), truncated, factIds };
}

function representedFacts(result: CvAnalysisResult, allowed?: Set<string>): CvFact[] {
  const represented = new Set(result.summary.factIds);
  const blocked = blockingIds(result.contradictions);
  return result.facts
    .filter((entry) =>
      (entry.validity === 'valid' || entry.validity === 'ambiguous') &&
      entry.fact.status === 'explicit' &&
      represented.has(entry.fact.id) &&
      (!allowed || allowed.has(entry.fact.id)) &&
      !blocked.has(entry.fact.id)
    )
    .map((entry) => entry.fact);
}

function candidateName(result: CvAnalysisResult): string | null {
  if (result.contradictions.some((contradiction) => contradiction.code === 'identity_conflict')) {
    return null;
  }
  const blocked = blockingIds(result.contradictions);
  const names: string[] = [];
  for (const entry of result.facts) {
    const fact = entry.fact;
    if (
      entry.validity !== 'valid' ||
      fact.status !== 'explicit' ||
      fact.category !== 'identity' ||
      fact.field !== 'full_name' ||
      blocked.has(fact.id)
    ) continue;
    const value = clean(fact.value);
    if (value) names.push(value);
  }
  if (!names.length) return null;
  const distinct = new Set(names.map((name) =>
    name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es')
  ));
  if (distinct.size !== 1) return null;
  const name = names[0];
  return name.length <= 160 ? name : null;
}

function buildExperience(facts: CvFact[]): ExperienceItem[] {
  const entries: ExperienceItem[] = [];
  for (const group of groupByUnit(facts.filter((fact) => fact.category === 'experience')).values()) {
    const company = first(group, 'company')?.value || '';
    const position = first(group, 'position')?.value || '';
    const period = first(group, 'period')?.value || '';
    const responsibilities = all(group, 'responsibility').map((fact) => fact.value).join('; ');
    const activities = all(group, 'activity').map((fact) => fact.value).join('; ');
    const tools = unique(all(group, 'tool').map((fact) => fact.value));
    // Una unidad con solo periodo o herramientas no demuestra una entrada
    // laboral: evita experiencias fantasma.
    if (!company && !position) continue;
    entries.push({ company, position, period, responsibilities, activities, tools });
  }
  return entries;
}

function buildEducation(facts: CvFact[]): EducationItem[] {
  const entries: EducationItem[] = [];
  for (const group of groupByUnit(facts.filter((fact) => fact.category === 'education')).values()) {
    const institution = first(group, 'institution')?.value || '';
    const program = first(group, 'program')?.value || '';
    const level = first(group, 'level')?.value || '';
    const period = first(group, 'period')?.value || '';
    // Igual que en experiencia: un periodo suelto no crea formación.
    if (!institution && !program) continue;
    entries.push({ institution, program, level, period });
  }
  return entries;
}

function buildSkills(facts: CvFact[]): Skills {
  const byField = new Map<string, string[]>();
  for (const fact of facts.filter((entry) => entry.category === 'skill')) {
    const current = byField.get(fact.field) || [];
    current.push(fact.value);
    byField.set(fact.field, current);
  }
  return {
    technical: unique(byField.get('technical') || []),
    tools: unique(byField.get('tool') || []),
    administrative: unique(byField.get('administrative') || []),
    operational: unique(byField.get('operational') || []),
    other: unique(byField.get('other') || [])
  };
}

function buildAdditional(facts: CvFact[]): AdditionalInfo {
  const availability = all(facts, 'availability').map((fact) => fact.value).join('; ');
  const notes = unique(all(facts, 'note').map((fact) => fact.value));
  return {
    // Solo nombres de idioma; el nivel permanece en el resumen y no se mezcla
    // con el nombre en la estructura legacy.
    languages: unique(
      facts.filter((fact) => fact.category === 'language' && fact.field === 'name')
        .map((fact) => fact.value)
    ),
    certifications: unique(
      facts.filter((fact) => fact.category === 'certification' && fact.field === 'name')
        .map((fact) => fact.value)
    ),
    courses: unique(
      facts.filter((fact) => fact.category === 'course' && fact.field === 'name')
        .map((fact) => fact.value)
    ),
    availability: clean(availability),
    notes
  };
}

/** Construye la vista legacy solo con hechos válidos, explícitos, no
 *  bloqueados y representados en el resumen seguro. Los hechos ambiguos o
 *  rechazados nunca se promocionan. */
export function buildLegacyAnalysis(result: CvAnalysisResult): CvAnalysis {
  return buildLegacyView(result).analysis;
}

export interface LegacyView {
  analysis: CvAnalysis;
  truncated: boolean;
}

export function buildLegacyView(result: CvAnalysisResult): LegacyView {
  const summary = summaryText(result);
  const facts = representedFacts(result, summary.factIds);
  return {
    analysis: {
      candidateName: candidateName(result),
      summary: summary.text,
      experience: buildExperience(facts),
      education: buildEducation(facts),
      skills: buildSkills(facts),
      additional: buildAdditional(facts)
    },
    truncated: summary.truncated
  };
}

function countFacts(result: CvAnalysisResult): CvPipelineCounts {
  const counts: CvPipelineCounts = {
    valid: 0,
    ambiguous: 0,
    rejected: 0,
    notSummarizable: 0
  };
  for (const entry of result.facts) {
    if (entry.validity === 'valid') counts.valid += 1;
    else if (entry.validity === 'ambiguous') counts.ambiguous += 1;
    else if (entry.validity === 'not_summarizable') counts.notSummarizable += 1;
    else counts.rejected += 1;
  }
  return counts;
}

export async function runCvPipeline(
  document: ReconstructedDocument,
  provider: StructuredProvider
): Promise<CvPipelineResult> {
  if (!document || typeof document !== 'object' || !Array.isArray(document.blocks)) {
    throw new AiError('extract_failed');
  }

  const extraction = await extractCvFacts(document, provider);
  const result = runCvAnalysis(extraction.facts, document);
  let legacy: LegacyView;
  try {
    legacy = buildLegacyView(result);
  } catch {
    // Un fallo del adaptador no es un fallo del proveedor: no se disfraza.
    throw new AiError('internal');
  }
  const persistedAnalysis = buildPersistedAnalysis(document, result);
  if (legacy.truncated) {
    // El resumen persistido se acorta por la columna legacy. El estado general
    // ya es partial; el resumen persistido debe reflejar la misma limitación.
    persistedAnalysis.summary.status = 'partial';
  }
  const serialized = serializeAnalysisResult(persistedAnalysis);
  const profile = buildCvProfile(result);
  const status = result.summary.status === 'ok' && legacy.truncated
    ? 'partial'
    : result.summary.status;

  return {
    analysis: {
      analysis: legacy.analysis,
      usage: extraction.usage,
      model: extraction.model
    },
    extraction,
    result,
    status,
    counts: countFacts(result),
    warnings: result.warnings,
    contradictions: result.contradictions,
    persistenceTruncated: legacy.truncated,
    persistedAnalysis,
    profile,
    persistedBytes: serialized.bytes
  };
}
