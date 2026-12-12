import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DeepSeekProvider } from '../../supabase/functions/_shared/cv/ai/deepseek.ts';
import { createAiProvider } from '../../supabase/functions/_shared/cv/ai/registry.ts';
import type { FunctionEnv } from '../../supabase/functions/_shared/auth.ts';
import { AiError } from '../../supabase/functions/_shared/errors.ts';
import { apiAnalysis, longSummary } from './helpers.ts';

function isAiCode(code: string) {
  return (error: unknown) => error instanceof AiError && error.code === code;
}

function responseWith(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function deepSeekResponse(
  analysis: unknown = apiAnalysis(),
  overrides: Record<string, unknown> = {}
): Response {
  return responseWith({
    choices: [{
      finish_reason: 'stop',
      message: { content: JSON.stringify(analysis) }
    }],
    model: 'deepseek-v4-pro-2026',
    usage: { prompt_tokens: 123, completion_tokens: 456 },
    ...overrides
  });
}

test('DeepSeek: respuesta válida normaliza el análisis, tokens y modelo', async () => {
  const calls: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: String(init?.body || ''),
      headers: init?.headers as Record<string, string>
    });
    return deepSeekResponse();
  }) as typeof fetch;

  const provider = new DeepSeekProvider({
    apiKey: 'ds-secret-key',
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.test/v1/',
    fetchImpl
  });

  const result = await provider.analyze('<<<CV_START>>>Contenido ficticio<<<CV_END>>>');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.deepseek.test/v1/chat/completions');
  assert.equal(calls[0].headers.Authorization, 'Bearer ds-secret-key');

  const body = JSON.parse(calls[0].body);
  assert.equal(body.model, 'deepseek-flash');
  assert.equal(body.response_format.type, 'json_object');
  assert.equal(body.thinking.type, 'disabled');
  assert.equal(body.stream, false);
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /"experience": \[\]/);
  assert.match(body.messages[0].content, /"education": \[\]/);
  assert.doesNotMatch(body.messages[0].content, /"experience": \[\{/);
  assert.doesNotMatch(body.messages[0].content, /"education": \[\{/);
  assert.match(body.messages[0].content, /No especificado.*registro real/);
  assert.match(body.messages[0].content, /candidate_name/);
  assert.match(body.messages[0].content, /summary/);
  assert.match(body.messages[0].content, /120 a 160/);
  assert.match(body.messages[0].content, /180/);
  assert.match(body.messages[0].content, /poca información/);
  assert.match(body.messages[0].content, /No escribas "No especificado" ni frases equivalentes en el resumen/);
  assert.match(body.messages[0].content, /skills/);
  assert.match(body.messages[0].content, /additional/);
  assert.match(body.messages[1].content, /<<<CV_START>>>/);
  assert.doesNotMatch(calls[0].body, /ds-secret-key/);

  assert.equal(result.analysis.candidateName, 'Candidata Ficticia');
  assert.equal(result.usage.inputTokens, 123);
  assert.equal(result.usage.outputTokens, 456);
  assert.equal(result.model, 'deepseek-v4-pro-2026');
});

test('DeepSeek.generate devuelve JSON y respeta max_tokens', async () => {
  const calls: Array<{ url: string; body: string }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body || '') });
    return deepSeekResponse({ ok: true });
  }) as typeof fetch;

  const provider = new DeepSeekProvider({
    apiKey: 'ds-test',
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.test',
    fetchImpl
  });

  const result = await provider.generate({
    operation: 'summary',
    system: 'sistema de resumen',
    user: 'hechos verificados',
    schema: { type: 'object' },
    schemaName: 'summary_schema',
    maxOutputTokens: 777
  });

  const body = JSON.parse(calls[0].body);
  assert.equal(body.max_tokens, 777);
  assert.equal(body.messages[0].content, 'sistema de resumen');
  assert.deepEqual(result.json, { ok: true });
  assert.equal(result.usage.outputTokens, 456);
});

test('DeepSeek: JSON inválido, vacío o sin contenido se rechaza', async () => {
  for (const content of ['{incompleto', '', '   ', null]) {
    const fetchImpl = (async () => responseWith({
      choices: [{ finish_reason: 'stop', message: { content } }]
    })) as typeof fetch;

    const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', fetchImpl });
    await assert.rejects(() => provider.analyze('texto'), isAiCode('ai_invalid_json'));
  }
});

test('DeepSeek: respuesta truncada se convierte en ai_incomplete', async () => {
  const fetchImpl = (async () => responseWith({
    choices: [{
      finish_reason: 'length',
      message: { content: JSON.stringify(apiAnalysis()) }
    }]
  })) as typeof fetch;

  const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', fetchImpl });
  await assert.rejects(() => provider.analyze('texto'), isAiCode('ai_incomplete'));
});

test('DeepSeek: rechazo del proveedor se convierte en ai_refusal', async () => {
  const fetchImpl = (async () => responseWith({
    choices: [{
      finish_reason: 'stop',
      message: { refusal: 'No puedo analizar este documento.' }
    }]
  })) as typeof fetch;

  const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', fetchImpl });
  await assert.rejects(() => provider.analyze('texto'), isAiCode('ai_refusal'));
});

