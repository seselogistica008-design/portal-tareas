/* Contrato temporal de validación del análisis.
   Se construye en memoria para validar hechos, evidencia, contradicciones y
   resumen. El nuevo flujo no serializa este objeto ni lo escribe en
   cv_documents.analysis_result; la base conserva el resumen y el perfil
   normalizado compatible con la ficha RH. */

import { AiError } from '../../errors.ts';
import { PROMPT_VERSION } from '../constants.ts';
import type { AiResult } from '../ai/types.ts';
import type {
  CvAnalysisResult,
  ProfessionalSummary,
  ProfessionalSummarySectionKind,
  ValidatedFact
} from './types.ts';
import type { CvContradiction, CvWarning, SafeSummary } from './types.ts';
import type { DocumentUnit, ReconstructedDocument } from '../document.ts';
import { MAX_FACT_VALUE_CHARS, usesProfileValue } from '../facts/types.ts';
import { assertCvProfile } from './profile.ts';
import type { CvProfileV2 } from './profile.ts';

export const CV_ANALYSIS_SCHEMA_VERSION = 'cv-analysis-v1';
export const MAX_ANALYSIS_RESULT_BYTES = 1024 * 1024;

export type PersistedAnalysisStatus = 'ok' | 'partial';

export interface PersistedCvAnalysis {
  schema_version: typeof CV_ANALYSIS_SCHEMA_VERSION;
  units: DocumentUnit[];
  facts: ValidatedFact[];
  contradictions: CvContradiction[];
  warnings: CvWarning[];
  summary: SafeSummary;
  /** Etapa de redacción profesional. Opcional para compatibilidad con
   *  resultados `cv-analysis-v1` anteriores. */
  professionalSummary?: ProfessionalSummary;
}

export interface CvAnalysisPersistence {
  status: PersistedAnalysisStatus;
  result: PersistedCvAnalysis;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertStringArray(value: unknown): asserts value is string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new AiError('analysis_invalid');
  }
}

function assertUnit(value: unknown): asserts value is DocumentUnit {
  if (!isRecord(value)) throw new AiError('analysis_invalid');
  if (
    typeof value.id !== 'string' ||
    typeof value.sectionId !== 'string' ||
    typeof value.kind !== 'string' ||
    typeof value.pageStart !== 'number' ||
    typeof value.pageEnd !== 'number' ||
    !['reliable', 'heuristic', 'unreliable'].includes(String(value.reliability))
  ) {
    throw new AiError('analysis_invalid');
  }
  assertStringArray(value.blockIds);
}

function assertFact(value: unknown): asserts value is ValidatedFact {
  if (!isRecord(value) || !isRecord(value.fact)) throw new AiError('analysis_invalid');
  const fact = value.fact;
  if (
    typeof fact.id !== 'string' ||
    typeof fact.category !== 'string' ||
    typeof fact.field !== 'string' ||
    typeof fact.value !== 'string' ||
    (fact.profileValue !== undefined &&
      fact.profileValue !== null &&
      (
        typeof fact.profileValue !== 'string' ||
        fact.profileValue.length > MAX_FACT_VALUE_CHARS ||
        !fact.profileValue.trim()
      )) ||
    (fact.status !== 'explicit' && fact.status !== 'ambiguous') ||
    !(typeof fact.unitId === 'string' || fact.unitId === null) ||
    !['valid', 'ambiguous', 'invalid', 'not_summarizable'].includes(String(value.validity))
  ) {
    throw new AiError('analysis_invalid');
  }
  assertStringArray(fact.blockIds);
  assertStringArray(value.issueCodes);
  if (!Array.isArray(fact.evidence)) throw new AiError('analysis_invalid');
  for (const evidence of fact.evidence) {
    if (
      !isRecord(evidence) ||
      typeof evidence.blockId !== 'string' ||
      typeof evidence.page !== 'number' ||
      !(typeof evidence.section === 'string' || evidence.section === null) ||
      typeof evidence.text !== 'string'
    ) {
      throw new AiError('analysis_invalid');
    }
  }
}

function assertContradiction(value: unknown): asserts value is CvContradiction {
  if (
    !isRecord(value) ||
    typeof value.code !== 'string' ||
    typeof value.severity !== 'string' ||
    typeof value.blocking !== 'boolean'
  ) {
    throw new AiError('analysis_invalid');
  }
  assertStringArray(value.factIds);
  assertStringArray(value.unitIds);
}

function assertWarning(value: unknown): asserts value is CvWarning {
  if (
    !isRecord(value) ||
    typeof value.code !== 'string' ||
    typeof value.severity !== 'string' ||
    typeof value.message !== 'string'
  ) {
    throw new AiError('analysis_invalid');
  }
  assertStringArray(value.factIds);
  assertStringArray(value.blockIds);
  assertStringArray(value.unitIds);
}

