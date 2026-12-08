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
  contentId?: string;
  isInline?: boolean;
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

type ExistingVisit = { id: string; status: string };

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const INTAKE_SECRET = Deno.env.get('SPLAN_INTAKE_SECRET') || '';

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_QR_BASE64_CHARS = 700 * 1024;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function sameSecret(value: string): boolean {
  if (!INTAKE_SECRET || value.length !== INTAKE_SECRET.length) return false;
  let difference = 0;
  for (let index = 0; index < value.length; index += 1) {
    difference |= value.charCodeAt(index) ^ INTAKE_SECRET.charCodeAt(index);
  }
  return difference === 0;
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

function cleanText(value: unknown, maxLength: number): string {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function extractEmail(value: unknown): string {
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const emailAddress = record.emailAddress;
    if (emailAddress && typeof emailAddress === 'object') {
      const address = (emailAddress as Record<string, unknown>).address;
      if (address) return extractEmail(address);
    }
    return extractEmail(record.address || record.email || '');
  }
  const match = String(value || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : '';
}

function isSplanSender(value: unknown): boolean {
  return /@(?:[a-z0-9-]+\.)*splan\.com$/i.test(extractEmail(value));
}

function normalizeCid(value: unknown): string {
  return String(value || '')
    .trim()
    .replace(/^cid:/i, '')
    .replace(/^<|>$/g, '')
    .toLowerCase();
}

function parseDateParts(value: string): { year: number; month: number; day: number } | null {
  const raw = String(value || '').trim();
  let match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year = 0;
  let month = 0;
  let day = 0;

  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (!match) return null;
    year = Number(match[3]);
    if (year < 100) year += 2000;
    const first = Number(match[1]);
    const second = Number(match[2]);
    // Splan usa MM-DD-YYYY. Si el primer valor no puede ser un mes,
    // se interpreta como DD-MM-YYYY.
    month = first;
    day = second;
    if (first > 12 && second <= 12) {
      month = second;
      day = first;
    }
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function toMeetingIso(date: string, time: string): string | null {
  const parts = parseDateParts(date);
  const timeMatch = String(time || '').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!parts || !timeMatch) return null;

  let hours = Number(timeMatch[1]);
  const minutes = Number(timeMatch[2]);
  const meridiem = timeMatch[3].toUpperCase();
  if (hours < 1 || hours > 12 || minutes > 59) return null;
  if (hours === 12) hours = 0;
  if (meridiem === 'PM') hours += 12;

  const pad = (value: number) => String(value).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(hours)}:${pad(minutes)}:00-06:00`;
}

function pngDimensions(base64: string): { width: number; height: number } | null {
  try {
    const raw = base64.startsWith('data:') ? base64.split(',')[1] || '' : base64;
    const binary = atob(raw.replace(/\s+/g, '').slice(0, 120));
    if (binary.length < 24) return null;
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
    const view = new DataView(bytes.buffer);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  } catch {
    return null;
  }
}

function qrFromPayload(payload: Payload): string {
  const html = String(payload.html || '');
  const inline = html.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/i);
  const inlineFallback = inline && inline[0].length <= MAX_QR_BASE64_CHARS ? inline[0] : '';
  const attachments = (Array.isArray(payload.attachments) ? payload.attachments : [])
    .filter((item) => /^image\/png$/i.test(String(item.contentType || '').split(';')[0].trim()))
    .filter((item) => typeof item.contentBytes === 'string' && item.contentBytes.length > 0);

  if (!attachments.length) return inlineFallback;

  const htmlCids = Array.from(html.matchAll(/cid:([^"'\s>]+)/gi))
    .map((match) => normalizeCid(match[1]));
  const preferredCid = htmlCids.find((cid) => /qr/i.test(cid)) || '';

  const preferred = attachments.find((item) => {
    if (!preferredCid) return false;
    return normalizeCid(item.contentId) === preferredCid || normalizeCid(item.cid) === preferredCid;
  }) || attachments.find((item) => /qr/i.test(
    `${item.contentId || ''} ${item.cid || ''} ${item.name || ''}`
  )) || attachments.map((item) => ({ item, size: pngDimensions(String(item.contentBytes || '')) }))
    .find((entry) => entry.size
      && entry.size.width >= 80
      && entry.size.height >= 80
      && Math.abs(entry.size.width - entry.size.height) <= 4
    )?.item
    || attachments.find((item) => item.isInline)
    || attachments[0];

  if (!preferred) return inlineFallback;
  const raw = String(preferred.contentBytes || '').trim();
  if (!raw || raw.length > MAX_QR_BASE64_CHARS) return inlineFallback;
  if (raw.startsWith('data:image/png;base64,')) return raw;
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(raw.slice(0, 200))) return inlineFallback;
  return `data:image/png;base64,${raw.replace(/\s+/g, '')}`;
}

async function supabase(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('apikey', SERVICE_KEY);
  headers.set('Authorization', `Bearer ${SERVICE_KEY}`);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers });
}

async function findVisit(filter: string): Promise<ExistingVisit | null> {
  const response = await supabase(`splan_visits?${filter}&select=id,status&limit=1`);
  if (!response.ok) throw new Error(`Supabase respondió ${response.status}`);
  const rows = await response.json() as ExistingVisit[];
  return rows[0] || null;
}

async function patchVisit(
  existing: ExistingVisit,
  row: Record<string, unknown>,
  isFinal: boolean,
  code: string,
  qrDataUrl: string
): Promise<string> {
  const patch: Record<string, unknown> = { ...row };
  delete patch.match_key;

  if (isFinal) {
    patch.status = 'registered';
    if (qrDataUrl) patch.qr_data_url = qrDataUrl;
    if (code) patch.external_code = code;
  } else if (existing.status !== 'registered') {
    patch.status = 'initiated';
  }

  const response = await supabase(`splan_visits?id=eq.${encodeURIComponent(existing.id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(patch)
  });
  if (!response.ok) throw new Error(`Supabase respondió ${response.status}`);
  return String(patch.status || existing.status);
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  if (!sameSecret(request.headers.get('x-splan-secret') || '')) {
    return json({ error: 'No autorizado' }, 401);
  }

  const declaredSize = Number(request.headers.get('content-length') || 0);
  if (declaredSize > MAX_BODY_BYTES) {
    return json({ error: 'El correo es demasiado grande' }, 413);
  }

  let payload: Payload;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return json({ error: 'El correo es demasiado grande' }, 413);
    }
    payload = JSON.parse(raw) as Payload;
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return json({ error: 'JSON inválido' }, 400);
  }

  const subject = cleanText(payload.subject, 300);
  const fromEmail = extractEmail(payload.from);
  if (!isSplanSender(payload.from)) {
    return json({ error: 'Remitente no permitido' }, 403);
  }

  const html = String(payload.html || '');
  const text = htmlToText(html || payload.text || '');
  const visitorMatch = text.match(/\b(?:Hi|Hello|Dear)\s+([^,]+),/i);
  const hostMatch = text.match(/\bHost\s*:?\s*([^,]+?)\s*,\s*([^\s,;]+@[^\s,;]+)/i);
  const meetingMatch = text.match(
    /\bmeeting at\s+(.+?)\s+on\s+(\d{1,4}[/-]\d{1,2}[/-]\d{1,4})\s+at\s+(\d{1,2}:\d{2}\s*(?:AM|PM))/i
  );

  const visitorName = cleanText(visitorMatch ? visitorMatch[1] : '', 120);
  if (!visitorName) {
    return json({ error: 'No se encontró el nombre del visitante' }, 422);
  }

  const location = cleanText(meetingMatch ? meetingMatch[1] : '', 300).replace(/[,;]+$/, '');
  const meetingDate = meetingMatch ? meetingMatch[2] : '';
  const meetingTime = meetingMatch ? meetingMatch[3] : '';
  const hostName = cleanText(hostMatch ? hostMatch[1] : '', 120);
  const hostEmail = extractEmail(hostMatch ? hostMatch[2] : '');
  const isFinal = /visitor registration/i.test(subject) && !/initiated|cancel/i.test(subject);
  const code = isFinal
    ? (
        text.match(/\b([A-Z0-9]{8,12})\s+Use this QRCode/i)
        || text.match(/(?:QRCode|QR Code)\s*:?\s*([A-Z0-9]{8,12})/i)
        || []
      )[1] || ''
    : '';
  const formMatch = html.match(/https:\/\/visitors\.splan\.com\/[^\s"'<>]+/i);
  const formUrl = formMatch ? decodeEntities(formMatch[0]).replace(/[).,;]+$/, '') : '';
  const qrDataUrl = isFinal ? qrFromPayload(payload) : '';
  if (isFinal && !qrDataUrl) {
    console.warn('Correo final de Splan sin QR adjunto');
  }
  if (isFinal && !code) {
    console.warn('Correo final de Splan sin código de visita');
  }
  const meetingIso = meetingDate && meetingTime ? toMeetingIso(meetingDate, meetingTime) : null;
  const slotKey = meetingIso
    ? normalize(meetingIso)
    : [normalize(meetingDate), normalize(meetingTime)].filter(Boolean).join(' ');
  const placeKey = normalize(hostEmail) || normalize(location);
  const matchKey = slotKey
    ? [normalize(visitorName), placeKey || 'sin-ubicacion', slotKey].join('|')
    : [normalize(visitorName), normalize(subject), normalize(payload.messageId || '')].join('|');

  const row: Record<string, unknown> = {
    match_key: matchKey,
    visitor_name: visitorName
  };
  const setText = (key: string, value: unknown, maxLength: number) => {
    const textValue = cleanText(value, maxLength);
    if (textValue) row[key] = textValue;
  };

  setText('recipient_email', extractEmail(payload.to), 200);
  setText('host_name', hostName, 120);
  setText('host_email', hostEmail, 200);
  setText('location', location, 300);
  setText('meeting_label', meetingDate && meetingTime ? `${meetingDate} ${meetingTime}` : '', 80);
  setText('form_url', formUrl, 1000);
  setText('source_message_id', payload.messageId, 300);
  setText('raw_subject', subject, 300);
  setText('raw_from', fromEmail, 300);
  setText('raw_to', payload.to, 500);
  if (meetingIso) row.meeting_at = meetingIso;
  if (code) row.external_code = code;
  if (qrDataUrl) row.qr_data_url = qrDataUrl;

  try {
    let existing = await findVisit(`match_key=eq.${encodeURIComponent(matchKey)}`);
    if (!existing && meetingIso) {
      existing = await findVisit(
        `visitor_name=eq.${encodeURIComponent(visitorName)}&meeting_at=eq.${encodeURIComponent(meetingIso)}`
      );
    }
    if (!existing && code) {
      existing = await findVisit(`external_code=eq.${encodeURIComponent(code)}`);
    }
    if (!existing && payload.messageId) {
      existing = await findVisit(`source_message_id=eq.${encodeURIComponent(String(payload.messageId))}`);
    }

    if (existing) {
      const status = await patchVisit(existing, row, isFinal, code, qrDataUrl);
      return json({ ok: true, updated: true, status, qr: !!qrDataUrl });
    }

    const insertRow = { ...row, status: isFinal ? 'registered' : 'initiated' };
    const response = await supabase('splan_visits', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(insertRow)
    });

    if (!response.ok) {
      // Si dos ejecuciones llegan a la vez, la segunda encuentra la fila
      // que acaba de insertar la primera y la actualiza.
      if (response.status === 409) {
        let raced = await findVisit(`match_key=eq.${encodeURIComponent(matchKey)}`);
        if (!raced && code) {
          raced = await findVisit(`external_code=eq.${encodeURIComponent(code)}`);
        }
        if (!raced && payload.messageId) {
          raced = await findVisit(`source_message_id=eq.${encodeURIComponent(String(payload.messageId))}`);
        }
        if (raced) {
          const status = await patchVisit(raced, row, isFinal, code, qrDataUrl);
          return json({ ok: true, updated: true, status, qr: !!qrDataUrl });
        }
      }
      throw new Error(`Supabase respondió ${response.status}`);
    }

    return json({
      ok: true,
      inserted: true,
      status: insertRow.status,
      qr: !!qrDataUrl
    });
  } catch (error) {
    console.error('Error guardando visita de Splan', error);
    return json({ error: 'No se pudo guardar la visita' }, 500);
  }
});
