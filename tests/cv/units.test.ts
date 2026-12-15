import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDocument,
  documentToEvidencePromptText
} from '../../supabase/functions/_shared/cv/document.ts';
import type { ReconstructedDocument } from '../../supabase/functions/_shared/cv/document.ts';

function blockId(document: ReconstructedDocument, text: string): string {
  const block = document.blocks.find((candidate) => candidate.text === text);
  if (!block?.id) throw new Error(`Bloque ficticio no encontrado: ${text}`);
  return block.id;
}

function contentBlockIds(document: ReconstructedDocument): string[] {
  return document.sections.flatMap((section) =>
    section.blocks
      .map((block) => block.id)
      .filter((id): id is string => typeof id === 'string')
  );
}

function assertCoverage(document: ReconstructedDocument) {
  const content = contentBlockIds(document);
  const assigned = document.units.flatMap((unit) => unit.blockIds);
  assert.deepEqual(assigned.slice().sort(), content.slice().sort());
  assert.equal(new Set(assigned).size, assigned.length);
}

function oneExperience(): ReconstructedDocument {
  return buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] }
    ]
  }]);
}

function twoExperiences(): ReconstructedDocument {
  return buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] },
      { kind: 'paragraph', text: 'Empresa Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Analista', page: 1 },
      { kind: 'paragraph', text: '2024-2026', page: 1 },
      { kind: 'list', text: 'Análisis de datos', page: 1, items: ['Análisis de datos'] }
    ]
  }]);
}

test('una experiencia conserva una unidad reliable y todos sus bloques', () => {
  const document = oneExperience();
  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].kind, 'experience');
  assert.equal(document.units[0].reliability, 'reliable');
  assert.deepEqual(document.units[0].blockIds, [
    blockId(document, 'Ficosa North America'),
    blockId(document, 'Asistente de producción'),
    blockId(document, '2018-2024'),
    blockId(document, 'Soporte técnico')
  ]);
  assertCoverage(document);
});

test('una experiencia sin periodos ni cabeceras no es reliable', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una experiencia sin fechas conserva su unidad con empresa y puesto explícitos', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'reliable');
  assertCoverage(document);
});

test('dos experiencias sin fechas no se agrupan por compartir sección', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: 'Empresa Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Analista', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una experiencia con periodo pero sin cabecera identificable no es reliable', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una experiencia fechada no absorbe otra experiencia sin fecha en la misma sección', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'paragraph', text: 'Empresa Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Analista', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una experiencia con empresa y periodo en la misma línea conserva una unidad reliable', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America 2018-2024', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'reliable');
  assert.ok(document.units[0].blockIds.includes(blockId(document, 'Ficosa North America 2018-2024')));
  assert.ok(document.units[0].blockIds.includes(blockId(document, 'Asistente de producción')));
  assertCoverage(document);
});

test('una experiencia conserva su unidad cuando hay descripción entre puesto y periodo', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: 'Gestión de inventarios y apoyo a operaciones', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'reliable');
  assertCoverage(document);
});

test('dos experiencias separadas generan dos unidades sin mezclar bloques', () => {
  const document = twoExperiences();
  assert.equal(document.units.length, 2);
  assert.deepEqual(document.units.map((unit) => unit.kind), ['experience', 'experience']);
  assert.ok(document.units.every((unit) => unit.reliability === 'reliable'));

  assert.ok(document.units[0].blockIds.includes(blockId(document, 'Ficosa North America')));
  assert.ok(document.units[0].blockIds.includes(blockId(document, 'Soporte técnico')));
  assert.ok(document.units[1].blockIds.includes(blockId(document, 'Empresa Ficticia')));
  assert.ok(document.units[1].blockIds.includes(blockId(document, 'Análisis de datos')));
  assert.ok(!document.units[0].blockIds.includes(blockId(document, 'Empresa Ficticia')));
  assert.ok(!document.units[1].blockIds.includes(blockId(document, 'Ficosa North America')));
  assertCoverage(document);
});

test('tres experiencias separadas generan tres unidades', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Empresa Uno', page: 1 },
      { kind: 'paragraph', text: 'Puesto Uno', page: 1 },
      { kind: 'paragraph', text: '2010-2014', page: 1 },
      { kind: 'paragraph', text: 'Empresa Dos', page: 1 },
      { kind: 'paragraph', text: 'Puesto Dos', page: 1 },
      { kind: 'paragraph', text: '2014-2020', page: 1 },
      { kind: 'paragraph', text: 'Empresa Tres', page: 1 },
      { kind: 'paragraph', text: 'Puesto Tres', page: 1 },
      { kind: 'paragraph', text: '2020-2026', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 3);
  assert.deepEqual(document.units.map((unit) => unit.kind), [
    'experience', 'experience', 'experience'
  ]);
  assertCoverage(document);
});

