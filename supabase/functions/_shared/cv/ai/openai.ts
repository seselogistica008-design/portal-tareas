/* Proveedor OpenAI basado en la API Responses y Structured Outputs.

   store:false desactiva el almacenamiento de la respuesta en OpenAI; no es
   Zero Data Retention ni sustituye al acuerdo de tratamiento de datos. */

import { AiError } from '../../errors.ts';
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

interface OpenAiResponseBody {
  status?: string;
  output?: OpenAiOutputItem[];
  model?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

export class OpenAiProvider implements AiProvider, StructuredProvider {
  id = 'openai';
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

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    const body = {
      model: this.model,
      store: false,
      input: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user }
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
    } catch {
      throw new AiError('ai_request_failed');
    }

    if (!response.ok) throw new AiError('ai_request_failed');

    let data: OpenAiResponseBody;
    try {
      data = await response.json() as OpenAiResponseBody;
    } catch {
      throw new AiError('ai_invalid_json');
    }

    if (data.status === 'failed') throw new AiError('ai_request_failed');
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
    } catch {
      throw new AiError('ai_request_failed');
    }

    if (!response.ok) throw new AiError('ai_request_failed');

    let data: OpenAiResponseBody;
    try {
      data = await response.json() as OpenAiResponseBody;
    } catch {
      throw new AiError('ai_invalid_json');
    }

    if (data.status === 'failed') throw new AiError('ai_request_failed');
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
