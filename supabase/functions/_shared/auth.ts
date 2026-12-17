/* Autorización de las funciones de Resumir CVs.

   Regla: el JWT del usuario se valida contra Supabase Auth y la autorización
   se consulta con ese mismo JWT mediante public.is_cv_hr_viewer() o
   public.is_cv_hr_admin(). El service_role no se usa aquí: no tiene EXECUTE
   sobre las funciones y no debe decidir quién entra. */

import { HttpError } from './errors.ts';
import { bearerToken } from './http.ts';

export interface FunctionEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  PORTAL_URL?: string;
  CV_AI_ENABLED?: string;
  CV_AI_PROVIDER?: string;
  CV_PROCESSING_PAUSED?: string;
  CV_UNIFIED_ANALYSIS_ENABLED?: string;
  CV_FAST_ANALYSIS_ENABLED?: string;
  CV_VISUAL_COMPACT_ENABLED?: string;
  CV_NARRATIVE_ENABLED?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_MODEL?: string;
}

export interface AuthContext {
  userId: string;
  token: string;
}

function baseUrl(env: FunctionEnv): string {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  if (!url) throw new HttpError(500, 'internal');
  return url;
}

function anonKey(env: FunctionEnv): string {
  const key = String(env.SUPABASE_ANON_KEY || '');
  if (!key) throw new HttpError(500, 'internal');
  return key;
}

async function requireCvRole(
  request: Request,
  env: FunctionEnv,
  fetchImpl: typeof fetch,
  rpcName: 'is_cv_hr' | 'is_cv_hr_viewer' | 'is_cv_hr_admin'
): Promise<AuthContext> {
  const token = bearerToken(request);
  if (!token) throw new HttpError(401, 'unauthorized');

  const url = baseUrl(env);
  const apikey = anonKey(env);

  let userResponse: Response;
  try {
    userResponse = await fetchImpl(`${url}/auth/v1/user`, {
      headers: { apikey, Authorization: `Bearer ${token}` }
    });
  } catch {
    throw new HttpError(500, 'internal');
  }

  if (!userResponse.ok) throw new HttpError(401, 'unauthorized');

  let user: { id?: string } | null = null;
  try {
    user = await userResponse.json() as { id?: string };
  } catch {
    throw new HttpError(401, 'unauthorized');
  }
  if (!user || typeof user.id !== 'string' || user.id.length < 10) {
    throw new HttpError(401, 'unauthorized');
  }

  let rpcResponse: Response;
  try {
    rpcResponse = await fetchImpl(`${url}/rest/v1/rpc/${rpcName}`, {
      method: 'POST',
      headers: {
        apikey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: '{}'
    });
  } catch {
    throw new HttpError(500, 'internal');
  }

  // Cualquier fallo de la RPC se trata como denegación, nunca como acceso.
  if (!rpcResponse.ok) throw new HttpError(403, 'forbidden');

  let allowed: unknown = null;
  try {
    allowed = await rpcResponse.json();
  } catch {
    throw new HttpError(403, 'forbidden');
  }

  if (allowed !== true) throw new HttpError(403, 'forbidden');

  return { userId: user.id, token };
}

/** Consulta y descarga: RH admin o miembro activo, nunca superadmin. */
export async function requireCvHrViewer(
  request: Request,
  env: FunctionEnv,
  fetchImpl: typeof fetch = fetch
): Promise<AuthContext> {
  return requireCvRole(request, env, fetchImpl, 'is_cv_hr_viewer');
}

/** Escritura y administración: solo RH admin activo, nunca superadmin. */
export async function requireCvHrAdmin(
  request: Request,
  env: FunctionEnv,
  fetchImpl: typeof fetch = fetch
): Promise<AuthContext> {
  return requireCvRole(request, env, fetchImpl, 'is_cv_hr_admin');
}

/** Compatibilidad con el contrato anterior. Usa is_cv_hr(), que equivale a
 *  viewer. Las funciones nuevas deben usar requireCvHrViewer/Admin. */
export async function requireCvHr(
  request: Request,
  env: FunctionEnv,
  fetchImpl: typeof fetch = fetch
): Promise<AuthContext> {
  return requireCvRole(request, env, fetchImpl, 'is_cv_hr');
}