function assertSummary(value: unknown): asserts value is SafeSummary {
  if (
    !isRecord(value) ||
    !['ok', 'partial', 'insufficient'].includes(String(value.status)) ||
    !Array.isArray(value.sections)
  ) {
    throw new AiError('analysis_invalid');
  }
  assertStringArray(value.factIds);
  assertStringArray(value.excludedFactIds);
  for (const section of value.sections) {
    if (
      !isRecord(section) ||
      typeof section.kind !== 'string' ||
      typeof section.heading !== 'string' ||
      !Array.isArray(section.statements)
    ) {
      throw new AiError('analysis_invalid');
    }
    for (const statement of section.statements) {
      if (!isRecord(statement) || typeof statement.text !== 'string') {
        throw new AiError('analysis_invalid');
      }
      assertStringArray(statement.factIds);
    }
  }
}

const PROFESSIONAL_SECTION_KINDS: readonly ProfessionalSummarySectionKind[] = [
  'profile',
  'experience',
  'education',
  'skills',
  'certifications_languages',
  'additional',
  'missing_information'
];

function assertProfessionalSummary(
  value: unknown,
  knownFactIds: Set<string>
): asserts value is ProfessionalSummary {
  if (
    !isRecord(value) ||
    !['ok', 'partial', 'insufficient'].includes(String(value.status)) ||
    (value.source !== 'ai' && value.source !== 'deterministic') ||
    typeof value.promptVersion !== 'string' ||
    !value.promptVersion.trim() ||
    value.promptVersion.length > 40 ||
    (value.model !== undefined &&
      (typeof value.model !== 'string' || !value.model.trim() || value.model.length > 80)) ||
    !Array.isArray(value.sections)
  ) {
    throw new AiError('analysis_invalid');
  }
  const summaryFactIds = value.factIds;
  const excludedFactIds = value.excludedFactIds;
  assertStringArray(summaryFactIds);
  assertStringArray(excludedFactIds);
  for (const id of [...summaryFactIds, ...excludedFactIds]) {
    if (!knownFactIds.has(id)) throw new AiError('analysis_invalid');
  }
  for (const section of value.sections) {
    if (
      !isRecord(section) ||
      !PROFESSIONAL_SECTION_KINDS.includes(section.kind as ProfessionalSummarySectionKind) ||
      typeof section.heading !== 'string' ||
      !section.heading.trim() ||
      !Array.isArray(section.statements)
    ) {
      throw new AiError('analysis_invalid');
    }
    for (const statement of section.statements) {
      if (
        !isRecord(statement) ||
        typeof statement.text !== 'string' ||
        !statement.text.trim() ||
        statement.text.length > 1000
      ) {
        throw new AiError('analysis_invalid');
      }
      assertStringArray(statement.factIds);
      if (section.kind === 'missing_information') {
        if (statement.factIds.length !== 0) throw new AiError('analysis_invalid');
      } else {
        if (!statement.factIds.length) throw new AiError('analysis_invalid');
        for (const id of statement.factIds) {
          if (!knownFactIds.has(id)) throw new AiError('analysis_invalid');
        }
      }
    }
  }
}

/** Valida la forma persistida antes de escribirla o leerla. */
export function assertPersistedAnalysis(value: unknown): asserts value is PersistedCvAnalysis {
  if (
    !isRecord(value) ||
    value.schema_version !== CV_ANALYSIS_SCHEMA_VERSION ||
    !Array.isArray(value.units) ||
    !Array.isArray(value.facts) ||
    !Array.isArray(value.contradictions) ||
    !Array.isArray(value.warnings)
  ) {
    throw new AiError('analysis_invalid');
  }
  value.units.forEach(assertUnit);
  value.facts.forEach(assertFact);
  value.contradictions.forEach(assertContradiction);
  value.warnings.forEach(assertWarning);
  assertSummary(value.summary);
  const professionalSummary = value.professionalSummary;
  if (professionalSummary !== undefined) {
    const knownFactIds = new Set<string>();
    for (const entry of value.facts as ValidatedFact[]) {
      knownFactIds.add(entry.fact.id);
    }
    assertProfessionalSummary(professionalSummary, knownFactIds);
  }
}

/** Construye el objeto versionado sin volver a ejecutar IA ni reconstruir
 *  evidencia: reutiliza exactamente las unidades y el resultado del pipeline. */
