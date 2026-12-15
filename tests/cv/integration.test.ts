import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type { ReconstructedDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type {
  AiResult,
  StructuredProvider,
  StructuredRequest,
  StructuredResponse
} from '../../supabase/functions/_shared/cv/ai/types.ts';
import { AiError } from '../../supabase/functions/_shared/errors.ts';
import { runCvPipeline, buildLegacyAnalysis, buildLegacyView } from '../../supabase/functions/_shared/cv/integration.ts';
import { runCvAnalysis } from '../../supabase/functions/_shared/cv/analysis/pipeline.ts';
import { validateFacts } from '../../supabase/functions/_shared/cv/analysis/validate.ts';
import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import type { CvAnalysisPersistence } from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import { makeDoc as makeCvState, pdfBytes } from './helpers.ts';

interface FactInput {
  anchor: string;
  category: string;
  field: string;
  value?: string;
  unitId?: string | null;
  status?: 'explicit' | 'ambiguous';
}

function makeDoc(): ReconstructedDocument {
  return buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Perfil profesional', page: 1 },
      { kind: 'paragraph', text: 'Ana Ficticia', page: 1 },
      { kind: 'paragraph', text: 'ana@ejemplo.test', page: 1 },
      { kind: 'paragraph', text: 'Otra Persona', page: 1 },
      { kind: 'paragraph', text: 'Nombre Extremadamente Largo Para Pruebas De Limite '.repeat(4).trim(), page: 1 },
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] },
      { kind: 'list', text: 'Ficosa México', page: 1, items: ['Ficosa México'] },
      { kind: 'paragraph', text: 'Empresa Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Analista', page: 1 },
      { kind: 'paragraph', text: '2024-2026', page: 1 },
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
  const unit = input.unitId === undefined ? unitId(document, input.anchor) : input.unitId;
  return {
    category: input.category,
    field: input.field,
    value: input.value ?? block?.text ?? '',
    status: input.status || 'explicit',
    unit_id: unit,
    block_ids: [id]
  };
}

class FakeProvider implements StructuredProvider {
  id = 'fake';
  model = 'modelo-ficticio-5c';
  calls = 0;
  facts: Array<Record<string, unknown>> | null;
  error: Error | null;

  constructor(facts: Array<Record<string, unknown>> | null = [], error: Error | null = null) {
    this.facts = facts;
    this.error = error;
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    this.calls += 1;
    assert.equal(request.operation, 'facts');
    if (this.error) throw this.error;
    return {
      json: { facts: this.facts || [] },
      usage: { inputTokens: 120, outputTokens: 40 },
      model: this.model
    };
  }
}

function successfulFacts(document: ReconstructedDocument): Array<Record<string, unknown>> {
  return [
    payload(document, { anchor: 'Ana Ficticia', category: 'identity', field: 'full_name', unitId: null }),
    payload(document, { anchor: 'Ficosa North America', category: 'experience', field: 'company' }),
    payload(document, { anchor: 'Asistente de producción', category: 'experience', field: 'position' }),
    payload(document, { anchor: '2018-2024', category: 'experience', field: 'period' }),
    payload(document, { anchor: 'Universidad Ficticia', category: 'education', field: 'institution' }),
    payload(document, { anchor: 'Licenciatura en Administración', category: 'education', field: 'program' }),
    payload(document, { anchor: '2015-2019', category: 'education', field: 'period' }),
    payload(document, { anchor: 'SQL', category: 'skill', field: 'technical', unitId: null }),
    payload(document, { anchor: 'Certificación en seguridad', category: 'certification', field: 'name', unitId: null }),
    payload(document, { anchor: 'Instituto Ficticio', category: 'certification', field: 'issuer', unitId: null }),
    payload(document, { anchor: 'Inglés', category: 'language', field: 'name', unitId: null }),
    payload(document, { anchor: 'B2', category: 'language', field: 'level', unitId: null })
  ];
}

function makeProcessDeps(
  document: ReconstructedDocument,
  provider: StructuredProvider,
  onSave?: (result: AiResult, promptVersion: string, analysis?: CvAnalysisPersistence) => void,
  onError?: (code: string) => void
) {
  return {
    findVisible: async () => makeCvState(),
    claim: async () => 'attempt-5c',
    download: async () => pdfBytes(),
    extractDocument: async () => document,
    authorizeAi: async () => true,
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: (reconstructed: ReconstructedDocument) => runCvPipeline(reconstructed, provider),
    saveCompleted: async (
      _id: string,
      result: AiResult,
      _attemptId: string,
      promptVersion: string | undefined,
      analysis?: CvAnalysisPersistence
    ) => {
      onSave?.(result, promptVersion || '', analysis);
    },
    markError: async (_id: string, code: string) => {
      onError?.(code);
    },
    now: () => Date.now()
  };
}

