import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type {
  DocumentSection,
  DocumentUnit,
  ReconstructedDocument
} from '../../supabase/functions/_shared/cv/document.ts';
import type { CvFact } from '../../supabase/functions/_shared/cv/facts/types.ts';
import { runCvAnalysis } from '../../supabase/functions/_shared/cv/analysis/pipeline.ts';
import { validateFacts } from '../../supabase/functions/_shared/cv/analysis/validate.ts';
import { detectContradictions } from '../../supabase/functions/_shared/cv/analysis/contradictions.ts';
import { buildSafeSummary } from '../../supabase/functions/_shared/cv/analysis/summary.ts';
import { messageFor, severityFor } from '../../supabase/functions/_shared/cv/analysis/warnings.ts';
import type { ValidatedFact } from '../../supabase/functions/_shared/cv/analysis/types.ts';

function makeDoc(): ReconstructedDocument {
  return buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Perfil profesional', page: 1 },
      { kind: 'paragraph', text: 'Ana Ficticia', page: 1 },
      { kind: 'paragraph', text: 'ana@ejemplo.test', page: 1 },
      { kind: 'paragraph', text: 'Otra Persona', page: 1 },
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'paragraph', text: 'Analista de producción', page: 1 },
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
      { kind: 'list', text: 'MySQL', page: 1, items: ['MySQL'] },
      { kind: 'list', text: 'C++', page: 1, items: ['C++'] },
      { kind: 'list', text: 'C#', page: 1, items: ['C#'] },
      { kind: 'list', text: 'SQL_Server', page: 1, items: ['SQL_Server'] },
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Certificación en seguridad', page: 1 },
      { kind: 'paragraph', text: 'Instituto Ficticio', page: 1 },
      { kind: 'paragraph', text: '2020', page: 1 },
      { kind: 'paragraph', text: 'Certificación en calidad', page: 1 },
      { kind: 'paragraph', text: 'Instituto Dos', page: 1 },
      { kind: 'heading', text: 'Idiomas', page: 1 },
      { kind: 'paragraph', text: 'Inglés', page: 1 },
      { kind: 'paragraph', text: 'Español', page: 1 },
      { kind: 'paragraph', text: 'B2', page: 1 },
      { kind: 'paragraph', text: 'C1', page: 1 },
      { kind: 'paragraph', text: 'Inglés B2', page: 1 },
      { kind: 'heading', text: 'Información adicional', page: 1 },
      { kind: 'paragraph', text: 'Nota uno', page: 1 },
      { kind: 'paragraph', text: 'Nota dos', page: 1 }
    ]
  }]);
}

function blockId(document: ReconstructedDocument, text: string): string {
  const block = document.blocks.find((candidate) => candidate.text === text);
  if (!block?.id) throw new Error(`Bloque ficticio no encontrado: ${text}`);
  return block.id;
}

function unitForBlock(document: ReconstructedDocument, text: string): DocumentUnit {
  const id = blockId(document, text);
  const unit = document.units.find((candidate) => candidate.blockIds.includes(id));
  if (!unit) throw new Error(`Unidad ficticia no encontrada: ${text}`);
  return unit;
}

function sectionForBlock(document: ReconstructedDocument, text: string): DocumentSection | undefined {
  const id = blockId(document, text);
  return document.sections.find((section) => section.blocks.some((block) => block.id === id));
}

interface FactOptions extends Partial<CvFact> {
  anchor: string;
}

function makeFact(document: ReconstructedDocument, options: FactOptions): CvFact {
  const { anchor, ...overrides } = options;
  const id = blockId(document, anchor);
  const block = document.blocks.find((candidate) => candidate.id === id);
  if (!block) throw new Error('Bloque ficticio no encontrado');
  const unit = unitForBlock(document, anchor);

  return {
    id: 'f1',
    category: 'experience',
    field: 'company',
    value: block.text,
    status: 'explicit',
    unitId: unit.id,
    blockIds: [id],
    evidence: [{
      blockId: id,
      page: block.page,
      section: sectionForBlock(document, anchor)?.title || null,
      text: block.text
    }],
    ...overrides
  };
}

function asValidated(document: ReconstructedDocument, options: FactOptions): ValidatedFact {
  return { fact: makeFact(document, options), validity: 'valid', issueCodes: [] };
}

function allStatementFactIds(result: ReturnType<typeof runCvAnalysis>): string[] {
  return result.summary.sections.flatMap((section) =>
    section.statements.flatMap((statement) => statement.factIds)
  );
}

