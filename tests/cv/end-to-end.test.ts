import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { buildDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type { ReconstructedDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type {
  AiResult,
  StructuredProvider,
  StructuredRequest,
  StructuredResponse
} from '../../supabase/functions/_shared/cv/ai/types.ts';
import { AiError } from '../../supabase/functions/_shared/errors.ts';
import { MockStructuredProvider } from '../../supabase/functions/_shared/cv/ai/mock.ts';
import { runCvPipeline } from '../../supabase/functions/_shared/cv/integration.ts';
import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import { buildCompletedUpdatePayload } from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import type { CvAnalysisPersistence } from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import type { CvProfileV2 } from '../../supabase/functions/_shared/cv/analysis/profile.ts';
import { makeDoc as makeCvState, pdfBytes } from './helpers.ts';

const require = createRequire(import.meta.url);
const CvCore = require('../../assets/cv-core.js');

interface FactInput {
  anchor: string;
  category: string;
  field: string;
  value?: string;
  unitId?: string | null;
  status?: 'explicit' | 'ambiguous';
}

function makeDocument(): ReconstructedDocument {
  return buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Perfil profesional', page: 1 },
      { kind: 'paragraph', text: 'Ana Ficticia', page: 1 },
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'heading', text: 'Formación académica', page: 1 },
      { kind: 'paragraph', text: 'Universidad Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Licenciatura en Administración', page: 1 },
      { kind: 'paragraph', text: '2015-2019', page: 1 },
      { kind: 'heading', text: 'Habilidades', page: 1 },
      { kind: 'list', text: 'SQL', page: 1, items: ['SQL'] },
      { kind: 'list', text: 'Excel', page: 1, items: ['Excel'] },
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Certificación en seguridad', page: 1 },
      { kind: 'paragraph', text: 'Instituto Ficticio', page: 1 },
      { kind: 'paragraph', text: '2020', page: 1 },
      { kind: 'heading', text: 'Idiomas', page: 1 },
      { kind: 'paragraph', text: 'Inglés', page: 1 },
      { kind: 'paragraph', text: 'B2', page: 1 }
    ]
  }]);
}

function blockId(document: ReconstructedDocument, text: string): string {
  const block = document.blocks.find((candidate) => candidate.text === text);
  if (!block?.id) throw new Error(`Bloque ficticio no encontrado: ${text}`);
  return block.id;
}

function unitId(document: ReconstructedDocument, text: string): string {
  const id = blockId(document, text);
  const unit = document.units.find((candidate) => candidate.blockIds.includes(id));
  if (!unit) throw new Error(`Unidad ficticia no encontrada: ${text}`);
  return unit.id;
}

function payload(document: ReconstructedDocument, input: FactInput): Record<string, unknown> {
  const id = blockId(document, input.anchor);
  const block = document.blocks.find((candidate) => candidate.id === id);
  return {
    category: input.category,
    field: input.field,
    value: input.value ?? block?.text ?? '',
    status: input.status || 'explicit',
    unit_id: input.unitId === undefined ? unitId(document, input.anchor) : input.unitId,
    block_ids: [id]
  };
}

function successFacts(document: ReconstructedDocument): Array<Record<string, unknown>> {
  return [
    payload(document, { anchor: 'Ana Ficticia', category: 'identity', field: 'full_name', unitId: null }),
    payload(document, { anchor: 'Ficosa North America', category: 'experience', field: 'company' }),
    payload(document, { anchor: 'Asistente de producción', category: 'experience', field: 'position' }),
    payload(document, { anchor: '2018-2024', category: 'experience', field: 'period' }),
    payload(document, { anchor: 'Universidad Ficticia', category: 'education', field: 'institution' }),
    payload(document, { anchor: 'Licenciatura en Administración', category: 'education', field: 'program' }),
    payload(document, { anchor: 'SQL', category: 'skill', field: 'technical', unitId: null }),
    payload(document, { anchor: 'Excel', category: 'skill', field: 'technical', unitId: null }),
    payload(document, { anchor: 'Certificación en seguridad', category: 'certification', field: 'name', unitId: null }),
    payload(document, { anchor: 'Instituto Ficticio', category: 'certification', field: 'issuer', unitId: null }),
    payload(document, { anchor: 'Inglés', category: 'language', field: 'name', unitId: null }),
    payload(document, { anchor: 'B2', category: 'language', field: 'level', unitId: null })
  ];
}

