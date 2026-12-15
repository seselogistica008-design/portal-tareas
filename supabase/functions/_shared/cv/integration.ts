/* Fase 5C: integración del pipeline de hechos y análisis con cv-process.
   Este adaptador no reimplementa reglas: compone los módulos de las fases 3,
   4, 5A y 5B y construye una vista legacy compatible con cv_documents.
   La persistencia completa del análisis se realiza en `analysis/persistence.ts`
   y se guarda en `analysis_status`/`analysis_result`; la vista legacy se mantiene
   por compatibilidad con la interfaz existente. */

import { AiError } from '../errors.ts';
import { runCvAnalysis } from './analysis/pipeline.ts';
import { generateProfessionalSummary } from './analysis/professional_summary.ts';
import {
  buildPersistedAnalysis,
  serializeAnalysisResult
} from './analysis/persistence.ts';
import type { PersistedCvAnalysis } from './analysis/persistence.ts';
import type {
  CvAnalysisResult,
  CvContradiction,
  CvWarning,
  ProfessionalSummary
} from './analysis/types.ts';
import { dedupeWarnings } from './analysis/warnings.ts';
import { extractCvFacts } from './facts/pipeline.ts';
import { factDisplayValue } from './facts/types.ts';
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

export interface CvPipelineOptions {
  /** Revalidación de estado/intento/reserva inmediatamente antes de la
   *  segunda llamada al proveedor. Debe fallar cerrado si no se concede. */
  authorizeSummary?: () => Promise<boolean>;
}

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
  professionalSummary?: ProfessionalSummary;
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

/** Texto persistible de una lista de secciones: solo afirmaciones ya
 *  validadas. Se detiene antes de la afirmación que excedería el límite de la
 *  columna y conserva los IDs realmente incluidos. El proceso lo trata como
 *  parcial. */