test('flujo completo: validación, contradicciones, resumen y trazabilidad', () => {
  const document = makeDoc();
  const facts = [
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, { anchor: 'Asistente de producción', id: 'f2', field: 'position' }),
    makeFact(document, { anchor: '2018-2024', id: 'f3', field: 'period' }),
    makeFact(document, { anchor: 'SQL', id: 'f4', category: 'skill', field: 'technical' }),
    makeFact(document, { anchor: 'Universidad Ficticia', id: 'f5', category: 'education', field: 'institution' }),
    makeFact(document, { anchor: 'Licenciatura en Administración', id: 'f6', category: 'education', field: 'program' }),
    makeFact(document, { anchor: '2015-2019', id: 'f7', category: 'education', field: 'period' })
  ];

  const result = runCvAnalysis(facts, document);

  assert.equal(result.summary.status, 'ok');
  assert.ok(result.summary.sections.length >= 3);
  const statementIds = allStatementFactIds(result);
  assert.equal(
    new Set(result.summary.factIds).size,
    result.summary.factIds.length
  );
  for (const id of statementIds) {
    assert.ok(facts.some((fact) => fact.id === id));
    assert.equal(result.summary.excludedFactIds.includes(id), false);
  }
  assert.deepEqual(result.summary.excludedFactIds, []);
});

test('el flujo completo excluye valores inventados y bloques inexistentes', () => {
  const document = makeDoc();
  const invented = makeFact(document, {
    anchor: 'Ficosa North America',
    id: 'f1',
    value: 'Empresa Inventada'
  });
  const unknownBlock = makeFact(document, { anchor: 'Ficosa North America', id: 'f2' });
  unknownBlock.blockIds = ['b999'];
  unknownBlock.evidence = [{ blockId: 'b999', page: 1, section: null, text: 'inventado' }];

  const result = runCvAnalysis([invented, unknownBlock], document);
  assert.equal(result.summary.status, 'insufficient');
  assert.deepEqual(result.summary.sections, []);
  assert.ok(result.warnings.some((warning) => warning.code === 'unsupported_value'));
  assert.ok(result.warnings.some((warning) => warning.code === 'unknown_block'));
});

test('un hecho de unidad heurística queda ambiguo y fuera del resumen', () => {
  const document = makeDoc();
  unitForBlock(document, 'Ficosa North America').reliability = 'heuristic';
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' })
  ], document);

  assert.equal(result.facts[0].validity, 'ambiguous');
  assert.equal(result.summary.factIds.includes('f1'), false);
  assert.equal(result.summary.status, 'insufficient');
  assert.ok(result.warnings.some((warning) => warning.code === 'unit_not_reliable'));
});

test('evidencia incompleta, inconsistente y unidades inválidas se rechazan', () => {
  const document = makeDoc();
  const experienceUnit = unitForBlock(document, 'Ficosa North America');

  const withoutEvidence = makeFact(document, {
    anchor: 'Ficosa North America',
    id: 'f1',
    unitId: null,
    blockIds: [],
    evidence: []
  });
  const mismatched = makeFact(document, {
    anchor: 'Asistente de producción',
    id: 'f2',
    field: 'position',
    evidence: [{
      blockId: blockId(document, 'Asistente de producción'),
      page: 1,
      section: 'Experiencia profesional',
      text: 'Texto distinto'
    }]
  });
  const unknownUnit = makeFact(document, {
    anchor: 'Universidad Ficticia',
    id: 'f3',
    category: 'education',
    field: 'institution',
    unitId: 'u999'
  });
  const incompatible = makeFact(document, {
    anchor: 'SQL',
    id: 'f4',
    category: 'skill',
    field: 'technical',
    unitId: experienceUnit.id
  });

  const result = runCvAnalysis([withoutEvidence, mismatched, unknownUnit, incompatible], document);

  assert.ok(result.warnings.some((warning) => warning.code === 'missing_evidence'));
  assert.ok(result.warnings.some((warning) => warning.code === 'missing_unit'));
  assert.ok(result.warnings.some((warning) => warning.code === 'evidence_mismatch'));
  assert.ok(result.warnings.some((warning) => warning.code === 'unknown_unit'));
  assert.ok(result.warnings.some((warning) => warning.code === 'incompatible_unit'));
  assert.ok(result.facts.every((entry) => entry.validity === 'invalid'));
  assert.equal(result.summary.status, 'insufficient');
  assert.deepEqual(result.summary.factIds, []);
  assert.deepEqual(result.summary.sections, []);
});

