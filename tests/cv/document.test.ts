import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDocument,
  buildPdfPages,
  documentToEvidencePromptText,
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

test('PDF: frases con palabras de sección no se convierten en encabezados', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Perfil profesional', 40, 720, 18),
      pdfItem('Experiencia en operaciones logísticas y distribución', 40, 700, 10),
      pdfItem('Formación y experiencia en administración', 40, 680, 10),
      pdfItem('Habilidades para el trabajo en equipo', 40, 660, 10),
      pdfItem('Conocimientos en logística', 40, 640, 10),
      pdfItem('Certificaciones obtenidas en el extranjero', 40, 620, 10)
    ]
  }]);

  assert.equal(pages[0].blocks[0].kind, 'heading');
  assert.ok(pages[0].blocks.slice(1).every((block) => block.kind === 'paragraph'));

  const document = buildDocument(pages);
  assert.equal(document.sections.length, 1);
  assert.equal(document.sections[0].kind, 'profile');
  assert.equal(document.sections[0].blocks.length, 5);
  assert.ok(document.sections[0].blocks.some((block) => block.text.startsWith('Experiencia en operaciones')));
});

test('PDF: separa dos columnas solo con geometría suficiente', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Izquierda 1', 40, 700, 10),
      pdfItem('Izquierda 2', 40, 680, 10),
      pdfItem('Izquierda 3', 40, 660, 10),
      pdfItem('Derecha 1', 320, 690, 10),
      pdfItem('Derecha 2', 320, 670, 10),
      pdfItem('Derecha 3', 320, 650, 10)
    ]
  }]);

  assert.deepEqual(pages[0].blocks.map((block) => block.text), [
    'Izquierda 1',
    'Izquierda 2',
    'Izquierda 3',
    'Derecha 1',
    'Derecha 2',
    'Derecha 3'
  ]);
});

test('PDF: conserva la cabecera a todo el ancho sobre dos columnas', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Nombre Apellido', 40, 740, 16),
      pdfItem('correo@ejemplo.com', 420, 740, 10),
      pdfItem('Izquierda 1', 40, 700, 10),
      pdfItem('Izquierda 2', 40, 680, 10),
      pdfItem('Izquierda 3', 40, 660, 10),
      pdfItem('Derecha 1', 320, 690, 10),
      pdfItem('Derecha 2', 320, 670, 10),
      pdfItem('Derecha 3', 320, 650, 10)
    ]
  }]);

  assert.deepEqual(pages[0].blocks.map((block) => block.text), [
    'Nombre Apellido correo@ejemplo.com',
    'Izquierda 1',
    'Izquierda 2',
    'Izquierda 3',
    'Derecha 1',
    'Derecha 2',
    'Derecha 3'
  ]);
});

test('PDF: una columna con cabecera centrada no se reordena', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Nombre Apellido', 150, 740, 16),
      pdfItem('correo@ejemplo.com', 150, 720, 10),
      pdfItem('Teléfono ficticio', 150, 700, 10),
      pdfItem('Párrafo uno', 40, 680, 10),
      pdfItem('Párrafo dos', 40, 660, 10),
      pdfItem('Párrafo tres', 40, 640, 10)
    ]
  }]);

  assert.deepEqual(pages[0].blocks.map((block) => block.text), [
    'Nombre Apellido',
    'correo@ejemplo.com',
    'Teléfono ficticio',
    'Párrafo uno',
    'Párrafo dos',
    'Párrafo tres'
  ]);
});

