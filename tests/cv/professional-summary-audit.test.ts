import { test } from 'node:test';
import assert from 'node:assert/strict';

import type {
  CvAnalysisResult,
  ValidatedFact
} from '../../supabase/functions/_shared/cv/analysis/types.ts';
import type { CvFact } from '../../supabase/functions/_shared/cv/facts/types.ts';
import type { StructuredProvider } from '../../supabase/functions/_shared/cv/ai/types.ts';
import {
  PROFESSIONAL_SUMMARY_MAX_EVIDENCE_PER_FACT,
  PROFESSIONAL_SUMMARY_MAX_FACTS,
  PROFESSIONAL_SUMMARY_MAX_INPUT_CHARS,
  ProfessionalSummaryAuthorizationLostError,
  buildProfessionalSummaryInput,
  generateProfessionalSummary,
  isProfessionalSummaryAuthorizationLostError,
  prepareProfessionalSummaryInput,
  validateProfessionalSummaryResponse
} from '../../supabase/functions/_shared/cv/analysis/professional_summary.ts';
import { buildLegacyView } from '../../supabase/functions/_shared/cv/integration.ts';
import { processCvDocument } from '../../supabase/functions/_shared/cv/process.ts';
import type { ProcessDeps } from '../../supabase/functions/_shared/cv/process.ts';
import { makeDoc, makePipelineDocument, pdfBytes } from './helpers.ts';

function makeFact(
  overrides: Partial<CvFact> & Pick<CvFact, 'id' | 'category' | 'field' | 'value'>
): CvFact {
  const { value, ...rest } = overrides;
  const blockIds = overrides.blockIds || ['b1'];
  return {
    status: 'explicit',
    unitId: null,
    blockIds,
    evidence: blockIds.map((blockId) => ({
      blockId,
      page: 1,
      section: null,
      text: overrides.evidence?.[0]?.text || value
    })),
    ...rest,
    value
  };
}

function makeResult(facts: CvFact[], summaryStatus: CvAnalysisResult['summary']['status'] = 'ok'): CvAnalysisResult {
  const entries: ValidatedFact[] = facts.map((fact) => ({
    fact,
    validity: 'valid',
    issueCodes: []
  }));
  return {
    facts: entries,
    contradictions: [],
    warnings: [],
    summary: {
      status: summaryStatus,
      sections: [],
      factIds: [],
      excludedFactIds: []
    }
  };
}

function responseWith(overrides: Record<string, unknown[]> = {}) {
  return {
    profile: [],
    experience: [],
    education: [],
    skills: [],
    certifications_languages: [],
    additional: [],
    ...overrides
  };
}

test('grounding: rechaza recombinar hechos y conserva la afirmación respaldada', () => {
  const facts = [
    makeFact({
      id: 'f1',
      category: 'experience',
      field: 'position',
      value: 'Analista de datos',
      unitId: 'u1',
      blockIds: ['b1']
    }),
    makeFact({
      id: 'f2',
      category: 'experience',
      field: 'responsibility',
      value: 'Gestión de sistemas',
      unitId: 'u1',
      blockIds: ['b2']
    })
  ];
  const result = validateProfessionalSummaryResponse(responseWith({
    experience: [
      { text: 'Analista de sistemas', fact_ids: ['f1', 'f2'] },
      { text: 'Analista de datos y gestión de sistemas', fact_ids: ['f1', 'f2'] }
    ]
  }), facts);

  assert.equal(result.sections.length, 1);
  assert.deepEqual(
    result.sections[0].statements.map((statement) => statement.text),
    ['Analista de datos y gestión de sistemas']
  );
  assert.equal(result.droppedCount, 1);
});

test('grounding: no combina números de un hecho con unidades de otro', () => {
  const facts = [
    makeFact({ id: 'f1', category: 'additional', field: 'note', value: '5' }),
    makeFact({ id: 'f2', category: 'skill', field: 'technical', value: 'años' })
  ];
  const result = validateProfessionalSummaryResponse(responseWith({
    profile: [{ text: '5 años', fact_ids: ['f1', 'f2'] }]
  }), facts);
  assert.equal(result.sections.length, 0);
  assert.equal(result.droppedCount, 1);
});