test('dos nombres distintos no eligen uno arbitrariamente', async () => {
  const document = makeDoc();
  const facts = successfulFacts(document);
  facts.push(payload(document, {
    anchor: 'Otra Persona', category: 'identity', field: 'full_name', unitId: null
  }));
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.ok(pipeline.contradictions.some((entry) => entry.code === 'identity_conflict'));
  assert.equal(pipeline.analysis.analysis.candidateName, null);
});

test('un nombre que supera el límite legacy no se guarda truncado', async () => {
  const document = makeDoc();
  const longName = document.blocks.find(
    (block) => block.text.startsWith('Nombre Extremadamente Largo')
  );
  assert.ok(longName);
  const facts = successfulFacts(document).filter(
    (fact) => !(fact.category === 'identity' && fact.field === 'full_name')
  );
  facts.push(payload(document, {
    anchor: longName.text as string,
    category: 'identity',
    field: 'full_name',
    unitId: null
  }));
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.equal(pipeline.analysis.analysis.candidateName, null);
});

test('un periodo suelto no crea una experiencia ni formación fantasma', async () => {
  const document = makeDoc();
  const facts = [
    payload(document, { anchor: '2018-2024', category: 'experience', field: 'period' }),
    payload(document, { anchor: '2015-2019', category: 'education', field: 'period' }),
    payload(document, { anchor: 'SQL', category: 'skill', field: 'technical', unitId: null })
  ];
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.deepEqual(pipeline.analysis.analysis.experience, []);
  assert.deepEqual(pipeline.analysis.analysis.education, []);
  assert.ok(pipeline.result.summary.sections.some((section) => section.kind === 'experience'));
});

test('el resumen persistido se recorta en el límite y lo señala', () => {
  const longText = 'palabra '.repeat(80).trim() + '.';
  const statements = Array.from({ length: 30 }, (_, index) => ({
    text: `${index} ${longText}`,
    factIds: [`f${index}`]
  }));
  const view = buildLegacyView({
    facts: [],
    contradictions: [],
    warnings: [],
    summary: {
      status: 'ok',
      sections: [{ kind: 'experience', heading: 'Experiencia', statements }],
      factIds: statements.map((statement) => statement.factIds[0]),
      excludedFactIds: []
    }
  });

  assert.equal(view.truncated, true);
  assert.ok(view.analysis.summary.length <= 12000);
  assert.ok(view.analysis.summary.length > 0);
});

test('un resumen recortado se marca como parcial, no como ok', async () => {
  const lines = Array.from({ length: 30 }, (_, index) =>
    `Habilidad ${index} ${'x'.repeat(450)}`
  );
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Habilidades', page: 1 },
      ...lines.map((line) => ({
        kind: 'list' as const,
        text: line,
        page: 1,
        items: [line]
      }))
    ]
  }]);
  const facts = document.blocks
    .filter((block) => block.kind === 'list')
    .map((block) => ({
      category: 'skill',
      field: 'technical',
      value: block.text,
      status: 'explicit',
      unit_id: null,
      block_ids: [block.id]
    }));
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.equal(pipeline.persistenceTruncated, true);
  assert.equal(pipeline.status, 'partial');
  assert.equal(pipeline.persistedAnalysis.summary.status, 'partial');
  assert.ok(pipeline.analysis.analysis.summary.length <= 12000);
});

test('pipeline completo: hechos verificables, resumen seguro y vista legacy', async () => {
  const document = makeDoc();
  const provider = new FakeProvider(successfulFacts(document));
  const pipeline = await runCvPipeline(document, provider);

  assert.equal(provider.calls, 1);
  assert.equal(pipeline.status, 'ok');
  assert.equal(pipeline.analysis.analysis.candidateName, 'Ana Ficticia');
  assert.match(pipeline.analysis.analysis.summary, /Ficosa North America/);
  assert.equal(pipeline.analysis.analysis.experience.length, 1);
  assert.equal(pipeline.analysis.analysis.experience[0].company, 'Ficosa North America');
  assert.equal(pipeline.analysis.analysis.education[0].institution, 'Universidad Ficticia');
  assert.deepEqual(pipeline.analysis.analysis.skills.technical, ['SQL']);
  assert.deepEqual(pipeline.analysis.analysis.additional.certifications, ['Certificación en seguridad']);
  assert.deepEqual(pipeline.analysis.analysis.additional.languages, ['Inglés']);
  assert.equal(
    pipeline.analysis.analysis.additional.languages.some((value) => value.includes('nivel:')),
    false
  );
  assert.equal(pipeline.analysis.model, 'modelo-ficticio-5c');
  assert.equal(pipeline.extraction.promptVersion, 'cv-facts-v2');
  assert.equal(pipeline.counts.rejected, 0);

  const summaryIds = pipeline.result.summary.factIds;
  assert.equal(new Set(summaryIds).size, summaryIds.length);
  assert.equal(
    summaryIds.some((id) => pipeline.result.summary.excludedFactIds.includes(id)),
    false
  );
});

