/* Experimental one-call pipeline, selected only by an explicit server-side opt-in.
 * The original facts/summary pipeline remains authoritative for the profile.
 * chat_initial is an additional response, not a replacement for validated facts.
 * No persistence or network call is performed here except the injected provider. */

import { AiError } from '../errors.ts';
import { MIME_DOCX, MIME_PDF, MAX_FILE_BYTES, MAX_TEXT_CHARS, MAX_PDF_PAGES } from './constants.ts';
import { assertKindForMime, normalizeText } from './files.ts';
import { CV_CHAT_INITIAL_PROMPT, CV_CHAT_SYSTEM_PROMPT } from './chat-prompt.ts';
import { CV_FACTS_SCHEMA } from './facts/schema.ts';
import { reconcileVisualUnitReferences, validateFactsAndSummaryResponse } from './facts/validate.ts';
import type { FactRejectionReason } from './facts/validate.ts';
import { documentFromVisualPages } from './facts/pipeline.ts';
import { runCvPipeline } from './integration.ts';
import { MAX_FAST_PDF_PAGES } from './fast-pdf.ts';
import type { CvPipelineResult } from './integration.ts';
import type { StructuredProvider } from './ai/types.ts';
import type { ReconstructedDocument } from './document.ts';

const MAX_PARAGRAPH_CHARS = 900;
const MAX_REFS = 12;
const HEADING = '## Resumen ejecutivo del perfil profesional';
const PENDING_HEADING = '## Aspectos pendientes de validación';
const CONCLUSION_HEADING = '## Conclusión';

const referencedText = {
  type: 'object',
  additionalProperties: false,
  required: ['text', 'fact_ids'],
  properties: {
    text: { type: 'string', minLength: 1, maxLength: MAX_PARAGRAPH_CHARS },
    fact_ids: {
      type: 'array', minItems: 1, maxItems: MAX_REFS,
      items: { type: 'string', pattern: '^x[1-9][0-9]*$', maxLength: 40 }
    }
  }
};

export const CV_UNIFIED_SCHEMA_NAME = 'cv_facts_unified_v1';
export const CV_UNIFIED_SCHEMA = {
  ...CV_FACTS_SCHEMA,
  required: [...CV_FACTS_SCHEMA.required, 'chat_initial'],
  properties: {
    ...CV_FACTS_SCHEMA.properties,
    chat_initial: {
      anyOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['paragraphs', 'pending', 'conclusion'],
          properties: {
            paragraphs: { type: 'array', minItems: 1, maxItems: 4, items: referencedText },
            pending: { type: 'array', maxItems: 3, items: referencedText },
            conclusion: referencedText
          }
        },
        { type: 'null' }
      ]
    }
  }
};

const UNIFIED_EXTRACTION_INSTRUCTIONS = [
  'Estas instrucciones complementan las reglas de extracción originales; no cambian sus validaciones ni el resumen profesional.',
  'Asigna un source_id único a cada hecho; no repitas hechos idénticos con nuevos IDs.',
  'Si el CV identifica explícitamente a su titular, incluye identity/full_name con el nombre literal completo, profile_value: null y block_ids de las líneas que realmente contienen ese nombre. Nunca uses el nombre del archivo ni nombres de terceros, no completes apellidos ni resuelvas identidades contradictorias.',
  'Para identity/full_name usa unit_id: null: el servidor comprueba la categoría, ubicación y fiabilidad de los bloques asociados. Usa status: explicit solo si el documento identifica claramente a su titular; si no hay certeza, conserva la ambigüedad.',
  'En PDF, visual_pages debe contener líneas no vacías en orden consecutivo de todas las páginas; cada value debe aparecer literalmente dentro de uno de sus block_ids. No combines partes de bloques para fabricar valores ni inventes unidades o bloques.'
].join('\n\n');