function combinedResponse(inputFacts: Array<Record<string, unknown>>): Record<string, unknown> {
  const facts = inputFacts.map((fact, index) => ({ ...fact, profile_value: null, source_id: `x${index + 1}` }));
  const section = (category: string) => facts
    .map((fact, index) => ({ fact, index }))
    .filter(({ fact }) => fact.category === category)
    .map(({ fact, index }) => ({ text: String(fact.value), fact_ids: [`x${index + 1}`] }));
  return {
    facts,
    professional_summary: {
      profile: [],
      experience: section('experience'),
      education: section('education'),
      skills: section('skill'),
      certifications_languages: [
        ...section('certification'),
        ...section('course'),
        ...section('language')
      ],
      additional: section('additional')
    }
  };
}

class FakeProvider implements StructuredProvider {
  id = 'fake-e2e';
  model = 'modelo-ficticio-8';
  calls = 0;
  facts: Array<Record<string, unknown>>;
  invalid = false;

  constructor(facts: Array<Record<string, unknown>>) {
    this.facts = facts;
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    this.calls += 1;
    assert.equal(request.operation, 'facts');
    const combined = combinedResponse(this.facts);
    const returnValue = combined as { facts: unknown; professional_summary: unknown };
    return {
      json: this.invalid
        ? { facts: 'no-es-un-arreglo', professional_summary: returnValue.professional_summary }
        : combined,
      usage: { inputTokens: 10, outputTokens: 5 },
      model: this.model
    };
  }
}

function processDeps(
  document: ReconstructedDocument,
  provider: StructuredProvider,
  onSave: (
    result: AiResult,
    promptVersion: string,
    analysis: CvAnalysisPersistence,
    profile: CvProfileV2,
    sha256: string
  ) => void,
  onError: (code: string) => void
) {
  return {
    findVisible: async () => makeCvState(),
    claim: async () => 'attempt-e2e',
    download: async () => pdfBytes(),
    extractDocument: async () => document,
    authorizeAi: async () => true,
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: (reconstructed: ReconstructedDocument) => runCvPipeline(reconstructed, provider),
    saveCompleted: async (
      _id: string,
      result: AiResult,
      _attemptId: string,
      promptVersion: string,
      analysis: CvAnalysisPersistence,
      profile: CvProfileV2,
      sha256: string
    ) => {
      onSave(result, promptVersion, analysis, profile, sha256);
    },
    markError: async (_id: string, code: string) => {
      onError(code);
    },
    now: () => Date.now()
  };
}

test('flujo integral: documento, hechos, resumen, persistencia y recuperación UI', async () => {
  const document = makeDocument();
  const provider = new FakeProvider(successFacts(document));
  let payload: Record<string, unknown> | null = null;
  let errorCode = '';

  const outcome = await processCvDocument(
    makeCvState().id,
    processDeps(
      document,
      provider,
      (result, promptVersion, analysis, profile, sha256) => {
        payload = buildCompletedUpdatePayload(result, promptVersion, analysis, profile, sha256);
      },
      (code) => { errorCode = code; }
    )
  );

  assert.equal(outcome.status, 'completed');
  assert.equal(errorCode, '');
  assert.equal(provider.calls, 1);
  assert.ok(payload);
  assert.equal(payload.status, 'completed');
  assert.equal(payload.analysis_status, 'ok');
  assert.equal(payload.prompt_version, 'cv-facts-v3');
  assert.equal(payload.error_code, null);
  assert.equal((payload.analysis_profile as { schema_version?: string }).schema_version, 'cv-profile-v2');
  assert.match(String(payload.file_sha256 || ''), /^[0-9a-f]{64}$/);

  assert.equal(payload.analysis_result, undefined);
  assert.equal(typeof (payload.analysis_profile as { summary?: unknown }).summary, 'string');
  assert.match(String((payload.analysis_profile as { summary: string }).summary), /Ficosa North America/);
  assert.equal(payload.summary, (payload.analysis_profile as { summary: string }).summary);
  assert.ok(String(payload.summary).length > 0);
});