test('arreglos vacíos y documentos vacíos producen un resultado insuficiente', () => {
  const result = runCvAnalysis([], buildDocument([]));

  assert.deepEqual(result.facts, []);
  assert.deepEqual(result.contradictions, []);
  assert.equal(result.summary.status, 'insufficient');
  assert.deepEqual(result.summary.sections, []);
  assert.deepEqual(result.summary.factIds, []);
  assert.ok(result.warnings.some((warning) => warning.code === 'summary_insufficient'));
});

test('los IDs duplicados invalidan todos los hechos y no llegan al resumen', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'dup' }),
    makeFact(document, { anchor: 'Asistente de producción', id: 'dup', field: 'position' })
  ], document);

  assert.ok(result.facts.every((entry) => entry.validity === 'invalid'));
  assert.equal(result.summary.factIds.includes('dup'), false);
  assert.equal(result.summary.excludedFactIds.includes('dup'), true);
  assert.equal(result.summary.status, 'insufficient');
  assert.ok(result.warnings.some((warning) => warning.code === 'duplicate_fact_id'));
});

test('dos empresas en unidades distintas no son conflicto; en la misma sí', () => {
  const document = makeDoc();
  const separate = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, { anchor: 'Empresa Ficticia', id: 'f2' })
  ], document);
  assert.equal(separate.contradictions.some((entry) => entry.code === 'field_conflict'), false);

  const sameUnit = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f3' }),
    makeFact(document, { anchor: 'Ficosa México', id: 'f4' })
  ], document);
  const conflict = sameUnit.contradictions.find((entry) => entry.code === 'field_conflict');
  assert.ok(conflict);
  assert.equal(conflict.blocking, true);
  assert.equal(sameUnit.summary.factIds.includes('f3'), false);
  assert.equal(sameUnit.summary.factIds.includes('f4'), false);
});

test('puestos distintos en una unidad no bloquean el resumen', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Asistente de producción', id: 'f1', field: 'position' }),
    makeFact(document, { anchor: 'Analista de producción', id: 'f2', field: 'position' })
  ], document);

  assert.ok(result.contradictions.some((entry) => entry.code === 'position_variation'));
  assert.equal(result.contradictions.some((entry) => entry.blocking), false);
  assert.equal(result.summary.status, 'ok');
});

test('identidades distintas son advertencia no bloqueante', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ana Ficticia', id: 'f1', category: 'identity', field: 'full_name' }),
    makeFact(document, { anchor: 'Otra Persona', id: 'f2', category: 'identity', field: 'full_name' })
  ], document);

  assert.ok(result.contradictions.some((entry) => entry.code === 'identity_conflict'));
  assert.equal(result.contradictions.some((entry) => entry.blocking), false);
});

test('valores duplicados avisan pero no inventan una segunda afirmación', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'SQL', id: 'f1', category: 'skill', field: 'technical' }),
    makeFact(document, { anchor: 'SQL', id: 'f2', category: 'skill', field: 'technical' })
  ], document);

  const duplicate = result.contradictions.find((entry) => entry.code === 'duplicate_value');
  assert.ok(duplicate);
  assert.equal(duplicate.blocking, false);
  const statements = result.summary.sections
    .flatMap((section) => section.statements)
    .filter((statement) => statement.text.includes('SQL'));
  assert.equal(statements.length, 1);
  assert.deepEqual(statements[0].factIds, ['f1', 'f2']);
});

test('periodos imposibles bloquean, incompletos no se completan y superpuestos solo avisan', () => {
  const document = makeDoc();
  const impossible = detectContradictions([
    asValidated(document, { anchor: '2018-2024', id: 'f1', field: 'period', value: '2024-2018' })
  ]);
  assert.ok(impossible.some(
    (entry) => entry.code === 'period_invalid' && entry.blocking
  ));  const incomplete = runCvAnalysis([
    makeFact(document, { anchor: '2018-2024', id: 'f2', field: 'period', value: '2018' })
  ], document);
  assert.ok(incomplete.contradictions.some((entry) => entry.code === 'incomplete_period'));
  assert.match(
    incomplete.summary.sections
      .flatMap((section) => section.statements.map((statement) => statement.text))
      .join(' '),
    /Periodo: 2018\./
  );

  const overlap = detectContradictions([
    asValidated(document, { anchor: '2018-2024', id: 'f3', field: 'period', value: '2018-2024' }),
    asValidated(document, { anchor: '2024-2026', id: 'f4', field: 'period', value: '2020-2022' })
  ]);
  assert.ok(overlap.some(
    (entry) => entry.code === 'period_overlap' && entry.blocking === false
  ));
});