test('unidades: certificación no se asocia con institución de otra unidad', () => {
  const name = makeFact({
    id: 'c1',
    category: 'certification',
    field: 'name',
    value: 'Certificación en seguridad',
    unitId: 'u1',
    blockIds: ['b1']
  });
  const issuerOtherUnit = makeFact({
    id: 'c2',
    category: 'certification',
    field: 'issuer',
    value: 'Instituto Dos',
    unitId: 'u2',
    blockIds: ['b2']
  });
  const rejected = validateProfessionalSummaryResponse(responseWith({
    certifications_languages: [
      { text: 'Certificación en seguridad Instituto Dos', fact_ids: ['c1', 'c2'] }
    ]
  }), [name, issuerOtherUnit]);
  assert.equal(rejected.sections.length, 0);

  const issuerOwnUnit = makeFact({
    id: 'c3',
    category: 'certification',
    field: 'issuer',
    value: 'Instituto Dos',
    unitId: 'u1',
    blockIds: ['b3']
  });
  const accepted = validateProfessionalSummaryResponse(responseWith({
    certifications_languages: [
      { text: 'Certificación en seguridad Instituto Dos', fact_ids: ['c1', 'c3'] }
    ]
  }), [name, issuerOwnUnit]);
  assert.equal(accepted.sections.length, 1);
});

test('unidades: curso no se asocia con emisor de otra unidad', () => {
  const name = makeFact({
    id: 'co1',
    category: 'course',
    field: 'name',
    value: 'Curso de Excel',
    unitId: 'u1',
    blockIds: ['b1']
  });
  const issuerOtherUnit = makeFact({
    id: 'co2',
    category: 'course',
    field: 'issuer',
    value: 'Instituto Dos',
    unitId: 'u2',
    blockIds: ['b2']
  });
  const rejected = validateProfessionalSummaryResponse(responseWith({
    certifications_languages: [
      { text: 'Curso de Excel Instituto Dos', fact_ids: ['co1', 'co2'] }
    ]
  }), [name, issuerOtherUnit]);
  assert.equal(rejected.sections.length, 0);

  const issuerOwnUnit = makeFact({
    id: 'co3',
    category: 'course',
    field: 'issuer',
    value: 'Instituto Dos',
    unitId: 'u1',
    blockIds: ['b3']
  });
  const accepted = validateProfessionalSummaryResponse(responseWith({
    certifications_languages: [
      { text: 'Curso de Excel Instituto Dos', fact_ids: ['co1', 'co3'] }
    ]
  }), [name, issuerOwnUnit]);
  assert.equal(accepted.sections.length, 1);
});

test('unidades: formación no mezcla programa e institución de unidades distintas', () => {
  const program = makeFact({
    id: 'e1',
    category: 'education',
    field: 'program',
    value: 'Administración',
    unitId: 'u1',
    blockIds: ['b1']
  });
  const institutionOtherUnit = makeFact({
    id: 'e2',
    category: 'education',
    field: 'institution',
    value: 'Universidad Dos',
    unitId: 'u2',
    blockIds: ['b2']
  });
  const rejected = validateProfessionalSummaryResponse(responseWith({
    profile: [
      { text: 'Administración Universidad Dos', fact_ids: ['e1', 'e2'] }
    ]
  }), [program, institutionOtherUnit]);
  assert.equal(rejected.sections.length, 0);

  const institutionOwnUnit = makeFact({
    id: 'e3',
    category: 'education',
    field: 'institution',
    value: 'Universidad Dos',
    unitId: 'u1',
    blockIds: ['b3']
  });
  const accepted = validateProfessionalSummaryResponse(responseWith({
    profile: [
      { text: 'Administración Universidad Dos', fact_ids: ['e1', 'e3'] }
    ]
  }), [program, institutionOwnUnit]);
  assert.equal(accepted.sections.length, 1);
});

test('unidades: idioma no se asocia con nivel de otro bloque o unidad', () => {
  const name = makeFact({
    id: 'l1',
    category: 'language',
    field: 'name',
    value: 'Inglés',
    unitId: 'u1',
    blockIds: ['b1']
  });
  const levelOtherBlock = makeFact({
    id: 'l2',
    category: 'language',
    field: 'level',
    value: 'B2',
    unitId: 'u1',
    blockIds: ['b2']
  });
  const rejected = validateProfessionalSummaryResponse(responseWith({
    certifications_languages: [
      { text: 'Inglés B2', fact_ids: ['l1', 'l2'] }
    ]
  }), [name, levelOtherBlock]);
  assert.equal(rejected.sections.length, 0);

  const levelSharedBlock = makeFact({
    id: 'l3',
    category: 'language',
    field: 'level',
    value: 'B2',
    unitId: 'u1',
    blockIds: ['b1']
  });
  const accepted = validateProfessionalSummaryResponse(responseWith({
    certifications_languages: [
      { text: 'Inglés B2', fact_ids: ['l1', 'l3'] }
    ]
  }), [name, levelSharedBlock]);
  assert.equal(accepted.sections.length, 1);
});