test('MockStructuredProvider recorre el pipeline sin red ni tokens', async () => {
  const document = makeDocument();
  // Valores simulados: no representan consumo real de ningún proveedor.
  const simulatedUsage = { inputTokens: 11, outputTokens: 7 };
  const provider = new MockStructuredProvider([{
    json: combinedResponse(successFacts(document)),
    usage: simulatedUsage,
    model: 'mock-structured-model'
  }]);
  const originalFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = (async () => {
    networkCalls += 1;
    throw new Error('network_not_allowed_in_mock_test');
  }) as typeof fetch;

  const pipeline = await (async () => {
    try {
      return await runCvPipeline(document, provider);
    } finally {
      globalThis.fetch = originalFetch;
    }
  })();

  assert.equal(networkCalls, 0);
  assert.equal(provider.calls.length, 1);
  assert.equal(provider.calls[0].operation, 'facts');
  assert.equal(pipeline.status, 'ok');
  assert.equal(pipeline.persistedAnalysis.summary.status, 'ok');
  assert.equal(pipeline.analysis.model, 'mock-structured-model');
  assert.deepEqual(pipeline.extraction.usage, simulatedUsage);
  assert.equal(pipeline.persistedAnalysis.summary.factIds.length > 0, true);
  assert.equal(pipeline.analysis.analysis.summary.length > 0, true);

  const payload = buildCompletedUpdatePayload(
    pipeline.analysis,
    pipeline.extraction.promptVersion,
    { status: pipeline.status === 'insufficient' ? 'partial' : pipeline.status, result: pipeline.persistedAnalysis }
  );
  assert.equal(payload.analysis_status, 'ok');
  assert.equal(payload.analysis_result, undefined);
});

test('flujo integral parcial: no se convierte en ok y conserva la vista segura', async () => {
  const document = makeDocument();
  const facts = successFacts(document);
  const sql = facts.find((fact) => fact.value === 'SQL');
  assert.ok(sql);
  sql.status = 'ambiguous';
  const provider = new FakeProvider(facts);
  let payload: Record<string, unknown> | null = null;

  const outcome = await processCvDocument(
    makeCvState().id,
    processDeps(document, provider, (result, promptVersion, analysis, profile, sha256) => {
      payload = buildCompletedUpdatePayload(result, promptVersion, analysis, profile, sha256);
    }, () => {})
  );

  assert.equal(outcome.status, 'completed');
  assert.equal(outcome.status === 'completed' ? outcome.analysisStatus : '', 'partial');
  assert.ok(payload);
  assert.equal(payload.analysis_status, 'partial');

  assert.equal(payload.analysis_result, undefined);
  assert.doesNotMatch(String(payload.summary), /SQL/);
});

test('documento antiguo recuperado sin análisis no rompe la vista anterior', () => {
  const doc = {
    status: 'completed',
    analysisStatus: null,
    analysisResult: null,
    summary: 'Resumen anterior',
    experience: [{ company: 'Empresa Ficticia' }],
    education: [],
    skills: {},
    additional: {}
  };
  const analysis = CvCore.normalizeAnalysis(doc);

  assert.equal(analysis.available, false);
  assert.equal(analysis.reason, 'missing');
  assert.equal(doc.summary, 'Resumen anterior');
  assert.equal(doc.experience.length, 1);
});

test('error del proveedor dentro del flujo no guarda ni marca completado', async () => {
  const document = makeDocument();
  const provider = new FakeProvider([]);
  provider.invalid = true;
  let saves = 0;
  let errorCode = '';

  const outcome = await processCvDocument(
    makeCvState().id,
    processDeps(
      document,
      provider,
      () => { saves += 1; },
      (code) => { errorCode = code; }
    )
  );

  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'schema_invalid');
  assert.equal(errorCode, 'schema_invalid');
  assert.equal(saves, 0);
});

test('la extracción estructurada se conserva solo en memoria y no se guarda en el documento', async () => {
  const document = makeDocument();
  const pipeline = await runCvPipeline(document, new FakeProvider(successFacts(document)));
  const serialized = JSON.stringify(pipeline.persistedAnalysis);

  assert.doesNotMatch(serialized, /documentToPromptText|storage_path|service_role/);
  assert.equal(pipeline.persistedAnalysis.facts.length > 0, true);
  assert.deepEqual(Object.keys(pipeline.persistedAnalysis).sort(), [
    'contradictions', 'facts', 'schema_version', 'summary', 'units', 'warnings'
  ]);
  for (const unit of pipeline.persistedAnalysis.units) {
    assert.deepEqual(Object.keys(unit).sort(), [
      'blockIds', 'id', 'kind', 'pageEnd', 'pageStart', 'reliability', 'sectionId'
    ]);
  }
});

test('un error de integración conserva un código controlado', async () => {
  const document = makeDocument();
  const provider = new FakeProvider(successFacts(document));
  const deps = processDeps(document, provider, () => {}, () => {});
  deps.analyzeDocument = async () => {
    throw new AiError('analysis_too_large');
  };

  const outcome = await processCvDocument(makeCvState().id, deps);
  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'analysis_too_large');
});