test('meses inicial y final se comparan por separado', () => {
  const document = makeDoc();
  const valid = detectContradictions([
    asValidated(document, { anchor: '2018-2024', id: 'f1', field: 'period', value: 'dic 2020 - ene 2021' })
  ]);
  assert.equal(valid.some((entry) => entry.code === 'period_invalid'), false);

  const invalid = detectContradictions([
    asValidated(document, { anchor: '2018-2024', id: 'f2', field: 'period', value: 'dic 2021 - ene 2021' })
  ]);
  assert.ok(invalid.some(
    (entry) => entry.code === 'period_invalid' && entry.blocking
  ));
});

test('hechos sin unidad no generan conflictos ni asociaciones falsas', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, {
      anchor: 'Nota uno',
      id: 'f1',
      category: 'additional',
      field: 'note',
      unitId: null
    }),
    makeFact(document, {
      anchor: 'Nota dos',
      id: 'f2',
      category: 'additional',
      field: 'note',
      unitId: null
    })
  ], document);

  assert.equal(result.contradictions.some((entry) => entry.code === 'field_conflict'), false);
  const texts = result.summary.sections
    .flatMap((section) => section.statements.map((statement) => statement.text));
  assert.ok(texts.includes('Nota: Nota uno.'));
  assert.ok(texts.includes('Nota: Nota dos.'));
  assert.equal(texts.some((text) => text.includes('Nota uno') && text.includes('Nota dos')), false);
});

test('certificaciones sin unidad no se combinan y con unidad sí', () => {
  const document = makeDoc();
  const certUnit = unitForBlock(document, 'Certificación en seguridad');

  const withoutUnit = runCvAnalysis([
    makeFact(document, {
      anchor: 'Certificación en seguridad',
      id: 'f1',
      category: 'certification',
      field: 'name',
      unitId: null
    }),
    makeFact(document, {
      anchor: 'Instituto Ficticio',
      id: 'f2',
      category: 'certification',
      field: 'issuer',
      unitId: null
    }),
    makeFact(document, {
      anchor: 'Certificación en calidad',
      id: 'f3',
      category: 'certification',
      field: 'name',
      unitId: null
    })
  ], document);
  const withoutText = withoutUnit.summary.sections
    .flatMap((section) => section.statements.map((statement) => statement.text));
  assert.ok(withoutText.includes('Certificación: Certificación en seguridad.'));
  assert.ok(withoutText.includes('Certificación: Certificación en calidad.'));
  assert.ok(withoutText.includes('Emisor: Instituto Ficticio.'));

  const withUnit = runCvAnalysis([
    makeFact(document, {
      anchor: 'Certificación en seguridad',
      id: 'f4',
      category: 'certification',
      field: 'name',
      unitId: certUnit.id
    }),
    makeFact(document, {
      anchor: 'Instituto Ficticio',
      id: 'f5',
      category: 'certification',
      field: 'issuer',
      unitId: certUnit.id
    })
  ], document);
  const combined = withUnit.summary.sections
    .flatMap((section) => section.statements)
    .find((statement) => statement.text.includes('Certificación en seguridad'));
  assert.ok(combined);
  assert.match(combined.text, /Instituto Ficticio/);
  assert.deepEqual(combined.factIds, ['f4', 'f5']);
});

test('idiomas: sin unidad no se asocian; con bloque compartido sí', () => {
  const document = makeDoc();
  const languageUnit = unitForBlock(document, 'Inglés');

  const separate = runCvAnalysis([
    makeFact(document, { anchor: 'Español', id: 'f1', category: 'language', field: 'name', unitId: languageUnit.id }),
    makeFact(document, { anchor: 'Inglés', id: 'f2', category: 'language', field: 'name', unitId: languageUnit.id }),
    makeFact(document, { anchor: 'B2', id: 'f3', category: 'language', field: 'level', unitId: languageUnit.id }),
    makeFact(document, { anchor: 'C1', id: 'f4', category: 'language', field: 'level', unitId: languageUnit.id })
  ], document);
  const separateText = separate.summary.sections
    .flatMap((section) => section.statements.map((statement) => statement.text));
  assert.ok(separateText.includes('Español.'));
  assert.ok(separateText.includes('Inglés.'));
  assert.ok(separateText.includes('Nivel de idioma: B2.'));
  assert.ok(separateText.includes('Nivel de idioma: C1.'));
  assert.equal(separateText.some((text) => text.includes('(nivel:')), false);

  const shared = runCvAnalysis([
    makeFact(document, { anchor: 'Inglés B2', id: 'f5', category: 'language', field: 'name', unitId: languageUnit.id, value: 'Inglés' }),
    makeFact(document, { anchor: 'Inglés B2', id: 'f6', category: 'language', field: 'level', unitId: languageUnit.id, value: 'B2' })
  ], document);
  const combined = shared.summary.sections
    .flatMap((section) => section.statements)
    .find((statement) => statement.text.includes('Inglés'));
  assert.ok(combined);
  assert.equal(combined.text, 'Inglés (nivel: B2).');
  assert.deepEqual(combined.factIds, ['f5', 'f6']);
});

