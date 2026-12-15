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
    return {
      json: this.invalid ? { facts: 'no-es-un-arreglo' } : { facts: this.facts },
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
  assert.equal(payload.prompt_version, 'cv-facts-v2');
  assert.equal(payload.error_code, null);
  assert.equal((payload.analysis_profile as { schema_version?: string }).schema_version, 'cv-profile-v2');
  assert.match(String(payload.file_sha256 || ''), /^[0-9a-f]{64}$/);

  const analysis = payload.analysis_result;
  assert.equal(analysis.schema_version, 'cv-analysis-v1');
  const blockIds = new Set(document.blocks.map((block) => block.id));
  const unitIds = new Set(document.units.map((unit) => unit.id));
  assert.ok(analysis.units.every((unit) => unitIds.has(unit.id)));
  assert.ok(analysis.facts.length > 0);
  for (const entry of analysis.facts) {
    assert.ok(entry.fact.blockIds.every((id: string) => blockIds.has(id)));
    assert.ok(entry.fact.evidence.every((evidence: { blockId: string }) => blockIds.has(evidence.blockId)));
  }
  assert.ok(analysis.summary.factIds.length > 0);

  const recovered = CvCore.normalizeAnalysis({
    status: 'completed',
    analysisStatus: payload.analysis_status,
    analysisResult: payload.analysis_result
  });
  assert.equal(recovered.available, true);
  assert.equal(recovered.status, 'ok');
  assert.equal(recovered.counts.facts, analysis.facts.length);
  assert.ok(recovered.counts.valid > 0);
  assert.equal(recovered.categories.length >= 5, true);
  assert.ok(recovered.summary.factRefs.length > 0);
  assert.ok(recovered.units.length > 0);
});

test('MockStructuredProvider recorre el pipeline sin red ni tokens', async () => {
  const document = makeDocument();
  // Valores simulados: no representan consumo real de ningún proveedor.
  const simulatedUsage = { inputTokens: 11, outputTokens: 7 };
  const provider = new MockStructuredProvider([{
    json: { facts: successFacts(document) },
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
  assert.equal(payload.analysis_result.schema_version, 'cv-analysis-v1');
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

  const recovered = CvCore.normalizeAnalysis({
    status: 'completed',
    analysisStatus: payload.analysis_status,
    analysisResult: payload.analysis_result
  });
  assert.equal(recovered.status, 'partial');
  assert.ok(recovered.counts.ambiguous > 0);
  const skillCategory = recovered.categories.find((category) => category.id === 'skill');
  assert.ok(skillCategory);
  const sqlFact = skillCategory.facts.find((fact) => fact.value === 'SQL');
  assert.ok(sqlFact);
  assert.equal(sqlFact.validity, 'ambiguous');
  assert.equal(payload.analysis_result.summary.factIds.includes(sqlFact.id), false);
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

test('el contrato persistido no incluye documento completo ni claves ajenas', async () => {
  const document = makeDocument();
  const pipeline = await runCvPipeline(document, new FakeProvider(successFacts(document)));
  const serialized = JSON.stringify(pipeline.persistedAnalysis);

  assert.doesNotMatch(serialized, /documentToPromptText|storage_path|service_role/);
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
