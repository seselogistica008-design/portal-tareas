/* Pipeline de la fase 3: una llamada estructurada de hechos, sin conectar al
   flujo legacy de cv-process ni persistir en cv_documents. */

import { buildDocument } from '../document.ts';
import type { ExtractedPage, ReconstructedDocument } from '../document.ts';
import { AiError } from '../../errors.ts';
import { logEvent } from '../../log.ts';
import { MAX_PDF_PAGES, MAX_TEXT_CHARS } from '../constants.ts';
import type { StructuredProvider } from '../ai/types.ts';
import { CV_FACTS_SCHEMA, CV_FACTS_SCHEMA_NAME } from './schema.ts';
import { FACTS_SYSTEM_PROMPT, buildFactsUserPrompt } from './prompt.ts';
import { validateFactsAndSummaryResponse } from './validate.ts';
import { corroboratePdfSplitIdentity } from '../pdf-split-identity.ts';
import {
  FACTS_MAX_OUTPUT_TOKENS,
  FACTS_PROMPT_VERSION
} from './types.ts';
import type { CvFactsExtraction } from './types.ts';

export interface ExtractFactsOptions {
  maxOutputTokens?: number;
  pdfBytes?: Uint8Array;
  pdfPageCount?: number;
  pdfFilename?: string;
}

function documentFromVisualPages(value: unknown, expectedPages?: number): ReconstructedDocument {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PDF_PAGES ||
    (expectedPages !== undefined && value.length !== expectedPages)) throw new AiError('ai_incomplete');
  const pages: ExtractedPage[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index] as { page?: unknown; lines?: unknown };
    if (!item || item.page !== index + 1 || !Array.isArray(item.lines) || item.lines.length > 250) throw new AiError('ai_invalid_json');
    const blocks = item.lines.map((line) => {
      if (typeof line !== 'string' || line.trim().length > 3000) throw new AiError('ai_invalid_json');
      return { kind: 'paragraph' as const, text: line.trim(), page: index + 1 };
    }).filter((block) => block.text.length > 0);
    pages.push({ number: index + 1, blocks });
  }
  const rebuilt = buildDocument(pages);
  if (rebuilt.text.length > MAX_TEXT_CHARS) throw new AiError('text_too_large');
  if (rebuilt.text.replace(/\s+/g, ' ').trim().length < 40) throw new AiError('extract_failed');
  return rebuilt;
}

export async function extractCvFacts(
  document: ReconstructedDocument,
  provider: StructuredProvider,
  options: ExtractFactsOptions = {}
): Promise<CvFactsExtraction> {
  let response: Awaited<ReturnType<StructuredProvider['generate']>>;
  try {
    response = await provider.generate({
      operation: 'facts',
      system: FACTS_SYSTEM_PROMPT + (options.pdfBytes ? '\n\nExcepción exclusiva para PDF visual: si el nombre completo del titular está impreso en exactamente dos líneas consecutivas del mismo encabezado de la primera página, conserva cada línea en visual_pages, usa su unión literal con un espacio como identity/full_name y cita exactamente ambos block_ids en orden, con unit_id: null. Solo si es explícitamente el titular, no un cargo, título o tercero. El servidor corroborará ambos bloques con el PDF original; nunca combines bloques para otros hechos.' : ''),
      user: buildFactsUserPrompt(document, Boolean(options.pdfBytes)),
      schema: CV_FACTS_SCHEMA,
      schemaName: CV_FACTS_SCHEMA_NAME,
      maxOutputTokens: options.maxOutputTokens || FACTS_MAX_OUTPUT_TOKENS,
      ...(options.pdfBytes ? { pdfBytes: options.pdfBytes, pdfFilename: options.pdfFilename || 'curriculum.pdf' } : {})
    });
  } catch (error) {
    logEvent('cv-process-ai', {
      outcome: 'provider_error',
      stage: 'facts',
      code: error instanceof AiError ? error.code : 'unknown'
    });
    throw error;
  }

  let evidenceDocument = document;
  if (options.pdfBytes) {
    const visual = response.json && typeof response.json === 'object' ? (response.json as Record<string, unknown>).visual_pages : null;
    const expectedPages = options.pdfPageCount || undefined;
    let visualFailure: string | null = null;
    if (!Array.isArray(visual)) visualFailure = 'not_array';
    else if (visual.length < 1) visualFailure = 'empty';
    else if (visual.length > MAX_PDF_PAGES) visualFailure = 'too_many_pages';
    else if (expectedPages !== undefined && visual.length !== expectedPages) visualFailure = 'page_count_mismatch';
    if (visualFailure) {
      logEvent('cv-process-ai', {
        outcome: 'invalid_visual_pages',
        reason: visualFailure,
        expectedPages,
        receivedPages: Array.isArray(visual) ? visual.length : undefined,
        model: response.model,
        outputTokens: response.usage.outputTokens,
        maxOutputTokens: options.maxOutputTokens || FACTS_MAX_OUTPUT_TOKENS
      });
      throw new AiError('ai_incomplete');
    }
    evidenceDocument = documentFromVisualPages(visual, expectedPages);
    const splitIdentity = await corroboratePdfSplitIdentity(options.pdfBytes, evidenceDocument, response.json);
    if (splitIdentity) evidenceDocument.verifiedSplitIdentity = splitIdentity;
  }
  const validated = validateFactsAndSummaryResponse(response.json, evidenceDocument);
  return {
    facts: validated.facts,
    professionalSummary: validated.professionalSummary,
    usage: response.usage,
    model: response.model,
    promptVersion: FACTS_PROMPT_VERSION,
    document: evidenceDocument
  };
}