test('el resumen es partial cuando excluye hechos ambiguos o inválidos', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, { anchor: 'Asistente de producción', id: 'f2', field: 'position', status: 'ambiguous' }),
    makeFact(document, { anchor: 'SQL', id: 'f3', category: 'skill', field: 'technical', value: 'SQL inventado' })
  ], document);

  assert.equal(result.summary.status, 'partial');
  assert.ok(result.summary.factIds.includes('f1'));
  assert.equal(result.summary.factIds.includes('f2'), false);
  assert.equal(result.summary.factIds.includes('f3'), false);
  assert.ok(result.summary.excludedFactIds.includes('f2'));
  assert.ok(result.summary.excludedFactIds.includes('f3'));
});

test('cada afirmación tiene factIds existentes y no hay solapamiento ni duplicados', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, { anchor: 'Asistente de producción', id: 'f2', field: 'position' }),
    makeFact(document, { anchor: 'SQL', id: 'f3', category: 'skill', field: 'technical' })
  ], document);

  const known = new Set(result.facts.map((entry) => entry.fact.id));
  const statementIds = allStatementFactIds(result);
  assert.ok(statementIds.every((id) => known.has(id)));
  const statementUnion = Array.from(new Set(statementIds));
  assert.deepEqual(statementUnion, result.summary.factIds);
  assert.equal(
    result.summary.factIds.some((id) => result.summary.excludedFactIds.includes(id)),
    false
  );
  assert.equal(
    new Set([...result.summary.factIds, ...result.summary.excludedFactIds]).size,
    result.summary.factIds.length + result.summary.excludedFactIds.length
  );

  const listed = new Set([...result.summary.factIds, ...result.summary.excludedFactIds]);
  assert.ok(result.facts.every((entry) => listed.has(entry.fact.id)));
});

test('varios puestos comparten empresa sin duplicar IDs en summary.factIds', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, { anchor: 'Asistente de producción', id: 'f2', field: 'position' }),
    makeFact(document, { anchor: 'Analista de producción', id: 'f3', field: 'position' })
  ], document);

  const statements = result.summary.sections
    .flatMap((section) => section.statements)
    .filter((statement) => statement.text.includes('Ficosa North America'));
  assert.equal(statements.length, 2);
  assert.equal(result.summary.factIds.filter((id) => id === 'f1').length, 1);
  assert.deepEqual(
    Array.from(new Set(statements.flatMap((statement) => statement.factIds))).sort(),
    ['f1', 'f2', 'f3']
  );
});

test('contratos de salida y severidades son coherentes', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, { anchor: 'Ficosa México', id: 'f2' })
  ], document);

  assert.ok(result.warnings.length > 0);
  assert.ok(result.contradictions.length > 0);
  assert.deepEqual(Object.keys(result).sort(), ['contradictions', 'facts', 'summary', 'warnings']);
  for (const entry of result.facts) {
    assert.deepEqual(Object.keys(entry).sort(), ['fact', 'issueCodes', 'validity']);
    assert.deepEqual(Object.keys(entry.fact).sort(), [
      'blockIds', 'category', 'evidence', 'field', 'id', 'status', 'unitId', 'value'
    ]);
    for (const evidence of entry.fact.evidence) {
      assert.deepEqual(Object.keys(evidence).sort(), ['blockId', 'page', 'section', 'text']);
    }
  }
  for (const warning of result.warnings) {
    assert.deepEqual(Object.keys(warning).sort(), [
      'blockIds', 'code', 'factIds', 'message', 'severity', 'unitIds'
    ]);
    assert.equal(warning.severity, severityFor(warning.code));
    assert.equal(warning.message, messageFor(warning.code));
  }
  for (const contradiction of result.contradictions) {
    assert.deepEqual(Object.keys(contradiction).sort(), [
      'blocking', 'code', 'factIds', 'severity', 'unitIds'
    ]);
    assert.equal(contradiction.severity, severityFor(contradiction.code));
  }
  assert.deepEqual(Object.keys(result.summary).sort(), [
    'excludedFactIds', 'factIds', 'sections', 'status'
  ]);
  for (const section of result.summary.sections) {
    assert.deepEqual(Object.keys(section).sort(), ['heading', 'kind', 'statements']);
    for (const statement of section.statements) {
      assert.deepEqual(Object.keys(statement).sort(), ['factIds', 'text']);
    }
  }
});

