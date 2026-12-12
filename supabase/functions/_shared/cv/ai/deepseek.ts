/* Proveedor DeepSeek mediante Chat Completions y JSON Output.
 *
 * DeepSeek garantiza JSON sintácticamente válido, no el esquema estricto de
 * OpenAI Structured Outputs. Por eso toda respuesta pasa por
 * validateCvAnalysis antes de poder persistirse.
 *
 * Se envía únicamente el texto extraído del CV, no el archivo original.
 * La configuración de producción debe permanecer desactivada hasta que se
 * aprueben la base legal, privacidad y condiciones de tratamiento del proveedor.
 */

import { AiError } from '../../errors.ts';
import {
  SUMMARY_HARD_MAX_WORDS,
  SUMMARY_TARGET_MAX_WORDS,
  SUMMARY_TARGET_MIN_WORDS
} from '../constants.ts';
import { buildUserPrompt, SYSTEM_PROMPT } from './prompt.ts';
import { validateCvAnalysis } from './validate.ts';
import type {
  AiProvider,
  AiResult,
  StructuredProvider,
  StructuredRequest,
  StructuredResponse
} from './types.ts';

export interface DeepSeekProviderOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface DeepSeekResponse {
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: string | null;
      refusal?: string | null;
    };
  }>;
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

const JSON_INSTRUCTION = [
  SYSTEM_PROMPT,
  '',
  'La respuesta debe ser un único objeto JSON válido, sin bloques Markdown.',
  'Incluye siempre todas estas claves y respeta exactamente sus nombres y tipos:',
  '{',
  '  "candidate_name": "Nombre o No especificado",',
  `  "summary": "Resumen ejecutivo de ${SUMMARY_TARGET_MIN_WORDS} a ${SUMMARY_TARGET_MAX_WORDS} palabras (máximo ${SUMMARY_HARD_MAX_WORDS}; puede ser más corto si hay poca información)",`,
  '  "experience": [],',
  '  "education": [],',
  '  "skills": {"technical":[],"tools":[],"administrative":[],"operational":[],"other":[]},',
  '  "additional": {"languages":[],"certifications":[],"courses":[],"availability":"No especificado","notes":[]}',
  '}',
  'Si no hay elementos en una lista, devuelve []. No omitas claves obligatorias.',
  'Usa "No especificado" solo para campos que falten dentro de un registro real; no crees un registro de experiencia o formación vacío solo para rellenar la lista.'
].join('\n');

export class DeepSeekProvider implements AiProvider, StructuredProvider {
  id = 'deepseek';
  model: string;
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;

  constructor(options: DeepSeekProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.baseUrl = (options.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs || 90_000;
    this.fetchImpl = options.fetchImpl || fetch;
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user }
      ],
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      max_tokens: request.maxOutputTokens,
      stream: false
    };

    let response: Response;
    try {
      response = await this.fetchImpl(this.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + this.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch {
      throw new AiError('ai_request_failed');
    }

    if (!response.ok) throw new AiError('ai_request_failed');

    let data: DeepSeekResponse;
    try {
      data = await response.json() as DeepSeekResponse;
    } catch {
      throw new AiError('ai_invalid_json');
    }

    const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
    if (!choice) throw new AiError('ai_invalid_json');
    if (choice.message?.refusal) throw new AiError('ai_refusal');
    if (choice.finish_reason === 'length') throw new AiError('ai_incomplete');
    if (choice.finish_reason && choice.finish_reason !== 'stop') {
      throw new AiError('ai_request_failed');
    }

    const outputText = choice.message?.content;
    if (typeof outputText !== 'string' || !outputText.trim()) {
      throw new AiError('ai_invalid_json');
    }

    let json: unknown;
    try {
      json = JSON.parse(outputText);
    } catch {
      throw new AiError('ai_invalid_json');
    }

    const inputTokens = Number(data.usage?.prompt_tokens);
    const outputTokens = Number(data.usage?.completion_tokens);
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
      messages: [
        { role: 'system', content: JSON_INSTRUCTION },
        { role: 'user', content: buildUserPrompt(text) }
      ],
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      max_tokens: 4096,
      stream: false
    };

    let response: Response;
    try {
      response = await this.fetchImpl(this.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + this.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch {
      throw new AiError('ai_request_failed');
    }

    if (!response.ok) throw new AiError('ai_request_failed');

    let data: DeepSeekResponse;
    try {
      data = await response.json() as DeepSeekResponse;
    } catch {
      throw new AiError('ai_invalid_json');
    }

    const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
    if (!choice) throw new AiError('ai_invalid_json');
    if (choice.message?.refusal) throw new AiError('ai_refusal');
    if (choice.finish_reason === 'length') throw new AiError('ai_incomplete');
    if (choice.finish_reason && choice.finish_reason !== 'stop') {
      throw new AiError('ai_request_failed');
    }

    const outputText = choice.message?.content;
    if (typeof outputText !== 'string' || !outputText.trim()) {
      throw new AiError('ai_invalid_json');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(outputText);
    } catch {
      throw new AiError('ai_invalid_json');
    }

    const analysis = validateCvAnalysis(parsed);
    const inputTokens = Number(data.usage?.prompt_tokens);
    const outputTokens = Number(data.usage?.completion_tokens);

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
