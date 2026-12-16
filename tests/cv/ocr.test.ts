import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AiError } from '../../supabase/functions/_shared/errors.ts';
import type { StructuredProvider, StructuredRequest } from '../../supabase/functions/_shared/cv/ai/types.ts';
import {
  PDF_OCR_MAX_OUTPUT_TOKENS,
  reconstructPdfVisually
} from '../../supabase/functions/_shared/cv/facts/ocr.ts';

function providerFor(
  json: unknown,
  options: { supportsPdfVision?: boolean } = {}
): { provider: StructuredProvider; requests: StructuredRequest[] } {
  const requests: StructuredRequest[] = [];
  const provider: StructuredProvider = {
    id: 'openai',
    model: 'gpt-4o',
    supportsPdfVision: options.supportsPdfVision ?? true,
    generate: async (request) => {
      requests.push(request);
      return {
        json,
        usage: { inputTokens: 1, outputTokens: 1 },
        model: 'gpt-4o'
      };
    }
  };
  return { provider, requests };
}

test('el OCR visual reconstruye todas las páginas en orden y conserva su número', async () => {
  const { provider, requests } = providerFor({
    pages: [
      { page: 2, text: 'Experiencia profesional\nAnalista de sistemas' },
      { page: 1, text: 'Candidata Ficticia\nIngeniería en Sistemas Computacionales' }
    ]
  });
  const bytes = new Uint8Array([37, 80, 68, 70]);

  const document = await reconstructPdfVisually(bytes, 2, provider);

  assert.equal(document.pageCount, 2);
  assert.ok(document.text.indexOf('Candidata Ficticia') < document.text.indexOf('Experiencia profesional'));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].operation, 'ocr');
  assert.equal(requests[0].pdfBytes, bytes);
  assert.equal(requests[0].pdfFilename, 'curriculum.pdf');
  assert.equal(requests[0].maxOutputTokens, PDF_OCR_MAX_OUTPUT_TOKENS);
});

test('el OCR falla cerrado cuando falta una página', async () => {
  const { provider } = providerFor({
    pages: [{ page: 1, text: 'Candidata Ficticia con experiencia y formación profesional.' }]
  });

  await assert.rejects(
    reconstructPdfVisually(new Uint8Array([1]), 2, provider),
    (error: unknown) => error instanceof AiError && error.code === 'ai_incomplete'
  );
});

test('el OCR rechaza páginas duplicadas', async () => {
  const { provider } = providerFor({
    pages: [
      { page: 1, text: 'Candidata Ficticia con experiencia y formación profesional.' },
      { page: 1, text: 'Contenido duplicado.' }
    ]
  });

  await assert.rejects(
    reconstructPdfVisually(new Uint8Array([1]), 1, provider),
    (error: unknown) => error instanceof AiError && error.code === 'ai_invalid_json'
  );
});

test('el OCR no llama a un proveedor sin soporte visual', async () => {
  const { provider, requests } = providerFor({ pages: [] }, { supportsPdfVision: false });

  await assert.rejects(
    reconstructPdfVisually(new Uint8Array([1]), 1, provider),
    (error: unknown) => error instanceof AiError && error.code === 'extract_failed'
  );
  assert.equal(requests.length, 0);
});
