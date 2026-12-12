/* Registro de proveedores. Hoy solo OpenAI; Gemini o Mistral se añaden aquí
   implementando AiProvider, sin tocar cv-process. El proveedor simulado no se
   registra nunca en producción: se inyecta solo en pruebas. */

import { AiError } from '../../errors.ts';
import type { FunctionEnv } from '../../auth.ts';
import { OpenAiProvider } from './openai.ts';
import type { AiProvider } from './types.ts';

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$/;

export function createAiProvider(
  env: FunctionEnv,
  fetchImpl: typeof fetch = fetch
): AiProvider | null {
  if (String(env.CV_AI_ENABLED || '').toLowerCase() !== 'true') return null;

  const provider = String(env.CV_AI_PROVIDER || 'openai').trim().toLowerCase();
  if (provider !== 'openai') throw new AiError('ai_config');

  const apiKey = String(env.OPENAI_API_KEY || '').trim();
  const model = String(env.OPENAI_MODEL || '').trim();
  if (!apiKey || !model || !MODEL_RE.test(model)) {
    throw new AiError('ai_config');
  }

  return new OpenAiProvider({ apiKey, model, fetchImpl });
}