test('la trazabilidad conserva bloques y unidades del documento', async () => {
  const document = makeDoc();
  const pipeline = await runCvPipeline(document, new FakeProvider(successfulFacts(document)));
  const blockIds = new Set(document.blocks.map((block) => block.id));
  const unitIds = new Set(document.units.map((unit) => unit.id));

  for (const entry of pipeline.result.facts) {
    assert.ok(entry.fact.blockIds.every((id) => blockIds.has(id)));
    for (const evidence of entry.fact.evidence) {
      assert.ok(blockIds.has(evidence.blockId));
      assert.ok(evidence.text.length > 0);
    }
    if (entry.fact.unitId) assert.ok(unitIds.has(entry.fact.unitId));
  }
  assert.ok(pipeline.result.facts.length > 0);
});

test('documento sin hechos suficientes no genera un resumen exitoso', async () => {
  const document = makeDoc();
  const pipeline = await runCvPipeline(document, new FakeProvider([]));

  assert.equal(pipeline.status, 'insufficient');
  assert.equal(pipeline.analysis.analysis.summary, '');
  assert.deepEqual(pipeline.analysis.analysis.experience, []);
  assert.equal(pipeline.counts.valid, 0);
});

test('hechos ambiguos o unidades no fiables no se promocionan', async () => {
  const document = makeDoc();
  const experienceUnit = unitId(document, 'Ficosa North America');
  const unit = document.units.find((candidate) => candidate.id === experienceUnit);
  assert.ok(unit);
  unit.reliability = 'heuristic';

  const facts = successfulFacts(document);
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.equal(pipeline.status, 'partial');
  assert.ok(pipeline.counts.ambiguous >= 1);
  assert.equal(pipeline.analysis.analysis.experience.length, 0);
  assert.ok(pipeline.analysis.analysis.skills.technical.includes('SQL'));
});

test('una contradicción bloqueante excluye los hechos afectados', async () => {
  const document = makeDoc();
  const facts = successfulFacts(document);
  facts.push(payload(document, { anchor: 'Ficosa México', category: 'experience', field: 'company' }));
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.equal(pipeline.status, 'partial');
  assert.ok(pipeline.contradictions.some(
    (entry) => entry.code === 'field_conflict' && entry.blocking
  ));
  assert.equal(pipeline.analysis.analysis.experience.length, 1);
  assert.equal(pipeline.analysis.analysis.experience[0].company, '');
  assert.ok(pipeline.result.summary.excludedFactIds.includes('f2'));
  assert.ok(pipeline.result.summary.excludedFactIds.includes('f13'));
  assert.ok(pipeline.analysis.analysis.skills.technical.includes('SQL'));
});

test('un periodo incompleto avisa sin inventar la fecha', async () => {
  const document = makeDoc();
  const facts = successfulFacts(document);
  const period = facts.find((fact) => fact.field === 'period' && fact.value === '2018-2024');
  assert.ok(period);
  period.value = '2018';
  const pipeline = await runCvPipeline(document, new FakeProvider(facts));

  assert.ok(pipeline.warnings.some((warning) => warning.code === 'incomplete_period'));
  assert.match(pipeline.analysis.analysis.summary, /2018/);
  assert.doesNotMatch(pipeline.analysis.analysis.summary, /2024/);
});

test('una respuesta estructurada inválida se rechaza sin resumen', async () => {
  const document = makeDoc();
  const provider = new FakeProvider(null);
  provider.error = null;
  provider.generate = async () => ({
    json: { facts: 'no-es-un-arreglo' },
    usage: { inputTokens: 1, outputTokens: 1 },
    model: 'modelo-ficticio-5c'
  });

  await assert.rejects(
    () => runCvPipeline(document, provider),
    (error: unknown) => error instanceof AiError && error.code === 'schema_invalid'
  );
});

test('los IDs duplicados y vacíos no llegan a la vista legacy', () => {
  const document = makeDoc();
  const validated = validateFacts([
    {
      id: 'f1',
      category: 'skill',
      field: 'technical',
      value: 'SQL',
      status: 'explicit',
      unitId: null,
      blockIds: [blockId(document, 'SQL')],
      evidence: [{
        blockId: blockId(document, 'SQL'),
        page: 1,
        section: 'Habilidades',
        text: 'SQL'
      }]
    },
    {
      id: 'f1',
      category: 'skill',
      field: 'technical',
      value: 'Excel',
      status: 'explicit',
      unitId: null,
      blockIds: [blockId(document, 'Excel')],
      evidence: [{
        blockId: blockId(document, 'Excel'),
        page: 1,
        section: 'Habilidades',
        text: 'Excel'
      }]
    },
    {
      id: '',
      category: 'skill',
      field: 'technical',
      value: 'SQL',
      status: 'explicit',
      unitId: null,
      blockIds: [blockId(document, 'SQL')],
      evidence: [{
        blockId: blockId(document, 'SQL'),
        page: 1,
        section: 'Habilidades',
        text: 'SQL'
      }]
    }
  ], document);
  const result = runCvAnalysis(validated.facts, document);
  const legacy = buildLegacyAnalysis(result);

  assert.deepEqual(legacy.skills.technical, []);
  assert.equal(result.summary.factIds.includes(''), false);
});