const CHAT_FIELD_INSTRUCTIONS = [
  'Devuelve los campos de extracción originales sin reducir los hechos, visual_pages ni el resumen profesional.',
  'Las instrucciones siguientes aplican EXCLUSIVAMENTE a chat_initial, no alteran las reglas de professional_summary ni de facts.',
  CV_CHAT_SYSTEM_PROMPT,
  'El prompt inicial del chat es el siguiente, literalmente:',
  CV_CHAT_INITIAL_PROMPT,
  'Responde mediante el esquema JSON unificado, no con Markdown fuera del objeto.',
  'En chat_initial devuelve paragraphs (de tres a cuatro párrafos cuando haya información suficiente; menos si el CV es breve), pending (solo pendientes concretos) y conclusion.',
  'Cada texto será un párrafo natural, sin encabezados, listas, enlaces ni saltos de línea internos. El servidor agrega los encabezados originales.',
  'Cada párrafo y conclusión debe citar los source_id de todos los hechos explícitos que lo sustentan. En pending cita los hechos concretos cuya interpretación se debe confirmar.',
  'Comprueba que cada source_id citado existe exactamente una vez en facts; no uses IDs internos fN ni inventes referencias.',
  'No uses datos de identidad excepto el nombre documentado, ni información personal sensible. No inventes fechas, relaciones, cifras ni hechos.',
  'Solo devuelve chat_initial: null cuando no haya hechos documentados utilizables para redactar el chat con fidelidad. No rellenes palabras para alcanzar la longitud.',
  'La longitud de todos los textos del chat debe procurar 150 a 250 palabras en total, cuando el CV lo permita.'
].join('\n\n');

// Local PDF mode asks for exactly one AI-written narrative. The old
// professional_summary/visual_pages fields are reconstructed internally, not
// requested from the provider. The original schema and prompt remain intact.
const COMPACT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['facts', 'chat_initial'],
  properties: {
    facts: CV_UNIFIED_SCHEMA.properties.facts,
    chat_initial: CV_UNIFIED_SCHEMA.properties.chat_initial
  }
};
const COMPACT_SCHEMA_NAME = 'cv_facts_local_compact_v1';

// Visual compact retains complete page evidence, but requests one narrative.
// Selected only through the independent visual compact opt-in.
const VISUAL_COMPACT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['visual_pages', 'facts', 'chat_initial'],
  properties: {
    visual_pages: CV_UNIFIED_SCHEMA.properties.visual_pages,
    facts: CV_UNIFIED_SCHEMA.properties.facts,
    chat_initial: CV_UNIFIED_SCHEMA.properties.chat_initial
  }
};
const VISUAL_COMPACT_SCHEMA_NAME = 'cv_facts_visual_compact_v1';

function compactSystemPrompt(original: string): string {
  // Keep the same extraction rules, except for rules requesting the two
  // outputs which the compact schema deliberately does not generate.
  const summaryStart = original.indexOf('- Redacta `professional_summary`');
  const summaryEnd = original.indexOf('- No incluyas puntuaciones', summaryStart);
  if (summaryStart < 0 || summaryEnd <= summaryStart) throw new AiError('analysis_invalid');
  const extraction = (original.slice(0, summaryStart) + original.slice(summaryEnd))
    .split('\n')
    .filter((line) => !line.startsWith('- Si recibes un PDF adjunto') &&
      !line.startsWith('- Para PDF, numera') &&
      !line.startsWith('- Si no recibes PDF adjunto') &&
      !line.startsWith('- Devuelve un objeto JSON'))
    .join('\n')
    .replace('El servidor reconstruirá la evidencia desde visual_pages para PDF o desde el texto extraído localmente para DOCX.',
      'El servidor reconstruirá la evidencia desde los bloques locales proporcionados.')
    .replace('Para PDF, los bloques de evidencia se reconstruyen desde `visual_pages` de esta respuesta; para DOCX, usa los bloques recibidos.',
      'Usa exclusivamente los bloques recibidos.');
  // Reuse the approved chat instructions, without conflicting directives
  // about the removed fields or PDF transcription.
  const identityRules = UNIFIED_EXTRACTION_INSTRUCTIONS.split('\n\n')
    .filter((line) => !line.startsWith('En PDF, visual_pages')).join('\n\n');
  const chatRules = CHAT_FIELD_INSTRUCTIONS.split('\n\n')
    .filter((line) => !line.startsWith('Devuelve los campos de extracción originales') &&
      !line.startsWith('Las instrucciones siguientes aplican EXCLUSIVAMENTE'))
    .join('\n\n');
  return extraction + '\n\n' + identityRules + '\n\n' +
    'El documento ya fue extraído por el servidor. Usa sus identificadores de bloque y unidad; no transcribas páginas ni generes un segundo resumen. ' +
    'Devuelve exclusivamente facts y chat_initial. Las instrucciones narrativas siguientes aplican solo a chat_initial.\n\n' +
    chatRules;
}