test('entradas malformadas y propiedades inesperadas no rompen ni se filtran', () => {
  const document = makeDoc();
  const base = makeFact(document, { anchor: 'Ficosa North America', id: 'f1' });
  const manipulated = {
    ...base,
    summary: 'Resumen inyectado',
    score: 99,
    unexpected: { text: 'no debe salir' }
  } as CvFact;

  const result = runCvAnalysis([
    null as unknown as CvFact,
    'no-es-un-hecho' as unknown as CvFact,
    manipulated
  ], document);

  assert.equal(result.summary.status, 'ok');
  const text = result.summary.sections
    .flatMap((section) => section.statements.map((statement) => statement.text))
    .join(' ');
  assert.match(text, /Ficosa North America/);
  assert.doesNotMatch(text, /Resumen inyectado|score|no debe salir/);
  assert.ok(result.warnings.some((warning) => warning.code === 'invalid_fact'));
  assert.equal(result.facts.length, 1);
  assert.equal(result.facts[0].fact.id, 'f1');
  assert.equal(result.facts[0].validity, 'valid');
  assert.doesNotMatch(
    JSON.stringify(result.facts),
    /Resumen inyectado|"score"|no debe salir/
  );
});

test('un objeto sin forma de hecho se invalida sin romper el análisis', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    { unexpected: 'no debe salir' } as unknown as CvFact,
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' })
  ], document);

  const invalid = result.facts.find((entry) => entry.fact.id === '');
  assert.ok(invalid);
  assert.equal(invalid.validity, 'invalid');
  assert.ok(invalid.issueCodes.includes('empty_fact_id'));
  assert.deepEqual(Object.keys(invalid.fact).sort(), [
    'blockIds', 'category', 'evidence', 'field', 'id', 'status', 'unitId', 'value'
  ]);
  assert.equal(result.summary.status, 'partial');
  assert.ok(result.summary.factIds.includes('f1'));
  assert.doesNotMatch(JSON.stringify(result), /no debe salir/);
});

test('un valor contenido en un token mayor no se acepta como evidencia', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, {
      anchor: 'MySQL',
      id: 'f1',
      category: 'skill',
      field: 'technical',
      value: 'SQL'
    }),
    makeFact(document, {
      anchor: 'C++',
      id: 'f2',
      category: 'skill',
      field: 'technical',
      value: 'C'
    }),
    makeFact(document, {
      anchor: 'C#',
      id: 'f3',
      category: 'skill',
      field: 'technical',
      value: 'C'
    }),
    makeFact(document, {
      anchor: 'SQL_Server',
      id: 'f4',
      category: 'skill',
      field: 'technical',
      value: 'SQL'
    }),
    makeFact(document, {
      anchor: 'C++',
      id: 'f5',
      category: 'skill',
      field: 'technical',
      value: 'C++'
    })
  ], document);

  for (const id of ['f1', 'f2', 'f3', 'f4']) {
    const entry = result.facts.find((candidate) => candidate.fact.id === id);
    assert.equal(entry?.validity, 'invalid');
    assert.ok(entry?.issueCodes.includes('unsupported_value'));
  }
  assert.equal(result.facts.find((entry) => entry.fact.id === 'f5')?.validity, 'valid');
});

test('la proyección conserva el valor recortado y la evidencia coercible', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, {
      anchor: 'Ficosa North America',
      id: 'f1',
      value: '  Ficosa North America  '
    }),
    makeFact(document, {
      anchor: '2020',
      id: 'f2',
      category: 'certification',
      field: 'period',
      unitId: null,
      value: '2020',
      evidence: [{
        blockId: blockId(document, '2020'),
        page: 1,
        section: 'Certificaciones',
        text: 2020 as unknown as string
      }]
    })
  ], document);

  const padded = result.facts.find((entry) => entry.fact.id === 'f1');
  assert.equal(padded?.fact.value, 'Ficosa North America');
  const numeric = result.facts.find((entry) => entry.fact.id === 'f2');
  assert.equal(numeric?.validity, 'valid');
  assert.equal(numeric?.fact.evidence[0].text, '2020');
  assert.equal(typeof numeric?.fact.evidence[0].text, 'string');
});

