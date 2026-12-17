/* Proveedor OpenAI basado en la API Responses y Structured Outputs.

   store:false desactiva el almacenamiento de la respuesta en OpenAI; no es
   Zero Data Retention ni sustituye al acuerdo de tratamiento de datos. */

import { AiError } from '../../errors.ts';
import { logEvent } from '../../log.ts';
import { buildUserPrompt, SYSTEM_PROMPT } from './prompt.ts';
import { CV_ANALYSIS_SCHEMA, CV_ANALYSIS_SCHEMA_NAME } from './schema.ts';
import { validateCvAnalysis } from './validate.ts';
import type {
  AiProvider,
  AiResult,
  StructuredProvider,
  StructuredRequest,
  StructuredResponse
} from './types.ts';

export interface OpenAiProviderOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OpenAiContentPart {
  type?: string;
  text?: string;
}

interface OpenAiOutputItem {
  type?: string;
  content?: OpenAiContentPart[];
}

interface OpenAiProviderError {
  type?: unknown;
  code?: unknown;
}

interface OpenAiResponseBody {
  status?: string;
  incomplete_details?: {
    reason?: unknown;
  };
  output?: OpenAiOutputItem[];
  model?: string;
  error?: OpenAiProviderError;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

/** Solo admite identificadores cortos y no textuales del proveedor. Nunca
 *  registra mensajes, prompts, respuestas, CV, claves ni cabeceras completas. */
/** Codifica el PDF sin expandirlo con un spread de millones de bytes. */
function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    chunks.push(String.fromCharCode(...chunk));
  }
  return btoa(chunks.join(''));
}

function safeProviderCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(value) ? value : undefined;
}

function logOpenAiFailure(
  stage: string,
  details: {
    httpStatus?: number;
    providerType?: unknown;
    providerCode?: unknown;
    requestId?: string | null;
    networkErrorName?: string;
  }
): void {
  const requestId = details.requestId && /^[a-zA-Z0-9_.-]{1,128}$/.test(details.requestId)
    ? details.requestId
    : undefined;
  logEvent('cv-openai', {
    outcome: 'provider_error',
    stage,
    httpStatus: details.httpStatus,
    providerType: safeProviderCode(details.providerType),
    providerCode: safeProviderCode(details.providerCode),
    requestId,
    networkErrorName: safeProviderCode(details.networkErrorName)
  });
}

export class OpenAiProvider implements AiProvider, StructuredProvider {
  id = 'openai';
  get supportsPdfVision(): boolean {
    return /^gpt-(?:4o|4\.1|5(?:\.\d+)?|6(?:\.\d+)?)(?:-|$)/i.test(this.model);
  }
  model: string;
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;

