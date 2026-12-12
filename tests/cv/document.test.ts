import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDocument,
  buildPdfPages,
  documentToPromptText,
  reconstructSections,
  sectionKindForHeading
} from '../../supabase/functions/_shared/cv/document.ts';
import type { DocumentBlock } from '../../supabase/functions/_shared/cv/document.ts';
import { docxXmlToBlocks } from '../../supabase/functions/_shared/cv/files.ts';

function pdfItem(str: string, x: number, y: number, size: number) {
  return {
    str,
    transform: [size, 0, 0, size, x, y],
    width: str.length * size * 0.5,
    height: size
  };
}

test('PDF: conserva página, encabezado, párrafo y lista', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Experiencia profesional', 40, 700, 18),
      pdfItem('Ficosa North America', 40, 670, 12),
      pdfItem('2018-2024', 400, 670, 10),
      pdfItem('Asistente de producción', 40, 655, 10),
      pdfItem('• Soporte técnico', 40, 640, 10)
    ]
  }]);

  assert.equal(pages.length, 1);
  assert.equal(pages[0].number, 1);
  assert.deepEqual(pages[0].blocks.map((block) => block.kind), [
    'heading',
    'paragraph',
    'paragraph',
    'list'
  ]);
  assert.match(pages[0].blocks[1].text, /Ficosa North America 2018-2024/);
  assert.deepEqual(pages[0].blocks[3].items, ['Soporte técnico']);
  assert.ok(pages[0].blocks.every((block) => block.page === 1));
});

test('PDF: conserva números de página en documentos de varias páginas', () => {
  const pages = buildPdfPages([
    { page: 1, items: [pdfItem('Perfil profesional', 40, 700, 18)] },
    { page: 2, items: [pdfItem('Formación académica', 40, 700, 18)] }
  ]);

  assert.equal(pages.length, 2);
  assert.equal(pages[0].blocks[0].page, 1);
  assert.equal(pages[1].blocks[0].page, 2);
});

test('PDF: documento sin texto no inventa bloques', () => {
  const pages = buildPdfPages([{ page: 1, items: [] }]);
  const document = buildDocument(pages);
  assert.equal(pages[0].blocks.length, 0);
  assert.equal(document.text, '');
  assert.equal(document.charCount, 0);
  assert.deepEqual(document.sections, []);
});

test('DOCX: conserva encabezado, párrafo, lista, tabla y salto de página', () => {
  const xml = `<w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Experiencia profesional</w:t></w:r></w:p>
    <w:p><w:r><w:t>Ficosa North America</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Soporte técnico</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>Empresa</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Puesto</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>Ficosa</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Asistente</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:lastRenderedPageBreak/></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Formación académica</w:t></w:r></w:p>
    <w:p><w:r><w:t>Universidad Ficticia</w:t></w:r></w:p>
  </w:body></w:document>`;

  const blocks = docxXmlToBlocks(xml);
  assert.deepEqual(blocks.map((block) => block.kind), [
    'heading',
    'paragraph',
    'list',
    'table',
    'heading',
    'paragraph'
  ]);
  assert.deepEqual(blocks[3].rows, [
    ['Empresa', 'Puesto'],
    ['Ficosa', 'Asistente']
  ]);
  assert.equal(blocks[4].page, 2);
  assert.equal(blocks[5].page, 2);
});

test('secciones: reconoce encabezados convencionales y conserva contexto', () => {
  const pageOne: DocumentBlock[] = [
    { kind: 'heading', text: 'Perfil profesional', page: 1 },
    { kind: 'paragraph', text: 'Ingeniero con experiencia en soporte.', page: 1 },
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
    { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
    { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] }
  ];
  const pageTwo: DocumentBlock[] = [
    { kind: 'heading', text: 'Formación académica', page: 2 },
    { kind: 'paragraph', text: 'Universidad Ficticia', page: 2 },
    { kind: 'heading', text: 'Habilidades', page: 2 },
    { kind: 'list', text: 'SQL', page: 2, items: ['SQL'] }
  ];

  const document = buildDocument([
    { number: 1, blocks: pageOne },
    { number: 2, blocks: pageTwo }
  ]);

  assert.deepEqual(document.sections.map((section) => section.kind), [
    'profile',
    'experience',
    'education',
    'skills'
  ]);
  assert.equal(document.sections[1].blocks[0].page, 1);
  assert.equal(document.sections[2].blocks[0].page, 2);
});

test('secciones: variantes de encabezados y clasificación sin títulos', () => {
  assert.equal(sectionKindForHeading('Acerca de mí'), 'profile');
  assert.equal(sectionKindForHeading('Trayectoria laboral'), 'experience');
  assert.equal(sectionKindForHeading('Educación'), 'education');
  assert.equal(sectionKindForHeading('Competencias'), 'skills');
  assert.equal(sectionKindForHeading('Certificaciones'), 'certifications');
  assert.equal(sectionKindForHeading('Idiomas'), 'languages');

  const sections = reconstructSections([
    { kind: 'paragraph', text: 'Juan Pérez', page: 1 },
    { kind: 'paragraph', text: 'Ingeniero en sistemas', page: 1 },
    { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
    { kind: 'paragraph', text: '2018-2024', page: 1 },
    { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
    { kind: 'paragraph', text: 'Universidad Ficticia', page: 1 },
    { kind: 'paragraph', text: 'Ingeniería en Sistemas', page: 1 },
    { kind: 'paragraph', text: 'Habilidades: SQL, Excel', page: 1 }
  ]);

  assert.ok(sections.some((section) => section.kind === 'profile'));
  assert.ok(sections.some((section) => section.kind === 'experience'));
  assert.ok(sections.some((section) => section.kind === 'education'));
  assert.ok(sections.some((section) => section.kind === 'skills'));
  assert.ok(sections.find((section) => section.kind === 'experience')?.blocks
    .some((block) => block.text === 'Ficosa North America'));
});

test('prompt: conserva secciones, páginas, listas y tablas sin duplicar bloques', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] },
      {
        kind: 'table',
        text: 'Empresa | Puesto\nFicosa | Asistente',
        page: 1,
        rows: [['Empresa', 'Puesto'], ['Ficosa', 'Asistente']]
      }
    ]
  }]);

  const prompt = documentToPromptText(document);
  assert.match(prompt, /## Experiencia profesional/);
  assert.match(prompt, /\[p\.1\]/);
  assert.match(prompt, /- Soporte técnico/);
  assert.match(prompt, /\| Empresa \| Puesto \|/);
  assert.equal((prompt.match(/Ficosa North America/g) || []).length, 1);
});