// Retain the original visual extraction instructions and their page/block
// numbering. Remove only the independent professional_summary request.
// The original approved executive prompt remains verbatim in chatRules.
function visualCompactSystemPrompt(original: string): string {
  const summaryStart = original.indexOf('- Redacta ' + '\x60professional_summary\x60');
  const summaryEnd = original.indexOf('- No incluyas puntuaciones', summaryStart);
  if (summaryStart < 0 || summaryEnd <= summaryStart) throw new AiError('analysis_invalid');
  const extraction = (original.slice(0, summaryStart) + original.slice(summaryEnd))
    .split('\n')
    .filter((line) => !line.startsWith('- Devuelve un objeto JSON'))
    .join('\n');
  const identityRules = UNIFIED_EXTRACTION_INSTRUCTIONS.split('\n\n')
    .filter((line) => !line.startsWith('Estas instrucciones complementan')).join('\n\n');
  const chatRules = CHAT_FIELD_INSTRUCTIONS.split('\n\n')
    .filter((line) => !line.startsWith('Devuelve los campos de extracción originales') &&
      !line.startsWith('Las instrucciones siguientes aplican EXCLUSIVAMENTE'))
    .join('\n\n');
  return extraction + '\n\n' + identityRules + '\n\n' +
    'Conserva la transcripción completa de todas las páginas en visual_pages y todos los hechos documentados en facts. No omitas evidencias para reducir tokens. ' +
    'Usa líneas no vacías y block_ids exactos; cada valor completo debe estar en un bloque citado. Para experiencia y formación cita solo bloques de una misma entrada laboral o académica. El servidor comprueba y reconstruye los IDs de unidad a partir de esos bloques. ' +
    'Devuelve exactamente visual_pages, facts y chat_initial. Redacta un único resumen ejecutivo en chat_initial, no generes professional_summary. ' +
    'Distingue las competencias declaradas de la experiencia demostrada. No infieras autonomía, seniority, logros, conclusión de estudios ni relaciones de prácticas y servicio social con empleadores. ' +
    'Las instrucciones narrativas siguientes se aplican solo a chat_initial.\n\n' + chatRules;
}

type UnifiedInput =
  | { kind: 'pdf'; bytes: Uint8Array }
  | { kind: 'visual-compact-pdf'; bytes: Uint8Array; pageCount: number }
  | { kind: 'docx'; bytes: Uint8Array }
  | { kind: 'local-pdf'; bytes: Uint8Array };

export interface InitialChatDraft {
  text: string;
  /** Internal accepted fact IDs, never sent to the browser in the chat text. */
  factIds: string[];
}

export type ChatFallbackReason = 'insufficient_facts' | 'chat_validation';
export type ChatValidationDetail =
  | 'missing_document' | 'null_with_valid_facts' | 'draft_shape' | 'section_count'
  | 'paragraph_shape' | 'invalid_text' | 'text_format' | 'decision_language'
  | 'reference_count' | 'reference_type' | 'reference_unmapped' | 'reference_rejected'
  | 'reference_missing_source' | 'reference_duplicate_source' | 'reference_fact_filtered'
  | 'reference_not_assertable' | 'number_not_supported' | 'summary_too_long' | 'mapping_validation'
  | 'compact_fact_coverage' | 'compact_unit_coverage' | 'compact_insufficient'
  | `reference_fact_filtered_${FactRejectionReason}`;
export const CV_UNIFIED_PROMPT_VERSION = 'cv-facts-v6-unified-chat';

export interface UnifiedCvPipelineResult {
  pipeline: CvPipelineResult;
  chatInitial: InitialChatDraft | null;
  chatFallbackReason?: ChatFallbackReason;
  chatFallbackDetail?: ChatValidationDetail;
  visualUnitReferencesRecovered?: number;
}

function asRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

class ChatDraftValidationError extends AiError {
  readonly detail: ChatValidationDetail;
  constructor(detail: ChatValidationDetail) {
    super('schema_invalid');
    this.detail = detail;
  }
}

function fail(detail: ChatValidationDetail = 'draft_shape'): never {
  throw new ChatDraftValidationError(detail);
}