  constructor(options: OpenAiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.baseUrl = (options.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs || 90_000;
    this.fetchImpl = options.fetchImpl || fetch;
  }

  private async request(
    body: Record<string, unknown>,
    stage: 'structured' | 'analysis'
  ): Promise<OpenAiResponseBody> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/responses`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (error) {
      logOpenAiFailure(stage, {
        networkErrorName: error instanceof Error ? error.name : 'UnknownError'
      });
      throw new AiError('ai_request_failed');
    }

    let data: OpenAiResponseBody;
    try {
      const parsed: unknown = await response.json();
      data = parsed && typeof parsed === 'object' ? parsed as OpenAiResponseBody : {};
    } catch {
      if (!response.ok) {
        logOpenAiFailure(stage, {
          httpStatus: response.status,
          requestId: response.headers.get('x-request-id')
        });
        throw new AiError('ai_request_failed');
      }
      throw new AiError('ai_invalid_json');
    }

    if (!response.ok) {
      logOpenAiFailure(stage, {
        httpStatus: response.status,
        providerType: data.error?.type,
        providerCode: data.error?.code,
        requestId: response.headers.get('x-request-id')
      });
      throw new AiError('ai_request_failed');
    }

    if (data.status === 'failed') {
      logOpenAiFailure(stage, {
        httpStatus: response.status,
        providerType: data.error?.type,
        providerCode: data.error?.code,
        requestId: response.headers.get('x-request-id')
      });
      throw new AiError('ai_request_failed');
    }

    if (data.status === 'incomplete') {
      const outputTokens = Number(data.usage?.output_tokens);
      const maxOutputTokens = Number(body.max_output_tokens);
      const requestId = response.headers.get('x-request-id');
      logEvent('cv-openai', {
        outcome: 'incomplete',
        stage,
        reason: safeProviderCode(data.incomplete_details?.reason),
        model: safeProviderCode(data.model),
        outputTokens: Number.isFinite(outputTokens) && outputTokens >= 0 ? outputTokens : undefined,
        maxOutputTokens: Number.isFinite(maxOutputTokens) && maxOutputTokens > 0 ? maxOutputTokens : undefined,
        requestId: requestId && /^[a-zA-Z0-9_.-]{1,128}$/.test(requestId) ? requestId : undefined
      });
    }
    return data;
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    if (request.pdfBytes && request.docxBytes) throw new AiError('invalid_file');
    const userContent = request.pdfBytes && this.supportsPdfVision
      ? [
          {
            type: 'input_file',
            filename: request.pdfFilename || 'curriculum.pdf',
            file_data: 'data:application/pdf;base64,' + bytesToBase64(request.pdfBytes),
            detail: 'high'
          },
          { type: 'input_text', text: request.user }
        ]
      : request.docxBytes
        ? [
            {
              type: 'input_file',
              filename: request.docxFilename || 'curriculum.docx',
              file_data: 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' + bytesToBase64(request.docxBytes)
            },
            { type: 'input_text', text: request.user }
          ]
        : request.user;
    const body = {
      model: this.model,
      store: false,
      input: [
        { role: 'system', content: request.system },
        { role: 'user', content: userContent }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: request.schemaName,
          strict: true,
          schema: request.schema
        }
      },
      max_output_tokens: request.maxOutputTokens
    };

    const data = await this.request(body, 'structured');
    if (data.status === 'incomplete') throw new AiError('ai_incomplete');

    const output = Array.isArray(data.output) ? data.output : [];
    let textParts = '';
    for (const item of output) {
      if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
      for (const part of item.content) {
        if (!part) continue;
        if (part.type === 'refusal') throw new AiError('ai_refusal');
        if (part.type === 'output_text' && typeof part.text === 'string') {
          textParts += part.text;
        }
      }
    }

    if (!textParts.trim()) throw new AiError('ai_invalid_json');

    let json: unknown;
    try {
      json = JSON.parse(textParts);
    } catch {
      throw new AiError('ai_invalid_json');
    }

    const inputTokens = Number(data.usage?.input_tokens);
    const outputTokens = Number(data.usage?.output_tokens);
    return {
      json,
      usage: {
        inputTokens: Number.isFinite(inputTokens) && inputTokens >= 0 ? inputTokens : 0,
        outputTokens: Number.isFinite(outputTokens) && outputTokens >= 0 ? outputTokens : 0
      },
      model: typeof data.model === 'string' && data.model ? data.model : this.model
    };
  }

  async analyze(text: string): Promise<AiResult> {
    const body = {
      model: this.model,
      store: false,
      input: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(text) }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: CV_ANALYSIS_SCHEMA_NAME,
          strict: true,
          schema: CV_ANALYSIS_SCHEMA
        }
      },
      max_output_tokens: 4096
    };

    const data = await this.request(body, 'analysis');
    if (data.status === 'incomplete') throw new AiError('ai_incomplete');

    const output = Array.isArray(data.output) ? data.output : [];
    let textParts = '';

    for (const item of output) {
      if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
      for (const part of item.content) {
        if (!part) continue;
        if (part.type === 'refusal') throw new AiError('ai_refusal');
        if (part.type === 'output_text' && typeof part.text === 'string') {
          textParts += part.text;
        }
      }
    }

    if (!textParts.trim()) throw new AiError('ai_invalid_json');

    let parsed: unknown;
    try {
      parsed = JSON.parse(textParts);
    } catch {
      throw new AiError('ai_invalid_json');
    }

    const analysis = validateCvAnalysis(parsed);
    const inputTokens = Number(data.usage?.input_tokens);
    const outputTokens = Number(data.usage?.output_tokens);

    return {
      analysis,
      usage: {
        inputTokens: Number.isFinite(inputTokens) && inputTokens >= 0 ? inputTokens : 0,
        outputTokens: Number.isFinite(outputTokens) && outputTokens >= 0 ? outputTokens : 0
      },
      model: typeof data.model === 'string' && data.model ? data.model : this.model
    };
  }
}