export function buildPersistedAnalysis(
  document: ReconstructedDocument,
  result: CvAnalysisResult,
  professionalSummary?: ProfessionalSummary
): PersistedCvAnalysis {
  const value: PersistedCvAnalysis = {
    schema_version: CV_ANALYSIS_SCHEMA_VERSION,
    units: document.units.map((unit) => ({
      id: unit.id,
      sectionId: unit.sectionId,
      kind: unit.kind,
      pageStart: unit.pageStart,
      pageEnd: unit.pageEnd,
      blockIds: unit.blockIds.slice(),
      reliability: unit.reliability
    })),
    facts: result.facts.map((entry) => ({
      fact: {
        id: entry.fact.id,
        category: entry.fact.category,
        field: entry.fact.field,
        value: entry.fact.value,
        ...(typeof entry.fact.profileValue === 'string' &&
          usesProfileValue(entry.fact.category, entry.fact.field)
          ? { profileValue: entry.fact.profileValue }
          : {}),
        status: entry.fact.status,
        unitId: entry.fact.unitId,
        blockIds: entry.fact.blockIds.slice(),
        evidence: entry.fact.evidence.map((evidence) => ({
          blockId: evidence.blockId,
          page: evidence.page,
          section: evidence.section,
          text: evidence.text
        }))
      },
      validity: entry.validity,
      issueCodes: entry.issueCodes.slice()
    })),
    contradictions: result.contradictions.map((contradiction) => ({
      code: contradiction.code,
      severity: contradiction.severity,
      factIds: contradiction.factIds.slice(),
      unitIds: contradiction.unitIds.slice(),
      blocking: contradiction.blocking
    })),
    warnings: result.warnings.map((warning) => ({
      code: warning.code,
      severity: warning.severity,
      message: warning.message,
      factIds: warning.factIds.slice(),
      blockIds: warning.blockIds.slice(),
      unitIds: warning.unitIds.slice()
    })),
    summary: {
      status: result.summary.status,
      sections: result.summary.sections.map((section) => ({
        kind: section.kind,
        heading: section.heading,
        statements: section.statements.map((statement) => ({
          text: statement.text,
          factIds: statement.factIds.slice()
        }))
      })),
      factIds: result.summary.factIds.slice(),
      excludedFactIds: result.summary.excludedFactIds.slice()
    }
  };
  if (professionalSummary) {
    value.professionalSummary = {
      status: professionalSummary.status,
      source: professionalSummary.source,
      promptVersion: professionalSummary.promptVersion,
      ...(professionalSummary.model ? { model: professionalSummary.model } : {}),
      sections: professionalSummary.sections.map((section) => ({
        kind: section.kind,
        heading: section.heading,
        statements: section.statements.map((statement) => ({
          text: statement.text,
          factIds: statement.factIds.slice()
        }))
      })),
      factIds: professionalSummary.factIds.slice(),
      excludedFactIds: professionalSummary.excludedFactIds.slice()
    };
  }
  assertPersistedAnalysis(value);
  return value;
}

export function serializeAnalysisResult(value: PersistedCvAnalysis): {
  json: string;
  bytes: number;
} {
  assertPersistedAnalysis(value);
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > MAX_ANALYSIS_RESULT_BYTES) {
    throw new AiError('analysis_too_large');
  }
  return { json, bytes };
}

/** Payload único de finalización: legacy, trazabilidad y perfil se escriben
 *  juntos. El JSON detallado de extracción no se escribe en analysis_result. */
export function buildCompletedUpdatePayload(
  result: AiResult,
  promptVersion: string | undefined,
  analysisStatusOrLegacy: 'ok' | 'partial' | CvAnalysisPersistence | undefined,
  profile?: CvProfileV2,
  fileSha256?: string,
  processedAt: string = new Date().toISOString()
): Record<string, unknown> {
  const analysisStatus = typeof analysisStatusOrLegacy === 'string'
    ? analysisStatusOrLegacy
    : analysisStatusOrLegacy?.status;
  if (analysisStatus !== 'ok' && analysisStatus !== 'partial') {
    throw new AiError('analysis_invalid');
  }
  if (profile) assertCvProfile(profile);
  if (fileSha256 !== undefined && !/^[0-9a-f]{64}$/.test(fileSha256)) {
    throw new AiError('analysis_invalid', 'file_sha256');
  }
  const version = typeof promptVersion === 'string' &&
    promptVersion.trim().length > 0 &&
    promptVersion.length <= 40
    ? promptVersion.trim()
    : PROMPT_VERSION;
  const payload: Record<string, unknown> = {
    status: 'completed',
    candidate_name: result.analysis.candidateName,
    summary: result.analysis.summary,
    experience: result.analysis.experience,
    education: result.analysis.education,
    skills: result.analysis.skills,
    additional: result.analysis.additional,
    model: result.model,
    prompt_version: version,
    tokens_in: result.usage.inputTokens,
    tokens_out: result.usage.outputTokens,
    analysis_status: analysisStatus,
    processed_at: processedAt,
    error_code: null
  };
  if (profile) payload.analysis_profile = profile;
  if (fileSha256) payload.file_sha256 = fileSha256;
  return payload;
}
