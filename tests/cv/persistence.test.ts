import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type { ReconstructedDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type { CvFact } from '../../supabase/functions/_shared/cv/facts/types.ts';
import type { CvAnalysisResult, ValidatedFact } from '../../supabase/functions/_shared/cv/analysis/types.ts';
import {
  CV_ANALYSIS_SCHEMA_VERSION,
  MAX_ANALYSIS_RESULT_BYTES,
  assertPersistedAnalysis,
  buildCompletedUpdatePayload,
  buildPersistedAnalysis,
  serializeAnalysisResult
} from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import type { PersistedCvAnalysis } from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import { AiError } from '../../supabase/functions/_shared/errors.ts';
import { validAnalysis } from './helpers.ts';

function makeDoc(): ReconstructedDocument {
  return buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 }
    ]
  }]);
}

function makeResult(document: ReconstructedDocument): CvAnalysisResult {
  const company = document.blocks.find((block) => block.text === 'Ficosa North America');
  const position = document.blocks.find((block) => block.text === 'Asistente de producción');
  assert.ok(company?.id && position?.id);
  const unit = document.units.find((candidate) => candidate.blockIds.includes(company.id as string));
  assert.ok(unit);

  const fact: CvFact = {
    id: 'f1',
    category: 'experience',
    field: 'company',
    value: 'Ficosa North America',
    status: 'explicit',
    unitId: unit.id,
    blockIds: [company.id as string, position.id as string],
    evidence: [
      {
        blockId: company.id as string,
        page: 1,
        section: 'Experiencia profesional',
        text: 'Ficosa North America'
      },
      {
        blockId: position.id as string,
        page: 1,
        section: 'Experiencia profesional',
        text: 'Asistente de producción'
      }
    ]
  };
  const validated: ValidatedFact = { fact, validity: 'valid', issueCodes: [] };
  return {
    facts: [validated],
    contradictions: [{
      code: 'period_overlap',
      severity: 'info',
      factIds: ['f1'],
      unitIds: [unit.id],
      blocking: false
    }],
    warnings: [{
      code: 'unit_not_reliable',
      severity: 'warning',
      message: 'La unidad de evidencia es heurística o no fiable.',
      factIds: ['f1'],
      blockIds: [company.id as string],
      unitIds: [unit.id]
    }],
    summary: {
      status: 'partial',
      sections: [{
        kind: 'experience',
        heading: 'Experiencia profesional',
        statements: [{ text: 'Ficosa North America.', factIds: ['f1'] }]
      }],
      factIds: ['f1'],
      excludedFactIds: ['f2']
    }
  };
}

test('construye y serializa el contrato cv-analysis-v1 con trazabilidad', () => {
  const document = makeDoc();
  const persisted = buildPersistedAnalysis(document, makeResult(document));

  assert.equal(persisted.schema_version, CV_ANALYSIS_SCHEMA_VERSION);
  assert.equal(persisted.units.length, document.units.length);
  assert.deepEqual(Object.keys(persisted.units[0]).sort(), [
    'blockIds', 'id', 'kind', 'pageEnd', 'pageStart', 'reliability', 'sectionId'
  ]);
  assert.equal(persisted.facts[0].fact.evidence.length, 2);
  assert.equal(persisted.facts[0].fact.evidence[1].text, 'Asistente de producción');
  assert.equal(persisted.contradictions[0].code, 'period_overlap');
  assert.equal(persisted.warnings[0].code, 'unit_not_reliable');
  assert.deepEqual(persisted.summary.factIds, ['f1']);
  assert.deepEqual(persisted.summary.excludedFactIds, ['f2']);
  assert.doesNotMatch(JSON.stringify(persisted), /documentToPromptText|prompt|raw/i);

  const serialized = serializeAnalysisResult(persisted);
  assert.equal(serialized.bytes, new TextEncoder().encode(serialized.json).length);
  assert.deepEqual(JSON.parse(serialized.json), persisted);
});