function summaryTextFromSections(
  sections: Array<{ statements: Array<{ text: string; factIds: string[] }> }>
): {
  text: string;
  truncated: boolean;
  factIds: Set<string>;
} {
  const parts: string[] = [];
  const factIds = new Set<string>();
  let length = 0;
  let truncated = false;

  outer: for (const section of sections) {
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

function summaryText(result: CvAnalysisResult): {
  text: string;
  truncated: boolean;
  factIds: Set<string>;
} {
  return summaryTextFromSections(result.summary.sections);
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
    const companyFact = first(group, 'company');
    const positionFact = first(group, 'position');
    const periodFact = first(group, 'period');
    const company = companyFact ? factDisplayValue(companyFact) : '';
    const position = positionFact ? factDisplayValue(positionFact) : '';
    const period = periodFact ? factDisplayValue(periodFact) : '';
    const responsibilities = all(group, 'responsibility').map(factDisplayValue).join('; ');
    const activities = all(group, 'activity').map(factDisplayValue).join('; ');
    const tools = unique(all(group, 'tool').map(factDisplayValue));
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
    const institutionFact = first(group, 'institution');
    const programFact = first(group, 'program');
    const levelFact = first(group, 'level');
    const periodFact = first(group, 'period');
    const institution = institutionFact ? factDisplayValue(institutionFact) : '';
    const program = programFact ? factDisplayValue(programFact) : '';
    const level = levelFact ? factDisplayValue(levelFact) : '';
    const period = periodFact ? factDisplayValue(periodFact) : '';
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
    current.push(factDisplayValue(fact));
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
  const availability = all(facts, 'availability').map(factDisplayValue).join('; ');
  const notes = unique(all(facts, 'note').map(factDisplayValue));
  return {
    // Solo nombres de idioma; el nivel permanece en el resumen y no se mezcla
    // con el nombre en la estructura legacy.
    languages: unique(
      facts.filter((fact) => fact.category === 'language' && fact.field === 'name')
        .map(factDisplayValue)
    ),
    certifications: unique(
      facts.filter((fact) => fact.category === 'certification' && fact.field === 'name')
        .map(factDisplayValue)
    ),
    courses: unique(
      facts.filter((fact) => fact.category === 'course' && fact.field === 'name')
        .map(factDisplayValue)
    ),
    availability: clean(availability),
    notes
  };
}

/** Construye la vista legacy solo con hechos válidos, explícitos, no
 *  bloqueados y representados en el resumen seguro. Los hechos ambiguos o
 *  rechazados nunca se promocionan. */
export function buildLegacyAnalysis(
  result: CvAnalysisResult,
  professionalSummary?: ProfessionalSummary
): CvAnalysis {
  return buildLegacyView(result, professionalSummary).analysis;
}

export interface LegacyView {
  analysis: CvAnalysis;
  truncated: boolean;
}

export function buildLegacyView(
  result: CvAnalysisResult,
  professionalSummary?: ProfessionalSummary
): LegacyView {
  const safeSummary = summaryText(result);
  const professionalSummaryText = professionalSummary
    ? summaryTextFromSections(
        professionalSummary.sections.filter((section) => section.kind !== 'missing_information')
      )
    : null;
  const chosenSummary = professionalSummaryText && professionalSummaryText.text
    ? professionalSummaryText
    : safeSummary;
  const facts = representedFacts(result, safeSummary.factIds);
  return {
    analysis: {
      candidateName: candidateName(result),
      summary: chosenSummary.text,
      experience: buildExperience(facts),
      education: buildEducation(facts),
      skills: buildSkills(facts),
      additional: buildAdditional(facts)
    },
    truncated: chosenSummary.truncated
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
  provider: StructuredProvider,
  options: CvPipelineOptions = {}
): Promise<CvPipelineResult> {
  if (!document || typeof document !== 'object' || !Array.isArray(document.blocks)) {
    throw new AiError('extract_failed');
  }

  const extraction = await extractCvFacts(document, provider);
  const baseResult = runCvAnalysis(extraction.facts, document);
  // La segunda llamada vuelve a comprobar estado, intento, tumba y reserva
  // justo antes de invocar al proveedor. Si se revoca, la excepción específica
  // impide guardar resultados del intento revocado.
  const summaryOutcome = await generateProfessionalSummary(baseResult, provider, {
    authorizeProviderCall: options.authorizeSummary
  });
  const result: CvAnalysisResult = summaryOutcome.warnings.length
    ? {
        ...baseResult,
        warnings: dedupeWarnings([...baseResult.warnings, ...summaryOutcome.warnings])
      }
    : baseResult;
  let legacy: LegacyView;
  try {
    legacy = buildLegacyView(result, summaryOutcome.summary);
  } catch {
    // Un fallo del adaptador no es un fallo del proveedor: no se disfraza.
    throw new AiError('internal');
  }
  const persistedAnalysis = buildPersistedAnalysis(document, result, summaryOutcome.summary);
  const combinedSummaryStatus: CvAnalysisResult['summary']['status'] =
    result.summary.status === 'insufficient' ||
      summaryOutcome.summary.status === 'insufficient'
    ? 'insufficient'
    : result.summary.status === 'partial' || summaryOutcome.summary.status === 'partial'
      ? 'partial'
      : 'ok';
  if (legacy.truncated) {
    // El resumen persistido se acorta por la columna legacy. El estado general
    // ya es partial; el resumen persistido debe reflejar la misma limitación.
    persistedAnalysis.summary.status = 'partial';
    if (persistedAnalysis.professionalSummary &&
        persistedAnalysis.professionalSummary.status === 'ok') {
      persistedAnalysis.professionalSummary.status = 'partial';
    }
  }
  const serialized = serializeAnalysisResult(persistedAnalysis);
  const profile = buildCvProfile(result, summaryOutcome.summary);
  const status = combinedSummaryStatus === 'ok' && legacy.truncated
    ? 'partial'
    : combinedSummaryStatus;
  const usage = {
    inputTokens: (Number(extraction.usage?.inputTokens) || 0) +
      (Number(summaryOutcome.usage?.inputTokens) || 0),
    outputTokens: (Number(extraction.usage?.outputTokens) || 0) +
      (Number(summaryOutcome.usage?.outputTokens) || 0)
  };

  return {
    analysis: {
      analysis: legacy.analysis,
      usage,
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
    professionalSummary: summaryOutcome.summary,
    profile,
    persistedBytes: serialized.bytes
  };
}