test('PDF: títulos centrados intercalados no se separan como columna', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Nombre Apellido', 40, 740, 16),
      pdfItem('Experiencia profesional', 150, 700, 12),
      pdfItem('Ficosa North America', 40, 680, 10),
      pdfItem('Asistente de producción', 40, 660, 10),
      pdfItem('Soporte técnico', 40, 640, 10),
      pdfItem('Formación académica', 150, 600, 12),
      pdfItem('Universidad Ficticia', 40, 580, 10),
      pdfItem('Ingeniería en Sistemas', 40, 560, 10),
      pdfItem('Habilidades', 150, 520, 12),
      pdfItem('SQL', 40, 500, 10),
      pdfItem('Excel', 40, 480, 10)
    ]
  }]);

  assert.deepEqual(pages[0].blocks.map((block) => block.text), [
    'Nombre Apellido',
    'Experiencia profesional',
    'Ficosa North America',
    'Asistente de producción',
    'Soporte técnico',
    'Formación académica',
    'Universidad Ficticia',
    'Ingeniería en Sistemas',
    'Habilidades',
    'SQL',
    'Excel'
  ]);
});

test('PDF: fechas en líneas propias no se separan como columna', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Ficosa North America', 40, 700, 10),
      pdfItem('2018-2024', 400, 680, 10),
      pdfItem('Asistente de producción', 40, 660, 10),
      pdfItem('2020-2022', 400, 640, 10),
      pdfItem('Otra empresa', 40, 620, 10),
      pdfItem('2022-2024', 400, 600, 10)
    ]
  }]);

  assert.deepEqual(pages[0].blocks.map((block) => block.text), [
    'Ficosa North America',
    '2018-2024',
    'Asistente de producción',
    '2020-2022',
    'Otra empresa',
    '2022-2024'
  ]);
});

test('PDF: un bloque corto de títulos centrados no se separa como columna', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Cuerpo uno', 40, 760, 10),
      pdfItem('Cuerpo dos', 40, 740, 10),
      pdfItem('Experiencia', 150, 700, 12),
      pdfItem('Profesional', 150, 680, 12),
      pdfItem('Y logros', 150, 660, 12),
      pdfItem('Cuerpo tres', 40, 640, 10),
      pdfItem('Cuerpo cuatro', 40, 620, 10),
      pdfItem('Cuerpo cinco', 40, 600, 10),
      pdfItem('Cuerpo seis', 40, 580, 10)
    ]
  }]);

  assert.deepEqual(pages[0].blocks.map((block) => block.text), [
    'Cuerpo uno',
    'Cuerpo dos',
    'Experiencia',
    'Profesional',
    'Y logros',
    'Cuerpo tres',
    'Cuerpo cuatro',
    'Cuerpo cinco',
    'Cuerpo seis'
  ]);
});

test('PDF: no confunde una fila empresa/fecha con dos columnas', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Ficosa North America', 40, 700, 10),
      pdfItem('2018-2024', 400, 700, 10),
      pdfItem('Asistente de producción', 40, 680, 10),
      pdfItem('2020-2022', 400, 680, 10),
      pdfItem('Otra empresa', 40, 660, 10),
      pdfItem('2022-2024', 400, 660, 10)
    ]
  }]);

  assert.equal(pages[0].blocks.length, 3);
  assert.match(pages[0].blocks[0].text, /Ficosa North America 2018-2024/);
  assert.match(pages[0].blocks[1].text, /Asistente de producción 2020-2022/);
});

test('DOCX: el estilo de título no sacrifica frases largas', () => {
  const xml = `<w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Experiencia profesional</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Experiencia en logística y distribución</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Formación y experiencia en administración</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Habilidades para el trabajo en equipo</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Conocimientos en logística y distribución</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Certificaciones obtenidas en el extranjero</w:t></w:r></w:p>
  </w:body></w:document>`;

  const blocks = docxXmlToBlocks(xml);
  const sections = reconstructSections(blocks);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].kind, 'experience');
  assert.deepEqual(sections[0].blocks.map((block) => block.text), [
    'Experiencia en logística y distribución',
    'Formación y experiencia en administración',
    'Habilidades para el trabajo en equipo',
    'Conocimientos en logística y distribución',
    'Certificaciones obtenidas en el extranjero'
  ]);
});