test('privacidad: la segunda llamada no recibe texto de evidencia ni identidad/contacto', () => {
  const piiBlock = 'Ana Ficticia · ana@ejemplo.test · 555-123-4567 · Excel';
  const identity = makeFact({
    id: 'id1',
    category: 'identity',
    field: 'full_name',
    value: 'Ana Ficticia',
    blockIds: ['b1'],
    evidence: [{ blockId: 'b1', page: 1, section: 'Perfil profesional', text: piiBlock }]
  });
  const excel = makeFact({
    id: 'f1',
    category: 'skill',
    field: 'technical',
    value: 'Excel',
    blockIds: ['b1'],
    evidence: [
      { blockId: 'b1', page: 1, section: 'Perfil profesional', text: piiBlock },
      { blockId: 'b2', page: 1, section: 'Habilidades', text: 'Excel' },
      { blockId: 'b1', page: 1, section: 'Perfil profesional', text: piiBlock }
    ]
  });
  const sql = makeFact({
    id: 'f2',
    category: 'skill',
    field: 'technical',
    value: 'SQL',
    blockIds: ['b1'],
    evidence: [{ blockId: 'b1', page: 1, section: 'Perfil profesional', text: piiBlock }]
  });

  const input = buildProfessionalSummaryInput(makeResult([identity, excel, sql]));
  const serialized = JSON.stringify(input);
  assert.equal(serialized.includes('Ana Ficticia'), false);
  assert.equal(serialized.includes('ana@ejemplo.test'), false);
  assert.equal(serialized.includes('555-123-4567'), false);
  assert.equal(serialized.includes('"text"'), false);
  assert.deepEqual(input.facts.map((fact) => fact.id), ['f1', 'f2']);
  assert.deepEqual(input.facts[0].evidence.map((entry) => entry.blockId), ['b1', 'b2']);
  assert.deepEqual(input.facts[1].evidence, []);
  for (const fact of input.facts) {
    assert.ok(fact.evidence.length <= PROFESSIONAL_SUMMARY_MAX_EVIDENCE_PER_FACT);
    for (const evidence of fact.evidence) {
      assert.deepEqual(Object.keys(evidence).sort(), ['blockId', 'page', 'section']);
    }
  }
});

test('revalidación: no hay segunda llamada si el estado fue revocado', async () => {
  const facts = [makeFact({
    id: 'f1',
    category: 'experience',
    field: 'position',
    value: 'Analista de datos',
    unitId: 'u1'
  })];
  const result = makeResult(facts);
  let calls = 0;
  const provider: StructuredProvider = {
    id: 'mock',
    model: 'mock-model',
    generate: async () => {
      calls += 1;
      return {
        json: responseWith({ profile: [{ text: 'Analista de datos', fact_ids: ['f1'] }] }),
        usage: { inputTokens: 1, outputTokens: 1 },
        model: 'mock-model'
      };
    }
  };

  await assert.rejects(
    () => generateProfessionalSummary(result, provider, {
      authorizeProviderCall: async () => false
    }),
    (error: unknown) => isProfessionalSummaryAuthorizationLostError(error)
  );
  assert.equal(calls, 0);
});

test('revalidación: processCvDocument devuelve conflict/lease_lost sin guardar ni marcar error', async () => {
  let authorizations = 0;
  let saves = 0;
  let errors = 0;
  const deps: ProcessDeps = {
    findVisible: async () => makeDoc(),
    claim: async () => 'attempt-1',
    download: async () => pdfBytes(),
    extractDocument: async () => makePipelineDocument(),
    authorizeAi: async () => {
      authorizations += 1;
      return authorizations === 1;
    },
    acquireHashReservation: async () => ({ status: 'acquired' }),
    analyzeDocument: async (_document, options) => {
      const allowed = await options?.authorizeSummary?.();
      if (!allowed) throw new ProfessionalSummaryAuthorizationLostError();
      throw new Error('No debe continuar');
    },
    saveCompleted: async () => { saves += 1; },
    markError: async () => { errors += 1; },
    now: () => Date.now()
  };

  const outcome = await processCvDocument(makeDoc().id, deps);
  assert.equal(authorizations, 2);
  assert.equal(outcome.status, 'conflict');
  assert.equal(outcome.status === 'conflict' ? outcome.reason : '', 'lease_lost');
  assert.equal(saves, 0);
  assert.equal(errors, 0);
});

