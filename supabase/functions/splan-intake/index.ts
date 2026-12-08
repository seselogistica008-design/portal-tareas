// Supabase Edge Function: recibe los correos de Splan y guarda la visita.
//
// Power Automate envía un POST con el correo y los adjuntos.
// La función valida un secreto, extrae los datos y el QR, y hace upsert
// en public.splan_visits usando la service role (solo del lado servidor).
//
// Secrets:
//   SPLAN_INTAKE_SECRET
//
// Supabase inyecta SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.

type Attachment = {
  name?: string;
  contentType?: string;
  contentBytes?: string;
  cid?: string;
};

type Payload = {
  subject?: string;
  from?: string;
  to?: string;
  receivedAt?: string;
  messageId?: string;
  html?: string;
  text?: string;
  attachments?: Attachment[];
};

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const INTAKE_SECRET = Deno.env.get('SPLAN_INTAKE_SECRET') || '';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function htmlToText(html: string): string {
  return decodeEntities(
    String(html || '')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

function normalize(value: unknown): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toMeetingIso(date: string, time: string): string | null {
  const dateParts = String(date || '').split('-').map(Number);
  const timeParts = String(time || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (dateParts.length !== 3 || !timeParts) return null;
  let hours = Number(timeParts[1]);
  const minutes = Number(timeParts[2]);
  const meridiem = timeParts[3].toUpperCase();
  if (hours === 12) hours = 0;
  if (meridiem === 'PM') hours += 12;
  const yyyy = dateParts[2];
  const month = dateParts[0];
  const day = dateParts[1];
  return `${yyyy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00-06:00`;
}

function qrFromPayload(payload: Payload): string {
  const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
  const pngs = attachments.filter((item) => /^image\/png/i.test(String(item.contentType || '')));
  const preferred = pngs.find((item) => /qr/i.test(String(item.cid || '') + ' ' + String(item.name || ''))) || pngs[0];
  if (preferred && preferred.contentBytes) {
    const raw = String(preferred.contentBytes);
    return raw.startsWith('data:') ? raw : `data:${preferred.contentType || 'image/png'};base64,${raw}`;
  }
  const inline = String(payload.html || '').match(/data:image\/png;base64,[^"']+/i);
  return inline ? inline[0] : '';
}

async function supabase(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('apikey', SERVICE_KEY);
  headers.set('Authorization', `Bearer ${SERVICE_KEY}`);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers });
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  if (!INTAKE_SECRET || request.headers.get('x-splan-secret') !== INTAKE_SECRET) {
    return json({ error: 'No autorizado' }, 401);
  }

  let payload: Payload;
  try {
    payload = await request.json() as Payload;
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }

  const subject = String(payload.subject || '').trim();
  const from = String(payload.from || '').trim();
  if (from && !/splan\.com/i.test(from)) {
    return json({ error: 'Remitente no permitido' }, 403);
  }

  const text = htmlToText(payload.html || payload.text || '');
  const html = String(payload.html || '');
  const visitorMatch = text.match(/\bHi\s+([^,]+),/i);
  const hostMatch = text.match(/\bHost\s*:?\s*([^,]+),\s*([^\s]+@[^\s]+)/i);
  const meetingMatch = text.match(/\bmeeting at\s+(.+?)\s+on\s+(\d{2}-\d{2}-\d{4})\s+at\s+(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
  const visitorName = visitorMatch ? visitorMatch[1].trim() : '';
  const location = meetingMatch ? meetingMatch[1].trim() : '';
  const meetingDate = meetingMatch ? meetingMatch[2] : '';
  const meetingTime = meetingMatch ? meetingMatch[3] : '';
  const hostName = hostMatch ? hostMatch[1].trim() : '';
  const hostEmail = hostMatch ? hostMatch[2].trim() : '';
  const isFinal = /Visitor Registration/i.test(subject) && !/Initiated/i.test(subject);
  const code = isFinal ? (text.match(/\b([A-Z0-9]{8,12})\s*Use this QRCode/i) || [])[1] || '' : '';
  const formMatch = html.match(/https:\/\/visitors\.splan\.com\/[^\s"'<>]+/i);
  const formUrl = formMatch ? decodeEntities(formMatch[0]).replace(/[).,;]+$/, '') : '';
  const qrDataUrl = isFinal ? qrFromPayload(payload) : '';

  if (!visitorName) {
    return json({ error: 'No se encontró el nombre del visitante' }, 422);
  }

  const matchKeyParts = [visitorName, meetingDate, meetingTime, location].map(normalize);
  const matchKey = matchKeyParts.every(Boolean)
    ? matchKeyParts.join('|')
    : [normalize(visitorName), normalize(subject), normalize(payload.messageId || '')].join('|');

  const meetingIso = meetingDate && meetingTime ? toMeetingIso(meetingDate, meetingTime) : null;
  const row: Record<string, unknown> = {
    match_key: matchKey,
    visitor_name: visitorName,
    recipient_email: payload.to || null,
    host_name: hostName || null,
    host_email: hostEmail || null,
    location: location || null,
    meeting_at: meetingIso,
    meeting_label: meetingDate && meetingTime ? `${meetingDate} ${meetingTime}` : null,
    source_message_id: payload.messageId || null,
    raw_subject: subject || null,
    raw_from: from || null,
    raw_to: payload.to || null
  };
  if (formUrl) row.form_url = formUrl;
  if (code) row.external_code = code;
  if (qrDataUrl) row.qr_data_url = qrDataUrl;

  try {
    const existingResponse = await supabase(
      `splan_visits?match_key=eq.${encodeURIComponent(matchKey)}&select=id,status&limit=1`
    );
    if (!existingResponse.ok) throw new Error(`Supabase respondió ${existingResponse.status}`);
    const existing = await existingResponse.json() as Array<{ id: string; status: string }>;

    if (existing[0]) {
      const patch = { ...row };
      delete patch.match_key;
      if (isFinal) {
        patch.status = 'registered';
      } else if (existing[0].status !== 'registered') {
        patch.status = 'initiated';
      }
      if (!qrDataUrl) delete patch.qr_data_url;
      if (!code) delete patch.external_code;
      await supabase(`splan_visits?id=eq.${encodeURIComponent(existing[0].id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(patch)
      });
      return json({ ok: true, updated: true, status: patch.status || existing[0].status });
    }

    row.status = isFinal ? 'registered' : 'initiated';
    await supabase('splan_visits', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(row)
    });
    return json({ ok: true, inserted: true, status: row.status });
  } catch (error) {
    console.error('Error guardando visita de Splan', error);
    return json({ error: 'No se pudo guardar la visita' }, 500);
  }
});