test('DeepSeek: error HTTP se convierte en ai_request_failed', async () => {
  const fetchImpl = (async () => responseWith({
    error: { message: 'detalle interno sensible' }
  }, 500)) as typeof fetch;

  const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', fetchImpl });
  await assert.rejects(() => provider.analyze('texto'), isAiCode('ai_request_failed'));
});

test('DeepSeek: el timeout aborta una petición pendiente y se convierte en ai_request_failed', async () => {
  let receivedSignal: AbortSignal | undefined;
  let settled = false;

  const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal as AbortSignal | undefined;
      receivedSignal = signal;
      if (!signal) {
        reject(new Error('falta AbortSignal'));
        return;
      }

      const onAbort = () => {
        settled = true;
        reject(new DOMException('The operation was aborted', 'AbortError'));
      };

      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }) as typeof fetch;

  const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', timeoutMs: 50, fetchImpl });
  const pending = provider.analyze('texto');

  assert.ok(receivedSignal);
  assert.equal(receivedSignal.aborted, false);
  assert.equal(settled, false);

  await assert.rejects(() => pending, isAiCode('ai_request_failed'));

  assert.equal(receivedSignal.aborted, true);
  assert.equal(settled, true);
});

test('DeepSeek: JSON con forma incorrecta se convierte en schema_invalid', async () => {
  const fetchImpl = (async () => deepSeekResponse({ candidate_name: 'X' })) as typeof fetch;
  const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', fetchImpl });
  await assert.rejects(() => provider.analyze('texto'), isAiCode('schema_invalid'));
});

test('DeepSeek: resumen de más de 180 palabras se convierte en summary_length', async () => {
  const fetchImpl = (async () => deepSeekResponse(
    apiAnalysis({ summary: longSummary(181) })
  )) as typeof fetch;
  const provider = new DeepSeekProvider({ apiKey: 'k', model: 'm', fetchImpl });
  await assert.rejects(() => provider.analyze('texto'), isAiCode('summary_length'));
});

test('DeepSeek: resumen corto se acepta y resumen vacío se rechaza', async () => {
  const shortProvider = new DeepSeekProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: (async () => deepSeekResponse(apiAnalysis({ summary: longSummary(20) }))) as typeof fetch
  });
  const short = await shortProvider.analyze('texto');
  assert.equal(short.analysis.summary.split(/\s+/).length, 20);

  const emptyProvider = new DeepSeekProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: (async () => deepSeekResponse(apiAnalysis({ summary: '   ' }))) as typeof fetch
  });
  await assert.rejects(() => emptyProvider.analyze('texto'), isAiCode('summary_length'));
});

test('DeepSeek: usa el modelo configurado si la respuesta no lo incluye', async () => {
  const fetchImpl = (async () => deepSeekResponse(apiAnalysis(), { model: undefined })) as typeof fetch;
  const provider = new DeepSeekProvider({
    apiKey: 'k',
    model: 'deepseek-v4-pro',
    fetchImpl
  });

  const result = await provider.analyze('texto');
  assert.equal(result.model, 'deepseek-v4-pro');
  assert.equal(result.usage.inputTokens, 123);
  assert.equal(result.usage.outputTokens, 456);
});

test('DeepSeek: los errores no exponen clave ni cuerpo del proveedor', async () => {
  const cases: Array<{ makeResponse: () => Promise<Response>; code: string }> = [
    {
      makeResponse: async () => responseWith({ error: 'detalle sensible del proveedor' }, 503),
      code: 'ai_request_failed'
    },
    {
      makeResponse: async () => responseWith({
        choices: [{
          finish_reason: 'stop',
          message: { content: 'texto con detalle sensible' }
        }]
      }),
      code: 'ai_invalid_json'
    }
  ];

  for (const item of cases) {
    const fetchImpl = (async () => item.makeResponse()) as typeof fetch;
    const provider = new DeepSeekProvider({
      apiKey: 'ds-clave-secreta',
      model: 'deepseek-flash',
      fetchImpl
    });

    try {
      await provider.analyze('texto');
      assert.fail('Debió rechazarse');
    } catch (error) {
      assert.ok(error instanceof AiError);
      assert.equal(error.code, item.code);
      assert.equal(error.message, item.code);
      assert.doesNotMatch(String(error.message), /ds-clave-secreta|detalle sensible|texto/);
    }
  }
});

test('registro: DeepSeek válido devuelve el proveedor configurado', () => {
  const provider = createAiProvider({
    CV_AI_ENABLED: 'true',
    CV_AI_PROVIDER: 'deepseek',
    DEEPSEEK_API_KEY: 'k',
    DEEPSEEK_MODEL: 'deepseek-flash'
  });

  assert.ok(provider);
  assert.equal(provider?.id, 'deepseek');
  assert.equal(provider?.model, 'deepseek-flash');
});

test('registro: DeepSeek exige clave y un modelo permitido', () => {
  const base: FunctionEnv = {
    CV_AI_ENABLED: 'true',
    CV_AI_PROVIDER: 'deepseek'
  };
  assert.throws(() => createAiProvider(base), isAiCode('ai_config'));
  assert.throws(
    () => createAiProvider({ ...base, DEEPSEEK_API_KEY: 'k' }),
    isAiCode('ai_config')
  );
  assert.throws(
    () => createAiProvider({
      ...base,
      DEEPSEEK_API_KEY: 'k',
      DEEPSEEK_MODEL: 'deepseek-modelo-inventado'
    }),
    isAiCode('ai_config')
  );
});