test('límites: acota hechos y caracteres sin truncar valores', async () => {
  const facts = Array.from({ length: 90 }, (_, index) => makeFact({
    id: `f${index + 1}`,
    category: 'skill',
    field: 'technical',
    value: `Herramienta ${index + 1} ${'x'.repeat(350)}`,
    blockIds: [`b${index + 1}`],
    evidence: [{
      blockId: `b${index + 1}`,
      page: 1,
      section: 'Habilidades',
      text: `Herramienta ${index + 1}`
    }]
  }));
  const result = makeResult(facts);
  const prepared = prepareProfessionalSummaryInput(result);

  assert.ok(prepared.includedFacts.length <= PROFESSIONAL_SUMMARY_MAX_FACTS);
  assert.ok(prepared.includedFacts.length > 0);
  assert.ok(prepared.omittedCount > 0);
  assert.ok(prepared.inputChars <= PROFESSIONAL_SUMMARY_MAX_INPUT_CHARS);
  assert.equal(JSON.stringify(prepared.input).length, prepared.inputChars);
  for (const item of prepared.input.facts) {
    const original = facts.find((fact) => fact.id === item.id);
    assert.ok(original);
    assert.equal(item.value, original.value);
  }

  let calls = 0;
  const provider: StructuredProvider = {
    id: 'mock',
    model: 'mock-model',
    generate: async () => {
      calls += 1;
      return {
        json: responseWith({ profile: [] }),
        usage: { inputTokens: 1, outputTokens: 1 },
        model: 'mock-model'
      };
    }
  };
  const huge = makeFact({
    id: 'huge',
    category: 'skill',
    field: 'technical',
    value: 'x'.repeat(PROFESSIONAL_SUMMARY_MAX_INPUT_CHARS + 100)
  });
  const fallback = await generateProfessionalSummary(makeResult([huge]), provider);
  assert.equal(calls, 0);
  assert.equal(fallback.summary.source, 'deterministic');
  assert.ok(fallback.warnings.some((warning) => warning.code === 'professional_summary_fallback'));
});

test('profileValue: se usa el valor validado y se ignoran traducciones no seguras o protegidas', async () => {
  const position = makeFact({
    id: 'f1',
    category: 'experience',
    field: 'position',
    value: 'Data Analyst',
    profileValue: 'Analista de datos',
    unitId: 'u1',
    blockIds: ['b1']
  });
  const company = makeFact({
    id: 'f2',
    category: 'experience',
    field: 'company',
    value: 'Acme Corp',
    profileValue: 'Empresa Traducida',
    unitId: 'u1',
    blockIds: ['b2']
  });
  const invalidTranslation = makeFact({
    id: 'f3',
    category: 'experience',
    field: 'position',
    value: 'Data Analyst',
    profileValue: 'Gerente de datos',
    unitId: 'u2',
    blockIds: ['b3']
  });

  const result = makeResult([position, company, invalidTranslation]);
  const input = buildProfessionalSummaryInput(result);
  assert.equal(input.facts.find((fact) => fact.id === 'f1')?.displayValue, 'Analista de datos');
  assert.equal(input.facts.find((fact) => fact.id === 'f2')?.displayValue, 'Acme Corp');
  assert.equal(input.facts.find((fact) => fact.id === 'f3')?.displayValue, 'Data Analyst');

  const accepted = validateProfessionalSummaryResponse(responseWith({
    profile: [{ text: 'Analista de datos en Acme Corp', fact_ids: ['f1', 'f2'] }]
  }), [position, company]);
  assert.equal(accepted.sections.length, 1);
  const rejected = validateProfessionalSummaryResponse(responseWith({
    profile: [{ text: 'Gerente de datos', fact_ids: ['f3'] }]
  }), [invalidTranslation]);
  assert.equal(rejected.sections.length, 0);

  const legacySource = makeResult([position, company]);
  legacySource.summary = {
    status: 'ok',
    sections: [{
      kind: 'experience',
      heading: 'Experiencia profesional',
      statements: [{
        text: 'Experiencia profesional documentada como Analista de datos en Acme Corp.',
        factIds: ['f1', 'f2']
      }]
    }],
    factIds: ['f1', 'f2'],
    excludedFactIds: []
  };
  const legacy = buildLegacyView(legacySource);
  assert.equal(legacy.analysis.experience[0]?.position, 'Analista de datos');
  assert.equal(legacy.analysis.experience[0]?.company, 'Acme Corp');

  const provider: StructuredProvider = {
    id: 'mock',
    model: 'mock-model',
    generate: async () => { throw new Error('proveedor no disponible'); }
  };
  const fallback = await generateProfessionalSummary(makeResult([position, company]), provider);
  const fallbackText = fallback.summary.sections
    .flatMap((section) => section.statements.map((statement) => statement.text))
    .join(' ');
  assert.match(fallbackText, /Analista de datos/);
  assert.doesNotMatch(fallbackText, /Data Analyst/);
});
