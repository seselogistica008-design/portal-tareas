/* Logs deliberadamente pobres: identificadores, códigos y duración.
   Nunca contenido de CV, nombres, rutas de Storage ni URLs firmadas. */

export function logEvent(fn: string, data: Record<string, unknown>): void {
  try {
    console.log(JSON.stringify({ fn, ...data }));
  } catch {
    // Nunca dejar que un log rompa la petición.
  }
}