test('el resumen no duplica hechos ni afirmaciones', async () => {
  const document = makeDoc();
  const pipeline = await runCvPipeline(document, new FakeProvider(successfulFacts(document)));
  const ids = pipeline.result.summary.sections.flatMap((section) =>
    section.statements.flatMap((statement) => statement.factIds)
  );

  assert.equal(new Set(pipeline.result.summary.factIds).size, pipeline.result.summary.factIds.length);
  assert.deepEqual(
    Array.from(new Set(ids)),
    pipeline.result.summary.factIds
  );
  assert.equal(
    pipeline.analysis.analysis.additional.certifications.filter(
      (value) => value === 'Certificación en seguridad'
    ).length,
    1
  );
});

test('cv-process ejecuta el pipeline y guarda la vista legacy sin duplicar', async () => {
  const document = makeDoc();
  const provider = new FakeProvider(successfulFacts(document));
  let saved: AiResult | null = null;
  let savedPrompt = '';
  let savedSummary = '';
  let savedAnalysis: CvAnalysisPersistence | undefined;
  let errorCode = '';
  let saves = 0;

  const outcome = await processCvDocument(makeCvState().id, {
    findVisible: async () => makeCvState(),
    claim: async () => 'attempt-5c',
    download: async () => pdfBytes(),
    extractDocument: async () => document,
    authorizeAi: async () => true,
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: (reconstructed) => runCvPipeline(reconstructed, provider),
    saveCompleted: async (_id, result, _attemptId, promptVersion, analysis) => {
      saves += 1;
      saved = result;
      savedPrompt = promptVersion || '';
      savedSummary = result.analysis.summary;
      savedAnalysis = analysis;
    },
    markError: async (_id, code) => { errorCode = code; },
    now: () => Date.now()
  });

  assert.equal(outcome.status, 'completed');
  assert.equal(provider.calls, 1);
  assert.equal(errorCode, '');
  assert.equal(saves, 1);
  assert.equal(savedPrompt, 'cv-facts-v2');
  assert.match(savedSummary, /Ficosa North America/);
  assert.ok(saved);
  assert.equal(saved.model, 'modelo-ficticio-5c');
  assert.equal(savedAnalysis?.status, 'ok');
  assert.equal(savedAnalysis?.result.schema_version, 'cv-analysis-v1');
  assert.equal(savedAnalysis?.result.units.length, document.units.length);
  assert.ok((savedAnalysis?.result.facts.length || 0) > 0);
  assert.ok((savedAnalysis?.result.summary.factIds.length || 0) > 0);
});

test('cv-process no marca éxito cuando el pipeline no produce resumen', async () => {
  const document = makeDoc();
  const provider = new FakeProvider([]);
  let saves = 0;
  let errorCode = '';

  const outcome = await processCvDocument(
    makeCvState().id,
    makeProcessDeps(
      document,
      provider,
      () => { saves += 1; },
      (code) => { errorCode = code; }
    )
  );

  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'summary_length');
  assert.equal(saves, 0);
  assert.equal(errorCode, 'summary_length');
});

test('cv-process sanea una respuesta estructurada inválida', async () => {
  const document = makeDoc();
  const provider = new FakeProvider(null);
  provider.generate = async () => ({
    json: { facts: 'no-es-un-arreglo' },
    usage: { inputTokens: 1, outputTokens: 1 },
    model: 'modelo-ficticio-5c'
  });
  let errorCode = '';

  const outcome = await processCvDocument(
    makeCvState().id,
    makeProcessDeps(document, provider, undefined, (code) => { errorCode = code; })
  );

  assert.equal(outcome.status, 'error');
  assert.equal(outcome.status === 'error' ? outcome.code : '', 'schema_invalid');
  assert.equal(errorCode, 'schema_invalid');
});

test('cv-process no reprocesa un documento ya completado', async () => {
  const document = makeDoc();
  const provider = new FakeProvider(successfulFacts(document));
  const deps = makeProcessDeps(document, provider);
  const completed = { ...makeCvState({ status: 'completed' }) };
  deps.findVisible = async () => completed;

  const outcome = await processCvDocument(completed.id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(provider.calls, 0);
});
