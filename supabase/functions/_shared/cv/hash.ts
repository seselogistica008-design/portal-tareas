/* SHA-256 sobre los bytes reales del archivo. Se ejecuta en la Edge Function
   (Deno) o en Node durante las pruebas; nunca en el navegador para confiar en
   un hash del cliente. */

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