test('identidad no resumible se excluye sin inventar ni degradar el resumen', () => {
  const document = makeDoc();
  const result = runCvAnalysis([
    makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    makeFact(document, {
      anchor: 'ana@ejemplo.test',
      id: 'f2',
      category: 'identity',
      field: 'email',
      blockIds: [blockId(document, 'ana@ejemplo.test')],
      evidence: [{
        blockId: blockId(document, 'ana@ejemplo.test'),
        page: 1,
        section: 'Perfil profesional',
        text: 'ana@ejemplo.test'
      }]
    })
  ], document);

  const email = result.facts.find((entry) => entry.fact.id === 'f2');
  assert.equal(email?.validity, 'not_summarizable');
  assert.ok(result.summary.excludedFactIds.includes('f2'));
  assert.equal(result.summary.status, 'ok');
  const text = result.summary.sections
    .flatMap((section) => section.statements.map((statement) => statement.text))
    .join(' ');
  assert.doesNotMatch(text, /ana@ejemplo\.test/);
});

test('un fallo inesperado devuelve un resultado seguro e insuficiente', () => {
  const document = makeDoc();
  const manipulated = {
    ...makeFact(document, { anchor: 'Ficosa North America', id: 'f1' }),
    summary: 'Resumen inyectado',
    score: 99
  } as CvFact;
  const result = runCvAnalysis(
    [
      null as unknown as CvFact,
      manipulated,
      { unexpected: 'no debe salir' } as unknown as CvFact,
      makeFact(document, { anchor: 'Ficosa North America', id: 'dup' }),
      makeFact(document, { anchor: 'Asistente de producción', id: 'dup', field: 'position' })
    ],
    null as unknown as ReconstructedDocument
  );

  assert.equal(result.summary.status, 'insufficient');
  assert.deepEqual(result.summary.sections, []);
  assert.deepEqual(result.summary.excludedFactIds, ['f1']);
  assert.ok(result.warnings.some((warning) => warning.code === 'validation_failed'));
  assert.ok(result.warnings.some((warning) => warning.code === 'invalid_fact'));
  assert.ok(result.warnings.some((warning) => warning.code === 'empty_fact_id'));
  assert.ok(result.warnings.some((warning) => warning.code === 'duplicate_fact_id'));
  assert.equal(result.facts.length, 1);
  assert.equal(result.facts[0].fact.id, 'f1');
  assert.equal(result.facts[0].validity, 'ambiguous');
  assert.equal(result.facts.some((entry) => !entry.fact.id || entry.fact.id === 'dup'), false);
  assert.equal(new Set(result.facts.map((entry) => entry.fact.id)).size, result.facts.length);
  for (const entry of result.facts) {
    assert.deepEqual(Object.keys(entry.fact).sort(), [
      'blockIds', 'category', 'evidence', 'field', 'id', 'status', 'unitId', 'value'
    ]);
  }
  assert.doesNotMatch(JSON.stringify(result), /Resumen inyectado|"score"|no debe salir/);
});

test('la ruta de excepción descarta todos los hechos con ID duplicado', () => {
  const document = makeDoc();
  const result = runCvAnalysis(
    [
      makeFact(document, { anchor: 'Ficosa North America', id: 'dup' }),
      makeFact(document, { anchor: 'Asistente de producción', id: 'dup', field: 'position' })
    ],
    null as unknown as ReconstructedDocument
  );

  assert.deepEqual(result.facts, []);
  assert.deepEqual(result.summary.excludedFactIds, []);
  assert.ok(result.warnings.some((warning) => warning.code === 'duplicate_fact_id'));
  assert.equal(result.summary.status, 'insufficient');
});

test('validación y contradicciones pueden probarse por separado sin red', () => {
  const document = makeDoc();
  const validated = validateFacts([
    makeFact(document, { anchor: '2018-2024', id: 'f1', field: 'period' })
  ], document);
  assert.equal(validated.facts.length, 1);
  assert.equal(validated.facts[0].validity, 'valid');

  const contradictions = detectContradictions([
    asValidated(document, { anchor: '2018-2024', id: 'f2', field: 'period', value: '2024-2018' })
  ]);
  assert.ok(contradictions.some((entry) => entry.code === 'period_invalid'));

  const summary = buildSafeSummary(validated.facts, contradictions);
  assert.equal(summary.factIds.includes('f1'), true);
});