test('DOCX: títulos descriptivos cortos se conservan como contenido', () => {
  const xml = `<w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Experiencia profesional</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Experiencia en logística</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Formación en administración</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Habilidades para el trabajo en equipo</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Formación académica</w:t></w:r></w:p>
    <w:p><w:r><w:t>Universidad Ficticia</w:t></w:r></w:p>
  </w:body></w:document>`;

  const blocks = docxXmlToBlocks(xml);
  const sections = reconstructSections(blocks);
  assert.deepEqual(sections.map((section) => section.kind), ['experience', 'education']);
  assert.deepEqual(sections[0].blocks.map((block) => block.text), [
    'Experiencia en logística',
    'Formación en administración',
    'Habilidades para el trabajo en equipo'
  ]);
  assert.equal(sections[1].blocks[0].text, 'Universidad Ficticia');

  const prompt = documentToPromptText(buildDocument([{ number: 1, blocks }]));
  for (const text of [
    'Experiencia en logística',
    'Formación en administración',
    'Habilidades para el trabajo en equipo'
  ]) {
    assert.equal(prompt.split(text).length - 1, 1, text);
  }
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

test('DOCX: sin saltos explícitos todo queda en la página 1', () => {
  const blocks = docxXmlToBlocks(
    '<w:document><w:body><w:p><w:r><w:t>Primera</w:t></w:r></w:p><w:p><w:r><w:t>Segunda</w:t></w:r></w:p></w:body></w:document>'
  );
  assert.deepEqual(blocks.map((block) => block.page), [1, 1]);
});

test('DOCX: pageBreakBefore, br type=page y lastRenderedPageBreak', () => {
  const xml = `<w:document><w:body>
    <w:p><w:r><w:t>Primera</w:t></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Segunda</w:t></w:r></w:p>
    <w:p><w:r><w:t>Tercera</w:t></w:r></w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>
    <w:p><w:r><w:t>Cuarta</w:t></w:r></w:p>
    <w:p><w:r><w:lastRenderedPageBreak/></w:r></w:p>
    <w:p><w:r><w:t>Quinta</w:t></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:lastRenderedPageBreak/><w:t>Sexta</w:t></w:r></w:p>
  </w:body></w:document>`;

  const blocks = docxXmlToBlocks(xml);
  assert.deepEqual(blocks.map((block) => block.text), [
    'Primera',
    'Segunda',
    'Tercera',
    'Cuarta',
    'Quinta',
    'Sexta'
  ]);
  assert.deepEqual(blocks.map((block) => block.page), [1, 2, 2, 3, 4, 5]);
});

test('DOCX: un salto entre párrafos no cuenta dos veces', () => {
  const xml = `<w:document><w:body>
    <w:p><w:r><w:t>Primera</w:t></w:r><w:r><w:lastRenderedPageBreak/></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Segunda</w:t></w:r></w:p>
    <w:p><w:r><w:t>Tercera</w:t></w:r></w:p>
  </w:body></w:document>`;

  assert.deepEqual(docxXmlToBlocks(xml).map((block) => block.page), [1, 2, 2]);
});

test('DOCX: pageBreakBefore desactivado o en el primer párrafo no inventa páginas', () => {
  const xml = `<w:document><w:body>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Primera</w:t></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t>Segunda</w:t></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore w:val="off"/></w:pPr><w:r><w:t>Tercera</w:t></w:r></w:p>
    <w:p><w:pPr><w:pPrChange><w:pPr><w:pageBreakBefore/></w:pPr></w:pPrChange></w:pPr><w:r><w:t>Cuarta</w:t></w:r></w:p>
  </w:body></w:document>`;

  assert.deepEqual(docxXmlToBlocks(xml).map((block) => block.page), [1, 1, 1, 1]);
});

test('DOCX: marcador final y salto del siguiente párrafo no se duplican', () => {
  const xml = `<w:document><w:body>
    <w:p><w:r><w:t>Primera</w:t></w:r><w:r><w:lastRenderedPageBreak/></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Segunda</w:t></w:r><w:r><w:lastRenderedPageBreak/></w:r></w:p>
    <w:p><w:r><w:t>Tercera</w:t></w:r></w:p>
  </w:body></w:document>`;

  assert.deepEqual(docxXmlToBlocks(xml).map((block) => block.page), [1, 2, 3]);
});

test('DOCX: un salto dentro de una tabla avanza una sola página', () => {
  const xml = `<w:document><w:body>
    <w:p><w:r><w:t>Antes</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>Celda</w:t></w:r><w:r><w:lastRenderedPageBreak/></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:t>Después</w:t></w:r></w:p>
  </w:body></w:document>`;

  const blocks = docxXmlToBlocks(xml);
  assert.deepEqual(blocks.map((block) => block.text), ['Antes', 'Celda', 'Después']);
  assert.deepEqual(blocks.map((block) => block.page), [1, 1, 2]);
});

test('DOCX: los párrafos vacíos previos no ocultan un salto', () => {
  const xml = `<w:document><w:body>
    <w:p></w:p>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Texto</w:t></w:r></w:p>
  </w:body></w:document>`;

  assert.deepEqual(docxXmlToBlocks(xml).map((block) => [block.text, block.page]), [['Texto', 2]]);
});

test('DOCX: pageBreakBefore en el primer párrafo con salto final no desplaza la página', () => {
  const xml = `<w:document><w:body>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Primera</w:t></w:r><w:r><w:br w:type="page"/></w:r></w:p>
    <w:p><w:r><w:t>Segunda</w:t></w:r></w:p>
  </w:body></w:document>`;

  assert.deepEqual(docxXmlToBlocks(xml).map((block) => block.page), [1, 2]);
});

test('DOCX: un pageBreakBefore vacío y un marcador de inicio no duplican página', () => {
  const xml = `<w:document><w:body>
    <w:p><w:r><w:t>Primera</w:t></w:r></w:p>
    <w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:lastRenderedPageBreak/><w:t>Celda</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:t>Después</w:t></w:r></w:p>
  </w:body></w:document>`;

  const blocks = docxXmlToBlocks(xml);
  assert.deepEqual(blocks.map((block) => block.text), ['Primera', 'Celda', 'Después']);
  assert.deepEqual(blocks.map((block) => block.page), [1, 2, 2]);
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

test('secciones: mezcla encabezados confiables y bloques sin encabezado', () => {
  const blocks: DocumentBlock[] = [
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
    { kind: 'paragraph', text: 'Asistente de producción', page: 1 },
    { kind: 'heading', text: 'Formación académica', page: 1 },
    { kind: 'paragraph', text: 'Universidad Ficticia', page: 1 },
    { kind: 'paragraph', text: 'Ingeniería en Sistemas', page: 1 },
    { kind: 'paragraph', text: 'Habilidades: SQL, Excel', page: 1 },
    { kind: 'paragraph', text: 'Idiomas: Español, Inglés', page: 1 }
  ];

  const sections = reconstructSections(blocks);
  assert.deepEqual(sections.map((section) => section.kind), [
    'experience',
    'education',
    'skills',
    'languages'
  ]);
  assert.equal(sections[0].blocks.length, 2);
  assert.equal(sections[1].blocks.length, 2);
  assert.equal(sections[2].blocks[0].text, 'Habilidades: SQL, Excel');
  assert.equal(sections[3].blocks[0].text, 'Idiomas: Español, Inglés');

  const content = sections.flatMap((section) => section.blocks);
  assert.equal(content.length, 6);
  assert.equal(new Set(content.map((block) => block.text)).size, 6);
});

test('secciones: una viñeta que menciona una universidad no cambia de sección', () => {
  const sections = reconstructSections([
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'list', text: '• Universidad: capacitación interna', page: 1, items: ['Universidad: capacitación interna'] },
    { kind: 'paragraph', text: 'Asistente de producción', page: 1 }
  ]);

  assert.equal(sections.length, 1);
  assert.equal(sections[0].kind, 'experience');
  assert.equal(sections[0].blocks.length, 2);
});

test('secciones: una mención institucional en experiencia no abre formación', () => {
  const sections = reconstructSections([
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'paragraph', text: 'Instituto de Investigación – Analista', page: 1 },
    { kind: 'paragraph', text: 'Universidad: capacitación interna', page: 1 }
  ]);

  assert.equal(sections.length, 1);
  assert.equal(sections[0].kind, 'experience');
  assert.equal(sections[0].blocks.length, 2);
});

test('secciones: un título de grado sin encabezado abre formación', () => {
  const sections = reconstructSections([
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
    { kind: 'paragraph', text: 'Universidad Ficticia', page: 1 },
    { kind: 'paragraph', text: 'Licenciatura en Administración', page: 1 }
  ]);

  assert.deepEqual(sections.map((section) => section.kind), ['experience', 'education']);
  assert.deepEqual(sections[1].blocks.map((block) => block.text), [
    'Universidad Ficticia',
    'Licenciatura en Administración'
  ]);
});

test('secciones: máster y grado también abren formación', () => {
  const sections = reconstructSections([
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
    { kind: 'paragraph', text: 'Máster en Dirección', page: 1 }
  ]);

  assert.deepEqual(sections.map((section) => section.kind), ['experience', 'education']);
});

test('secciones: encabezados repetidos conservan su título', () => {
  const sections = reconstructSections([
    { kind: 'heading', text: 'Experiencia profesional', page: 1 },
    { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
    { kind: 'heading', text: 'Experiencia profesional', page: 2 },
    { kind: 'paragraph', text: 'Otra empresa', page: 2 }
  ]);

  assert.equal(sections.length, 2);
  assert.ok(sections.every((section) => section.title === 'Experiencia profesional'));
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

test('prompt: conserva todo el contenido sin duplicarlo en secciones mixtas', () => {
  const pages = buildPdfPages([{
    page: 1,
    items: [
      pdfItem('Nombre Apellido', 40, 720, 16),
      pdfItem('Experiencia profesional', 40, 700, 16),
      pdfItem('Ficosa North America', 40, 680, 10),
      pdfItem('Asistente de producción', 40, 660, 10),
      pdfItem('Formación académica', 40, 640, 16),
      pdfItem('Universidad Ficticia', 40, 620, 10),
      pdfItem('Habilidades: SQL, Excel', 40, 600, 10),
      pdfItem('Idiomas: Español, Inglés', 40, 580, 10)
    ]
  }]);

  const document = buildDocument(pages);
  assert.deepEqual(document.sections.map((section) => section.kind), [
    'profile',
    'experience',
    'education',
    'skills',
    'languages'
  ]);

  const prompt = documentToPromptText(document);
  for (const text of [
    'Nombre Apellido',
    'Ficosa North America',
    'Asistente de producción',
    'Universidad Ficticia',
    'Habilidades: SQL, Excel',
    'Idiomas: Español, Inglés'
  ]) {
    assert.equal(prompt.split(text).length - 1, 1, text);
  }
});

test('infraestructura: IDs de bloque, unidades y prompt con evidencia', () => {
  const document = buildDocument([{
    number: 1,
    blocks: [
      { kind: 'heading', text: 'Experiencia profesional', page: 1 },
      { kind: 'paragraph', text: 'Ficosa North America', page: 1 },
      { kind: 'list', text: 'Soporte técnico', page: 1, items: ['Soporte técnico'] }
    ]
  }]);

  assert.deepEqual(document.blocks.map((block) => block.id), ['b1', 'b2', 'b3']);
  assert.equal(document.sections[0].id, 's1');
  assert.equal(document.units.length, 1);
  assert.equal(document.units[0].id, 'u1');
  assert.equal(document.units[0].sectionId, 's1');
  assert.equal(document.units[0].reliability, 'heuristic');
  assert.deepEqual(document.units[0].blockIds, ['b2', 'b3']);
  assert.equal('text' in document.units[0], false);

  const legacy = documentToPromptText(document);
  const evidence = documentToEvidencePromptText(document);
  assert.doesNotMatch(legacy, /\[b1\|/);
  assert.match(evidence, /## \[u1\] Experiencia profesional/);
  assert.match(evidence, /\[b2\|p\.1\] Ficosa North America/);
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
