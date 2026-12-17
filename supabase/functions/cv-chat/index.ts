/* Compatibility endpoint: read existing CV history only. No provider calls,
   no document download, and no conversation/summary writes. */
import { requireCvHrViewer } from '../_shared/auth.ts';
import type { FunctionEnv } from '../_shared/auth.ts';
import { HttpError } from '../_shared/errors.ts';
import { corsHeaders, errorResponse, jsonResponse, optionsResponse, readJson } from '../_shared/http.ts';
import { checkRateLimit } from '../_shared/limits.ts';
import { logEvent } from '../_shared/log.ts';
import { UUID_RE } from '../_shared/cv/constants.ts';
import { findVisibleDocument, serviceClient } from '../_shared/cv/data.ts';

interface ChatTurn {
  turn_number: number;
  user_message: string;
  assistant_message: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  created_at: string;
}

function asObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapTurn(row: Record<string, unknown>): ChatTurn {
  return {
    turn_number: Number(row.turn_number) || 0,
    user_message: String(row.user_message || ''),
    assistant_message: String(row.assistant_message || ''),
    model: String(row.model || ''),
    tokens_in: Number(row.tokens_in) || 0,
    tokens_out: Number(row.tokens_out) || 0,
    created_at: String(row.created_at || '')
  };
}

async function loadConversation(client: ReturnType<typeof serviceClient>, documentId: string) {
  const { data, error } = await client
    .from('cv_conversations')
    .select('id,document_id,candidate_id,source_document_name,last_turn,created_at,updated_at')
    .eq('document_id', documentId)
    .maybeSingle();
  if (error) throw new HttpError(500, 'chat_unavailable');
  return data || null;
}

async function loadTurns(
  client: ReturnType<typeof serviceClient>,
  conversationId: string
): Promise<ChatTurn[]> {
  const { data, error } = await client
    .from('cv_chat_turns')
    .select('turn_number,user_message,assistant_message,model,tokens_in,tokens_out,created_at')
    .eq('conversation_id', conversationId)
    .order('turn_number', { ascending: true })
    .limit(80);
  if (error) throw new HttpError(500, 'chat_unavailable');
  return (Array.isArray(data) ? data : []).map((row) => mapTurn(row as Record<string, unknown>));
}

Deno.serve(async (request) => {
  const env = Deno.env.toObject() as FunctionEnv;
  const cors = corsHeaders(env.PORTAL_URL);
  if (request.method === 'OPTIONS') return optionsResponse(cors);
  if (request.method !== 'POST') return errorResponse(new HttpError(405, 'invalid_request'), cors);
  let documentId = '';
  try {
    const raw = await readJson(request);
    if (!asObject(raw) || typeof raw.action !== 'string' ||
        typeof raw.documentId !== 'string' || !UUID_RE.test(raw.documentId)) {
      throw new HttpError(400, 'invalid_request');
    }
    documentId = raw.documentId;
    const auth = await requireCvHrViewer(request, env);
    if (raw.action === 'message') throw new HttpError(403, 'chat_read_only');
    if (!['history', 'initialize'].includes(raw.action)) throw new HttpError(400, 'invalid_request');
    checkRateLimit('cv-chat:' + auth.userId, 20, 60_000);
    const visible = await findVisibleDocument(env, auth.token, documentId);
    if (!visible) throw new HttpError(404, 'not_found');
    if (visible.errorCode === 'delete_pending' || visible.errorCode === 'delete_pending_upload') {
      throw new HttpError(409, 'conflict');
    }
    const client = serviceClient(env);
    const conversation = await loadConversation(client, documentId);
    const turns = conversation ? await loadTurns(client, String(conversation.id)) : [];
    return jsonResponse({ ok: true, conversation, turns }, 200, cors);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'internal';
    logEvent('cv-chat', { outcome: 'error', documentId: documentId || undefined, code });
    return errorResponse(error, cors);
  }
});