function validateChatDraft(
  raw: unknown,
  factsResponse: Record<string, unknown>,
  pipeline: CvPipelineResult,
  requireCompleteFacts = false,
  requireAssertedCoverage = false
): InitialChatDraft | null {
  const document = pipeline.extraction.document;
  if (!document) return fail('missing_document');

  // Reuse the exact existing xN -> fN remapping, including duplicate/rejected
  // facts. This repeats local validation only, not an AI request.
  const sourceIds = new Map<string, string>();
  const rejectedSourceReasons = new Map<string, FactRejectionReason>();
  validateFactsAndSummaryResponse(factsResponse, document, sourceIds, rejectedSourceReasons);
  // Report only closed diagnostic codes, never the ID, value or CV text.
  const rawSourceCounts = new Map<string, number>();
  if (Array.isArray(factsResponse.facts)) {
    for (const entry of factsResponse.facts) {
      if (asRecord(entry) && typeof entry.source_id === 'string') {
        const id = entry.source_id.trim();
        rawSourceCounts.set(id, (rawSourceCounts.get(id) || 0) + 1);
      }
    }
  }
  if (requireCompleteFacts) {
    // All returned facts must pass the original evidence mapper, and no
    // invalid result may be silently dropped to make the fast path succeed.
    if (!Array.isArray(factsResponse.facts) ||
        !factsResponse.facts.length ||
        sourceIds.size !== factsResponse.facts.length ||
        pipeline.result.facts.some((entry) => entry.validity === 'invalid')) {
      return fail('compact_fact_coverage');
    }
    if (pipeline.status === 'insufficient' || pipeline.persistenceTruncated) {
      return fail('compact_insufficient');
    }
    // Require each reconstructed professional unit to be represented by at
    // least one accepted fact. This is a conservative coverage signal, not
    // proof of full semantic equivalence.
    for (const unit of document.units) {
      if (!['experience', 'education', 'skills', 'certifications', 'languages', 'additional'].includes(unit.kind)) continue;
      if (!unit.blockIds.length) continue;
      if (!pipeline.result.facts.some((entry) =>
        entry.validity !== 'invalid' &&
        entry.fact.category !== 'identity' &&
        entry.fact.blockIds.some((id) => unit.blockIds.includes(id)))) {
        return fail('compact_unit_coverage');
      }
    }
  }
  const blocked = new Set(pipeline.result.contradictions
    .filter((item) => item.blocking).flatMap((item) => item.factIds));
  const accepted = new Map(pipeline.result.facts
    .filter(({ fact, validity }) =>
      (validity === 'valid' || validity === 'ambiguous') &&
      (fact.category !== 'identity' || fact.field === 'full_name'))
    .map((entry) => [entry.fact.id, entry]));
  const canAssert = (id: string) => {
    const entry = accepted.get(id);
    return entry?.validity === 'valid' && entry.fact.status === 'explicit' && !blocked.has(id);
  };

  if (raw === null) {
    // No invented chat for an insufficient document; caller must use an
    // explicitly reviewed recovery path. Never persist an empty turn.
    if ([...accepted.keys()].some(canAssert)) return fail('null_with_valid_facts');
    return null;
  }
  if (!asRecord(raw) || !hasKeys(raw, ['paragraphs', 'pending', 'conclusion'])) return fail('draft_shape');
  if (!Array.isArray(raw.paragraphs) || raw.paragraphs.length < 1 || raw.paragraphs.length > 4 ||
      !Array.isArray(raw.pending) || raw.pending.length > 3) return fail('section_count');

  const used = new Set<string>();
  const asserted = new Set<string>();
  const readText = (value: unknown, pending: boolean): string => {
    if (!asRecord(value) || !hasKeys(value, ['text', 'fact_ids'])) return fail('paragraph_shape');
    if (typeof value.text !== 'string' || /[\u0000-\u001f\u007f]/.test(value.text)) return fail('invalid_text');
    const text = value.text.trim();
    if (!text || text.length > MAX_PARAGRAPH_CHARS || /^#|^[-*]\s|https?:\/\/|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) return fail('text_format');
    if (/\b(?:recomiendo\s+contratar|recomiendo\s+rechazar|no\s+apto|apto\s+para\s+contrataci[oó]n|ranking|puntuaci[oó]n)\b/i.test(text)) return fail('decision_language');
    if (!Array.isArray(value.fact_ids) || value.fact_ids.length < 1 || value.fact_ids.length > MAX_REFS) return fail('reference_count');
    const references = new Set<string>();
    for (const rawId of value.fact_ids) {
      if (typeof rawId !== 'string') return fail('reference_type');
      const id = sourceIds.get(rawId);
      if (!id) {
        const count = rawSourceCounts.get(rawId) || 0;
        if (count === 0) return fail('reference_missing_source');
        if (count > 1) return fail('reference_duplicate_source');
        const reason = rejectedSourceReasons.get(rawId);
        return fail(reason ? `reference_fact_filtered_${reason}` : 'reference_fact_filtered');
      }
      if (!accepted.has(id)) return fail('reference_rejected');
      if (!pending && !canAssert(id)) return fail('reference_not_assertable');
      references.add(id);
    }
    // A numeric assertion must also occur in at least one cited fact. This
    // is deliberately conservative and is not a complete semantic check.
    const evidence = [...references].map((id) => {
      const fact = accepted.get(id)!.fact;
      return [fact.value, fact.profileValue || ''].join(' ');
    }).join(' ');
    const citedNumbers = new Set(evidence.match(/\d+/g) || []);
    if ((text.match(/\d+/g) || []).some((number) => !citedNumbers.has(number))) return fail('number_not_supported');

    for (const id of references) {
      used.add(id);
      if (!pending) asserted.add(id);
    }
    return text;
  };

  const paragraphs = raw.paragraphs.map((item) => readText(item, false));
  const pending = raw.pending.map((item) => readText(item, true));
  const conclusion = readText(raw.conclusion, false);
  const text = [
    HEADING,
    ...paragraphs,
    ...(pending.length ? [PENDING_HEADING, pending.map((item) => '- ' + item).join('\n')] : []),
    CONCLUSION_HEADING,
    conclusion
  ].join('\n\n');
  if (text.length > 12000) return fail('summary_too_long');
  if (requireCompleteFacts) {
    // Do not accept a compact narrative that ignores a whole usable
    // professional category. Pending references do not replace the facts.
    const categories = new Set([...accepted.values()].filter((entry) => canAssert(entry.fact.id) && entry.fact.category !== 'identity').map((entry) => entry.fact.category));
    for (const category of categories) {
      const covered = requireAssertedCoverage ? asserted : used;
      if (![...covered].some((id) => accepted.get(id)?.fact.category === category && canAssert(id))) return fail('compact_fact_coverage');
    }
  }

  // Existing references + numeric guard do NOT prove semantic equivalence.
  // The pilot stays disconnected until synthetic quality comparisons pass.
  return { text, factIds: [...used] };
}

/** Uses one provider.generate invocation in the successful path. The original
 *  PDF is always sent in visual mode; DOCX retains file and local text.
 *  No automatic second inference here. A rejected chat draft leaves the
 *  validated analysis available for the explicitly logged legacy chat route.
 *  The current output budget is retained pending measured provider limits.
 */
export async function runUnifiedCvPipeline(
  document: ReconstructedDocument,
  provider: StructuredProvider,
  input: UnifiedInput
): Promise<UnifiedCvPipelineResult> {
  if (provider.id !== 'openai') throw new AiError('ai_config');
  if (!input.bytes.length) throw new AiError('invalid_file');
  if (input.bytes.length > MAX_FILE_BYTES) throw new AiError('file_too_large');
  const compact = input.kind === 'local-pdf';
  const visualCompact = input.kind === 'visual-compact-pdf';
  const withVisualEvidence = input.kind === 'pdf' || visualCompact;
  assertKindForMime(input.bytes, input.kind === 'docx' ? MIME_DOCX : MIME_PDF);
  if (withVisualEvidence && provider.supportsPdfVision !== true) throw new AiError('ai_config');
  if (withVisualEvidence && document.blocks.length) {
    // Match the existing PDF flow: the original file is the only input;
    // evidence is reconstructed from the returned visual_pages.
    throw new AiError('analysis_invalid');
  }
  if (input.kind === 'docx' || compact) {
    if (compact && (document.pageCount < 1 || document.pageCount > MAX_FAST_PDF_PAGES || !document.blocks.length)) throw new AiError('analysis_invalid');
    const text = normalizeText(document.text);
    if (text.length < 40) throw new AiError('extract_failed');
    if (text.length > MAX_TEXT_CHARS) throw new AiError('text_too_large');
  }

  // The server inspects the original PDF before authorizing inference.
  const expectedVisualPages = input.kind === 'visual-compact-pdf' ? input.pageCount : null;
  if (visualCompact && (expectedVisualPages === null || !Number.isInteger(expectedVisualPages) || expectedVisualPages < 1 || expectedVisualPages > MAX_PDF_PAGES)) throw new AiError('analysis_invalid');
  const evidenceInput = visualCompact && expectedVisualPages !== null
    ? { ...document, pageCount: expectedVisualPages } : document;

  const captured: {
    count: number;
    recovered?: number;
    factsResponse?: Record<string, unknown>;
    rawChat?: unknown;
  } = { count: 0 };

  const unifiedProvider: StructuredProvider = {
    id: provider.id,
    model: provider.model,
    supportsPdfVision: provider.supportsPdfVision,
    async generate(request) {
      if (captured.count !== 0 || request.operation !== 'facts') throw new AiError('analysis_invalid');
      captured.count += 1;
      const response = await provider.generate({
        ...request,
        system: visualCompact ? visualCompactSystemPrompt(request.system)
          : compact ? compactSystemPrompt(request.system)
          : request.system + '\n\n' + UNIFIED_EXTRACTION_INSTRUCTIONS + '\n\n' + CHAT_FIELD_INSTRUCTIONS,
        ...(compact ? { user: request.user.replace(
          'No se adjunta PDF; visual_pages debe ser un arreglo vacío.',
          'Usa los bloques de texto extraídos por el servidor. Devuelve facts y chat_initial, sin transcribir páginas.'
        ) } : {}),
        schema: visualCompact ? VISUAL_COMPACT_SCHEMA : compact ? COMPACT_SCHEMA : CV_UNIFIED_SCHEMA,
        schemaName: visualCompact ? VISUAL_COMPACT_SCHEMA_NAME : compact ? COMPACT_SCHEMA_NAME : CV_UNIFIED_SCHEMA_NAME,
        ...(input.kind === 'docx' ? { docxBytes: input.bytes, docxFilename: 'curriculum.docx' } : {})
      });
      if (!asRecord(response.json)) return fail();
      if (compact && !hasKeys(response.json, ['facts', 'chat_initial'])) return fail();
      if (visualCompact && !hasKeys(response.json, ['visual_pages', 'facts', 'chat_initial'])) return fail();
      const { chat_initial, ...rest } = response.json;
      // The existing structured pipeline derives its safe, deterministic
      // professional summary from facts when the AI draft is absent.
      // Only the validated chat_initial is persisted as the visible summary.
      const factsResponse: Record<string, unknown> = compact
        ? { ...rest, visual_pages: [], professional_summary: null }
        : visualCompact ? { ...rest, professional_summary: null } : rest;
      if (visualCompact) {
        // Build exactly the same evidence that the original pipeline will use.
        // Keep the normalized response for both validation passes and chat mapping.
        const evidence = documentFromVisualPages(factsResponse.visual_pages, expectedVisualPages ?? undefined);
        const reconciled = reconcileVisualUnitReferences(factsResponse.facts, evidence);
        factsResponse.facts = reconciled.facts;
        captured.recovered = reconciled.recovered;
      }
      captured.rawChat = chat_initial;
      captured.factsResponse = factsResponse;
      // The original validation receives its exact historical response shape.
      return { ...response, json: factsResponse };
    }
  };
  const pipeline = await runCvPipeline(evidenceInput, unifiedProvider, {
    ...(withVisualEvidence ? { pdfBytes: input.bytes } : {})
  });
  if (captured.count !== 1 || !captured.factsResponse) throw new AiError('analysis_invalid');
  const versionedPipeline = {
    ...pipeline,
    extraction: { ...pipeline.extraction, promptVersion: CV_UNIFIED_PROMPT_VERSION }
  };
  const diagnostics = visualCompact ? { visualUnitReferencesRecovered: captured.recovered || 0 } : {};
  try {
    const chatInitial = validateChatDraft(captured.rawChat, captured.factsResponse, pipeline, compact || visualCompact, visualCompact);
    return chatInitial
      ? { pipeline: versionedPipeline, chatInitial, ...diagnostics }
      : { pipeline: versionedPipeline, chatInitial: null, chatFallbackReason: 'insufficient_facts', ...diagnostics };
  } catch (error) {
    if (!(error instanceof AiError) || error.code !== 'schema_invalid') throw error;
    return {
      pipeline: versionedPipeline, chatInitial: null, chatFallbackReason: 'chat_validation',
      chatFallbackDetail: error instanceof ChatDraftValidationError ? error.detail : 'mapping_validation',
      ...diagnostics
    };
  }
}
