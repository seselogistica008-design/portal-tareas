/* Pipeline de la fase 3: una llamada estructurada de hechos, sin conectar al
   flujo legacy de cv-process ni persistir en cv_documents. */

import type { ReconstructedDocument } from '../document.ts';
import type { StructuredProvider } from '../ai/types.ts';
import { CV_FACTS_SCHEMA, CV_FACTS_SCHEMA_NAME } from './schema.ts';
import { FACTS_SYSTEM_PROMPT, buildFactsUserPrompt } from './prompt.ts';
import { validateFactsAndSummaryResponse } from './validate.ts';
import {
  FACTS_MAX_OUTPUT_TOKENS,
  FACTS_PROMPT_VERSION
} from './types.ts';
import type { CvFactsExtraction } from './types.ts';

export interface ExtractFactsOptions {
  maxOutputTokens?: number;
  pdfBytes?: Uint8Array;
}

export async function extractCvFacts(
  document: ReconstructedDocument,
  provider: StructuredProvider,
  options: ExtractFactsOptions = {}
): Promise<CvFactsExtraction> {
  const response = await provider.generate({
    operation: 'facts',
    system: FACTS_SYSTEM_PROMPT,
    user: buildFactsUserPrompt(document),
    schema: CV_FACTS_SCHEMA,
    schemaName: CV_FACTS_SCHEMA_NAME,
    maxOutputTokens: options.maxOutputTokens || FACTS_MAX_OUTPUT_TOKENS,
    ...(provider.supportsPdfVision && options.pdfBytes
      ? { pdfBytes: options.pdfBytes, pdfFilename: 'curriculum.pdf' }
      : {})
  });

  const validated = validateFactsAndSummaryResponse(response.json, document);
  return {
    facts: validated.facts,
    professionalSummary: validated.professionalSummary,
    usage: response.usage,
    model: response.model,
    promptVersion: FACTS_PROMPT_VERSION
  };
}
