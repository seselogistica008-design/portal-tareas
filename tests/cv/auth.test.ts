import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  requireCvHr,
  requireCvHrAdmin,
  requireCvHrViewer
} from '../../supabase/functions/_shared/auth.ts';
import type { FunctionEnv } from '../../supabase/functions/_shared/auth.ts';
import { HttpError } from '../../supabase/functions/_shared/errors.ts';

const env: FunctionEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key'
};

const TOKEN = 'jwt-de-usuario-de-prueba-1234567890';
function request(token: string | null = TOKEN): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request('https://example.test/cv-create', { method: 'POST', headers });
}

function fakeFetch(
  userBody: unknown,
  userStatus: number,
  rpcBody: unknown,
  rpcStatus: number,
  rpcName: 'is_cv_hr' | 'is_cv_hr_viewer' | 'is_cv_hr_admin' = 'is_cv_hr'
): { fetchImpl: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify(userBody), {
        status: userStatus,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (url.endsWith(`/rest/v1/rpc/${rpcName}`)) {
      return new Response(JSON.stringify(rpcBody), {
        status: rpcStatus,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    throw new Error(`Llamada inesperada: ${url}`);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

test('RH autorizado: usa el JWT del usuario y no el service_role', async () => {
  const { fetchImpl, calls } = fakeFetch({ id: 'user-rh-0001' }, 200, true, 200);
  const auth = await requireCvHr(request(), env, fetchImpl);

  assert.equal(auth.userId, 'user-rh-0001');
  assert.equal(auth.token, TOKEN);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.endsWith('/auth/v1/user'));
  assert.ok(calls[1].url.endsWith('/rest/v1/rpc/is_cv_hr'));

  for (const call of calls) {
    const headers = call.init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
    assert.notEqual(headers.Authorization, 'Bearer service-role-key');
  }
});

test('sin JWT: 401 y ninguna llamada de red', async () => {
  const { fetchImpl, calls } = fakeFetch({ id: 'x' }, 200, true, 200);
  await assert.rejects(
    () => requireCvHr(request(null), env, fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 401
  );
  assert.equal(calls.length, 0);
});

test('JWT inválido: 401', async () => {
  const { fetchImpl } = fakeFetch({ message: 'invalid jwt' }, 401, false, 200);
  await assert.rejects(
    () => requireCvHr(request(), env, fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 401
  );
});

test('is_cv_hr false: 403 (superadmin, IT, General o RH inactivo)', async () => {
  const { fetchImpl } = fakeFetch({ id: 'user-test-0001' }, 200, false, 200);
  await assert.rejects(
    () => requireCvHr(request(), env, fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 403
  );
});

test('fallo de la RPC: se deniega, nunca se concede', async () => {
  const { fetchImpl } = fakeFetch({ id: 'user-test-0001' }, 200, { message: 'boom' }, 500);
  await assert.rejects(
    () => requireCvHr(request(), env, fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 403
  );
});

test('respuesta rara de la RPC: se deniega', async () => {
  const { fetchImpl } = fakeFetch({ id: 'user-test-0001' }, 200, 'true', 200);
  await assert.rejects(
    () => requireCvHr(request(), env, fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 403
  );
});

test('matriz de perfiles: la decisión final es is_cv_hr()', async () => {
  // El predicado real (activo + RH + no superadmin) se prueba en
  // tests/sql/74_resumir_cvs.sql. Aquí se comprueba que la Edge Function
  // obedece exactamente la respuesta de la RPC, sin reinterpretarla.
  const cases = [
    { label: 'RH admin', allowed: true },
    { label: 'RH member', allowed: true },
    { label: 'superadmin', allowed: false },
    { label: 'IT', allowed: false },
    { label: 'General', allowed: false },
    { label: 'RH inactivo', allowed: false }
  ];

  for (const item of cases) {
    const { fetchImpl } = fakeFetch({ id: 'user-profile-0001' }, 200, item.allowed, 200);
    if (item.allowed) {
      const auth = await requireCvHr(request(), env, fetchImpl);
      assert.equal(auth.userId, 'user-profile-0001', item.label);
    } else {
      await assert.rejects(
        () => requireCvHr(request(), env, fetchImpl),
        (error: unknown) => error instanceof HttpError && error.status === 403,
        item.label
      );
    }
  }
});

test('viewer usa is_cv_hr_viewer y admin usa is_cv_hr_admin', async () => {
  const viewer = fakeFetch({ id: 'user-rh-viewer' }, 200, true, 200, 'is_cv_hr_viewer');
  const viewerAuth = await requireCvHrViewer(request(), env, viewer.fetchImpl);
  assert.equal(viewerAuth.userId, 'user-rh-viewer');
  assert.ok(viewer.calls[1].url.endsWith('/rest/v1/rpc/is_cv_hr_viewer'));

  const admin = fakeFetch({ id: 'user-rh-admin' }, 200, true, 200, 'is_cv_hr_admin');
  const adminAuth = await requireCvHrAdmin(request(), env, admin.fetchImpl);
  assert.equal(adminAuth.userId, 'user-rh-admin');
  assert.ok(admin.calls[1].url.endsWith('/rest/v1/rpc/is_cv_hr_admin'));

  for (const call of [...viewer.calls, ...admin.calls]) {
    const headers = call.init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
    assert.notEqual(headers.Authorization, 'Bearer service-role-key');
  }
});

test('miembro RH puede consultar pero no administrar; inactivo y otras áreas se deniegan', async () => {
  const memberViewer = fakeFetch({ id: 'user-rh-member' }, 200, true, 200, 'is_cv_hr_viewer');
  const memberViewerAuth = await requireCvHrViewer(request(), env, memberViewer.fetchImpl);
  assert.equal(memberViewerAuth.userId, 'user-rh-member');

  const memberAdmin = fakeFetch({ id: 'user-rh-member' }, 200, false, 200, 'is_cv_hr_admin');
  await assert.rejects(
    () => requireCvHrAdmin(request(), env, memberAdmin.fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 403
  );

  const inactiveViewer = fakeFetch({ id: 'user-inactive' }, 200, false, 200, 'is_cv_hr_viewer');
  await assert.rejects(
    () => requireCvHrViewer(request(), env, inactiveViewer.fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 403
  );

  const otherAreaAdmin = fakeFetch({ id: 'user-it-admin' }, 200, false, 200, 'is_cv_hr_admin');
  await assert.rejects(
    () => requireCvHrAdmin(request(), env, otherAreaAdmin.fetchImpl),
    (error: unknown) => error instanceof HttpError && error.status === 403
  );
});