test('dos experiencias sin cabeceras suficientes no se separan por proximidad', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'paragraph', text: 'Empresa Ficticia', page: 1 },
      { kind: 'paragraph', text: '2024-2026', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('dos párrafos de responsabilidades antes del periodo no crean una entrada', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Gestión de inventarios', page: 1 },
      { kind: 'paragraph', text: 'Atención al cliente', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('dos estudios separados generan dos unidades de educación', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Formación académica', page: 1 },
      { kind: 'paragraph', text: 'Universidad Uno', page: 1 },
      { kind: 'paragraph', text: 'Licenciatura en Administración', page: 1 },
      { kind: 'paragraph', text: '2015-2019', page: 1 },
      { kind: 'paragraph', text: 'Universidad Dos', page: 1 },
      { kind: 'paragraph', text: 'Maestría en Logística', page: 1 },
      { kind: 'paragraph', text: '2020-2022', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 2);
  assert.deepEqual(document.units.map((unit) => unit.kind), ['education', 'education']);
  assert.ok(document.units.every((unit) => unit.reliability === 'reliable'));
  assertCoverage(document);
});

test('una cabecera con tres líneas contiguas es ambigua y no se separa', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'paragraph', text: 'Responsabilidades del primer puesto', page: 1 },
      { kind: 'paragraph', text: 'Empresa Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Analista', page: 1 },
      { kind: 'paragraph', text: '2024-2026', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una formación sin periodos ni cabeceras no es reliable', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Formación académica', page: 1 },
      { kind: 'paragraph', text: 'Universidad Ficticia', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una certificación con nombre, emisor y fecha comparte una unidad', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Certificación en seguridad', page: 1 },
      { kind: 'paragraph', text: 'Instituto Ficticio', page: 1 },
      { kind: 'paragraph', text: '2020', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].kind, 'certifications');
  assert.equal(document.units[0].reliability, 'reliable');
  assert.equal(document.units[0].blockIds.length, 3);
  assertCoverage(document);
});

test('dos certificaciones independientes generan dos unidades', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Certificación en seguridad', page: 1 },
      { kind: 'paragraph', text: 'Instituto Uno', page: 1 },
      { kind: 'paragraph', text: '2020', page: 1 },
      { kind: 'paragraph', text: 'Certificación en calidad', page: 1 },
      { kind: 'paragraph', text: 'Instituto Dos', page: 1 },
      { kind: 'paragraph', text: '2022', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 2);
  assert.ok(document.units.every((unit) => unit.kind === 'certifications'));
  assert.ok(document.units.every((unit) => unit.reliability === 'reliable'));
  assertCoverage(document);
});

test('un curso con varios bloques conserva su unidad', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Curso de Excel avanzado', page: 1 },
      { kind: 'paragraph', text: 'Academia Ficticia', page: 1 },
      { kind: 'paragraph', text: '2021', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].blockIds.length, 3);
  assert.equal(document.units[0].reliability, 'reliable');
  assertCoverage(document);
});

test('certificaciones sin anclas suficientes quedan en una unidad heuristic', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Certificación en seguridad', page: 1 },
      { kind: 'paragraph', text: 'Certificación en calidad', page: 1 },
      { kind: 'paragraph', text: 'Curso de Excel', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('las habilidades quedan separadas de las experiencias', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 },
      { kind: 'heading', text: 'Habilidades', page: 1 },
      { kind: 'list', text: 'SQL', page: 1, items: ['SQL'] }
    ]
  }]);

  assert.equal(document.units.length, 2);
  assert.deepEqual(document.units.map((unit) => unit.kind), ['experience', 'skills']);
  assert.ok(!document.units[0].blockIds.includes(blockId(document, 'SQL')));
  assert.ok(!document.units[1].blockIds.includes(blockId(document, 'Ficosa North America')));
  assertCoverage(document);
});

test('una sección con tabla se degrada y no inventa unidades', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      {
        kind: 'table',
        text: 'Empresa | Puesto\nFicosa | Asistente',
        page: 1,
        rows: [['Empresa', 'Puesto'], ['Ficosa', 'Asistente']]
      }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'unreliable');
  assertCoverage(document);
});

test('una cabecera con solo una señal reconocible no es reliable', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
      { kind: 'paragraph', text: 'Persona con iniciativa', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('una formación con solo una señal de institución no es reliable', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Formación académica', page: 1 },
      { kind: 'paragraph', text: 'Universidad Ficticia', page: 1 },
      { kind: 'paragraph', text: 'Turno matutino', page: 1 },
      { kind: 'paragraph', text: '2015-2019', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('pareja de dos certificaciones sin emisor queda en heuristic', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Certificaciones', page: 1 },
      { kind: 'paragraph', text: 'Certificación en seguridad', page: 1 },
      { kind: 'paragraph', text: 'Certificación en calidad', page: 1 },
      { kind: 'paragraph', text: '2020', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('pareja de dos instituciones sin grado queda en heuristic', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Formación académica', page: 1 },
      { kind: 'paragraph', text: 'Universidad Uno', page: 1 },
      { kind: 'paragraph', text: 'Universidad Dos', page: 1 },
      { kind: 'paragraph', text: '2015-2019', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('pareja de dos puestos sin organización queda en heuristic', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Analista', page: 1 },
      { kind: 'paragraph', text: 'Supervisor', page: 1 },
      { kind: 'paragraph', text: '2018-2024', page: 1 }
    ]
  }]);

  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].reliability, 'heuristic');
  assertCoverage(document);
});

test('el prompt de evidencia representa todas las unidades sin duplicar bloques', () => {
  const document = twoExperiences();
  const prompt = documentToEvidencePromptText(document);

  assert.match(prompt, /## \[u1\] Experiencia profesional/);
  assert.match(prompt, /## \[u2\] Experiencia profesional/);
  assert.equal((prompt.match(/Ficosa North America/g) || []).length, 1);
  assert.equal((prompt.match(/Empresa Ficticia/g) || []).length, 1);
  const blockRefs = prompt.match(/\[b\d+\|p\.\d+\]/g) || [];
  assert.equal(blockRefs.length, contentBlockIds(document).length);
  assert.equal(new Set(blockRefs).size, blockRefs.length);
});