test('persiste las tres confiabilidades de unidad sin texto del CV', () => {
  const document = makeDoc();
  const base = document.units[0];
  assert.ok(base);
  document.units = [
    { ...base, id: 'u1', reliability: 'reliable' },
    { ...base, id: 'u2', reliability: 'heuristic' },
    { ...base, id: 'u3', reliability: 'unreliable' }
  ];
  const persisted = buildPersistedAnalysis(document, makeResult(document));

  assert.deepEqual(
    persisted.units.map((unit) => unit.reliability),
    ['reliable', 'heuristic', 'unreliable']
  );
  for (const unit of persisted.units) {
    assert.equal(Object.prototype.hasOwnProperty.call(unit, 'text'), false);
  }
});

test('rechaza un contrato inválido', () => {  assert.throws(
    () => assertPersistedAnalysis({ schema_version: 'otra-version' }),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
  assert.throws(
    () => assertPersistedAnalysis({
      ...buildPersistedAnalysis(makeDoc(), makeResult(makeDoc())),
      facts: 'no-es-un-arreglo'
    }),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
});

test('rechaza un JSON que supera 1 MiB sin truncarlo', () => {
  const document = makeDoc();
  const persisted = buildPersistedAnalysis(document, makeResult(document));
  const oversized: PersistedCvAnalysis = {
    ...persisted,
    facts: persisted.facts.map((entry) => ({
      ...entry,
      fact: {
        ...entry.fact,
        evidence: entry.fact.evidence.map((evidence) => ({
          ...evidence,
          text: 'x'.repeat(MAX_ANALYSIS_RESULT_BYTES + 100)
        }))
      }
    }))
  };

  assert.throws(
    () => serializeAnalysisResult(oversized),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_too_large'
  );
});

test('el payload de finalización guarda resumen y estado, no la extracción detallada', () => {
  const document = makeDoc();
  const persisted = buildPersistedAnalysis(document, makeResult(document));
  const payload = buildCompletedUpdatePayload(
    {
      analysis: validAnalysis(),
      usage: { inputTokens: 10, outputTokens: 5 },
      model: 'modelo-ficticio'
    },
    'cv-facts-v2',
    { status: 'partial', result: persisted }
  );

  assert.equal(payload.status, 'completed');
  assert.equal(payload.analysis_status, 'partial');
  assert.equal(payload.analysis_result, undefined);
  assert.equal(payload.prompt_version, 'cv-facts-v2');
  assert.equal(payload.summary, validAnalysis().summary);
  assert.equal(payload.error_code, null);
});

test('no se puede completar sin un estado de análisis válido', () => {
  assert.throws(
    () => buildCompletedUpdatePayload(
      { analysis: validAnalysis(), usage: { inputTokens: 1, outputTokens: 1 }, model: 'x' },
      'cv-facts-v2',
      undefined
    ),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
});

test('la capa de datos consulta y mapea los campos nuevos', () => {
  const cloud = readFileSync('assets/cloud.js', 'utf8');
  assert.match(cloud, /analysis_status/);
  assert.match(cloud, /analysis_result/);
  assert.match(cloud, /analysisStatus:\s*analysisStatus/);
  assert.match(cloud, /analysisResult:\s*analysisResult/);
  assert.match(cloud, /row\.analysis_status === 'ok' \|\| row\.analysis_status === 'partial'/);
  assert.match(cloud, /row\.analysis_result &&/);
});

test('la migración es aditiva, nullable y valida el objeto JSON', () => {
  const migration = readFileSync(
    'supabase/migrations/20261214060926_add_cv_analysis_persistence.sql',
    'utf8'
  );
  assert.match(migration, /add column if not exists analysis_status text/);
  assert.match(migration, /add column if not exists analysis_result jsonb/);
  assert.match(migration, /analysis_status in \('ok', 'partial'\)/);
  assert.match(migration, /jsonb_typeof\(analysis_result\) = 'object'/);
  assert.doesNotMatch(migration, /update\s+public\.cv_documents\s+set/i);
});

test('el reclamo limpia la traza de intentos anteriores', () => {
  const data = readFileSync('supabase/functions/_shared/cv/data.ts', 'utf8');
  assert.match(data, /analysis_status:\s*null/);
  assert.match(data, /analysis_result:\s*null/);
  assert.match(data, /\.eq\('attempts', expectedAttempts\)/);
});
