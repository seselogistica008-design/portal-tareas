/* Persistencia del estado de error de un CV.

   Separa la decisión de la consulta a Supabase para poder probar:
   - error devuelto por PostgreSQL;
   - actualización sin filas (estado o intento ya no coinciden);
   - excepción de red.

   Nunca registra el mensaje del error: solo un evento con el id y el código. */

export interface MarkErrorUpdateResult {
  error: unknown;
  data: unknown[] | null;
}

export type MarkErrorUpdate = (
  documentId: string,
  code: string,
  attemptId: string
) => Promise<MarkErrorUpdateResult>;

export interface MarkErrorEvent {
  outcome: 'mark_error_failed';
  documentId: string;
  code: string;
}

export interface MarkErrorOutcome {
  ok: boolean;
  updated: boolean;
}

export async function persistMarkError(
  documentId: string,
  code: string,
  attemptId: string,
  update: MarkErrorUpdate,
  log: (event: MarkErrorEvent) => void
): Promise<MarkErrorOutcome> {
  let result: MarkErrorUpdateResult;

  try {
    result = await update(documentId, code, attemptId);
  } catch {
    log({ outcome: 'mark_error_failed', documentId, code });
    return { ok: false, updated: false };
  }

  if (result.error) {
    log({ outcome: 'mark_error_failed', documentId, code });
    return { ok: false, updated: false };
  }

  return {
    ok: true,
    updated: Array.isArray(result.data) && result.data.length === 1
  };
}