test('los periodos abiertos sin año de inicio se marcan incompletos', () => {
  const document = makeDoc();
  for (const value of ['presente', 'actual', 'vigente', '2020']) {
    const contradictions = detectContradictions([
      asValidated(document, { anchor: '2018-2024', id: 'f1', field: 'period', value })
    ]);
    assert.ok(
      contradictions.some((entry) => entry.code === 'incomplete_period'),
      `Se esperaba incomplete_period para: ${value}`
    );
    assert.equal(
      contradictions.some((entry) => entry.code === 'period_invalid'),
      false
    );
  }

  for (const value of ['2018 - presente', '2018 - actual']) {
    const contradictions = detectContradictions([
      asValidated(document, { anchor: '2018-2024', id: 'f1', field: 'period', value })
    ]);
    assert.equal(
      contradictions.some((entry) => entry.code === 'incomplete_period'),
      false,
      `No se esperaba incomplete_period para: ${value}`
    );
  }
});

test('la superposición de periodos solo se evalúa entre unidades reales distintas', () => {
  const document = makeDoc();
  const base = asValidated(document, {
    anchor: '2018-2024', id: 'f1', field: 'period', value: '2018-2024'
  });
  const withoutUnit = asValidated(document, {
    anchor: '2018-2024', id: 'f2', field: 'period', unitId: null, value: '2020-2021'
  });
  const sameUnit = asValidated(document, {
    anchor: '2018-2024', id: 'f3', field: 'period', value: '2019-2023'
  });
  const otherUnit = asValidated(document, {
    anchor: '2024-2026', id: 'f4', field: 'period', value: '2020-2022'
  });

  assert.equal(
    detectContradictions([base, withoutUnit]).some((entry) => entry.code === 'period_overlap'),
    false
  );
  assert.equal(
    detectContradictions([base, sameUnit]).some((entry) => entry.code === 'period_overlap'),
    false
  );
  assert.ok(
    detectContradictions([base, otherUnit]).some((entry) => entry.code === 'period_overlap')
  );
});

test('dos certificaciones en una unidad no mezclan nombre y emisor', () => {
  const document = makeDoc();
  const certUnit = unitForBlock(document, 'Certificación en seguridad');
  const summary = buildSafeSummary([
    asValidated(document, {
      anchor: 'Certificación en seguridad', id: 'f1',
      category: 'certification', field: 'name', unitId: certUnit.id
    }),
    asValidated(document, {
      anchor: 'Certificación en seguridad', id: 'f2',
      category: 'certification', field: 'issuer', unitId: certUnit.id,
      value: 'Instituto Ficticio'
    }),
    asValidated(document, {
      anchor: 'Certificación en seguridad', id: 'f3',
      category: 'certification', field: 'name', unitId: certUnit.id,
      value: 'Certificación en calidad'
    }),
    asValidated(document, {
      anchor: 'Certificación en seguridad', id: 'f4',
      category: 'certification', field: 'issuer', unitId: certUnit.id,
      value: 'Instituto Dos'
    })
  ], []);

  const statements = summary.sections.flatMap((section) => section.statements);
  const names = statements.filter((statement) => statement.text.startsWith('Certificación:'));
  const issuers = statements.filter((statement) => statement.text.startsWith('Emisor:'));
  assert.equal(names.length, 2);
  assert.equal(issuers.length, 2);
  assert.ok(statements.every((statement) => !statement.text.includes(' · ')));
  assert.ok(statements.every((statement) => statement.factIds.length === 1));
  assert.deepEqual(summary.factIds.slice().sort(), ['f1', 'f2', 'f3', 'f4']);

  const withPeriods = buildSafeSummary([
    asValidated(document, {
      anchor: 'Certificación en seguridad', id: 'f5',
      category: 'certification', field: 'name', unitId: certUnit.id
    }),
    asValidated(document, {
      anchor: '2020', id: 'f6',
      category: 'certification', field: 'period', unitId: certUnit.id, value: '2020'
    }),
    asValidated(document, {
      anchor: '2020', id: 'f7',
      category: 'certification', field: 'period', unitId: certUnit.id, value: '2019'
    })
  ], []);
  const periodStatements = withPeriods.sections.flatMap((section) => section.statements);
  assert.ok(periodStatements.every((statement) => !statement.text.includes(' · ')));
  assert.deepEqual(
    periodStatements.filter((statement) => statement.text.startsWith('Certificación:')),
    [{ text: 'Certificación: Certificación en seguridad.', factIds: ['f5'] }]
  );
  assert.equal(
    periodStatements.filter((statement) => statement.text.startsWith('Periodo:')).length,
    2
  );
});
