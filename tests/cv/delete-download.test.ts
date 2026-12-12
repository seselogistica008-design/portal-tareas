import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deleteCvDocument } from '../../supabase/functions/_shared/cv/delete.ts';
import type { DeleteDeps, DeletableDocument } from '../../supabase/functions/_shared/cv/delete.ts';
import {
  DELETE_GRACE_MS,
  DELETE_PENDING,
  DELETE_PENDING_UPLOAD,
  SIGNED_UPLOAD_SECONDS,
  UPLOAD_URL_ISSUE_MARGIN_MS
} from '../../supabase/functions/_shared/cv/constants.ts';
import { createCvDownload } from '../../supabase/functions/_shared/cv/download.ts';
import type { DownloadDeps } from '../../supabase/functions/_shared/cv/download.ts';
import { makeDoc } from './helpers.ts';

function makeDeleteDeps(
  doc: DeletableDocument | null,
  overrides: Partial<DeleteDeps> = {}
): { deps: DeleteDeps; calls: string[] } {
  const calls: string[] = [];
  const deps: DeleteDeps = {
    findVisible: async () => doc,
    markDeleting: async (id, status, attempts, attemptId, code) => {
      calls.push(`mark:${status}:${attempts}:${code}`);
      return true;
    },
    removeObject: async (path) => {
      calls.push(`remove:${path}`);
      return { ok: true };
    },
    deleteRow: async (id) => {
      calls.push(`delete:${id}`);
      return { ok: true };
    },
    now: () => Date.now(),
    ...overrides
  };
  return { deps, calls };
}

function makeMutableDeps(initial: DeletableDocument, startNow: number) {
  let current: DeletableDocument | null = { ...initial };
  let nowMs = startNow;
  let markCalls = 0;
  let removeCalls = 0;
  let rowCalls = 0;

  const deps: DeleteDeps = {
    findVisible: async () => current ? { ...current } : null,
    markDeleting: async (id, status, attempts, attemptId, code) => {
      markCalls += 1;
      if (
        !current ||
        current.id !== id ||
        current.status !== status ||
        current.attempts !== attempts ||
        current.attemptId !== attemptId
      ) return false;

      current = {
        ...current,
        status: 'error',
        errorCode: code,
        updatedAt: new Date(nowMs).toISOString()
      };
      return true;
    },
    removeObject: async () => {
      removeCalls += 1;
      return { ok: true };
    },
    deleteRow: async () => {
      rowCalls += 1;
      current = null;
      return { ok: true };
    },
    now: () => nowMs
  };

  return {
    deps,
    advance(ms: number) { nowMs += ms; },
    get current() { return current; },
    get markCalls() { return markCalls; },
    get removeCalls() { return removeCalls; },
    get rowCalls() { return rowCalls; }
  };
}

test('borra un documento completado: marca, elimina el objeto y después la fila', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.deepEqual(calls, [
    `mark:completed:1:${DELETE_PENDING}`,
    `remove:${doc.storagePath}`,
    `delete:${doc.id}`
  ]);
});

test('documento inexistente es idempotente', async () => {
  const { deps, calls } = makeDeleteDeps(null);
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'not_found');
  assert.deepEqual(calls, []);
});

test('un documento en procesamiento deja una tumba y no borra de inmediato', async () => {
  const doc = makeDoc({ status: 'processing', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.equal(outcome.status === 'pending' ? outcome.retryAfter : 0, DELETE_GRACE_MS / 1000);
  assert.deepEqual(calls, [`mark:processing:1:${DELETE_PENDING}`]);
});

test('una fila processing sin token conserva la espera de la tumba', async () => {
  const doc = makeDoc({ status: 'processing', attempts: 1, attemptId: '' });
  let seen: string | null = null;
  const { deps } = makeDeleteDeps(doc, {
    markDeleting: async (id, status, attempts, attemptId) => {
      seen = attemptId;
      return true;
    }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(seen, '');
  assert.equal(outcome.status, 'pending');
  assert.equal(outcome.status === 'pending' ? outcome.retryAfter : 0, DELETE_GRACE_MS / 1000);
});

test('un token distinto no permite marcar la tumba', async () => {
  const doc = makeDoc({ status: 'processing', attempts: 1, attemptId: 'token-vigente' });
  let seen = '';
  const { deps } = makeDeleteDeps(doc, {
    markDeleting: async (id, status, attempts, attemptId) => {
      seen = attemptId;
      return false;
    }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(seen, 'token-vigente');
  assert.equal(outcome.status, 'conflict');
});

test('una tumba de worker reciente sigue pendiente y no toca Storage', async () => {
  const updatedAt = new Date(Date.now() - 60 * 1000).toISOString();
  const doc = makeDoc({
    status: 'error',
    attempts: 1,
    errorCode: DELETE_PENDING,
    updatedAt
  });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.ok(outcome.status === 'pending' && outcome.retryAfter > 0);
  assert.ok(outcome.status === 'pending' && outcome.retryAfter < DELETE_GRACE_MS / 1000);
  assert.deepEqual(calls, []);
});

test('tras la gracia de worker se purga la tumba sin volver a marcarla', async () => {
  const updatedAt = new Date(Date.now() - DELETE_GRACE_MS - 60 * 1000).toISOString();
  const doc = makeDoc({
    status: 'error',
    attempts: 1,
    errorCode: DELETE_PENDING,
    updatedAt
  });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.deepEqual(calls, [
    `remove:${doc.storagePath}`,
    `delete:${doc.id}`
  ]);
});

test('si Storage falla no se borra la fila', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc, {
    removeObject: async (path) => {
      calls.push(`remove:${path}`);
      return { ok: false };
    }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'storage_error');
  assert.deepEqual(calls, [
    `mark:completed:1:${DELETE_PENDING}`,
    `remove:${doc.storagePath}`
  ]);
});

test('si Storage lanza una excepción se conserva la fila', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const { deps } = makeDeleteDeps(doc, {
    removeObject: async () => { throw new Error('red'); }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'storage_error');
});

test('si PostgreSQL lanza una excepción se informa db_error', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const { deps } = makeDeleteDeps(doc, {
    deleteRow: async () => { throw new Error('red'); }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'db_error');
});

test('si la marca lanza una excepción no se toca Storage ni la fila', async () => {
  const doc = makeDoc({ status: 'processing', attempts: 1 });
  const calls: string[] = [];
  const { deps } = makeDeleteDeps(doc, {
    markDeleting: async () => { throw new Error('red'); },
    removeObject: async () => {
      calls.push('remove');
      return { ok: true };
    },
    deleteRow: async () => {
      calls.push('delete');
      return { ok: true };
    }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'db_error');
  assert.deepEqual(calls, []);
});

test('si el objeto ya no existe se continúa con la fila', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const { deps } = makeDeleteDeps(doc, {
    removeObject: async () => ({ ok: true, notFound: true })
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'deleted');
});

test('si falla el borrado de la fila se informa db_error', async () => {
  const doc = makeDoc({ status: 'error', attempts: 1 });
  const { deps } = makeDeleteDeps(doc, {
    deleteRow: async () => ({ ok: false })
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'db_error');
});

test('tras borrar el objeto, un fallo de fila se puede reintentar', async () => {
  let nowMs = Date.now();
  let current: DeletableDocument | null = makeDoc({
    status: 'completed',
    attempts: 1
  });
  let removeCalls = 0;
  let rowCalls = 0;

  const deps: DeleteDeps = {
    findVisible: async () => current ? { ...current } : null,
    markDeleting: async (id, status, attempts, attemptId, code) => {
      if (
        !current ||
        current.id !== id ||
        current.status !== status ||
        current.attempts !== attempts ||
        current.attemptId !== attemptId
      ) return false;

      current = {
        ...current,
        status: 'error',
        errorCode: code,
        updatedAt: new Date(nowMs).toISOString()
      };
      return true;
    },
    removeObject: async () => {
      removeCalls += 1;
      return removeCalls === 1 ? { ok: true } : { ok: true, notFound: true };
    },
    deleteRow: async () => {
      rowCalls += 1;
      if (rowCalls === 1) return { ok: false };
      current = null;
      return { ok: true };
    },
    now: () => nowMs
  };

  const first = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(first.status, 'db_error');
  assert.equal(current && current.errorCode, DELETE_PENDING);

  nowMs += DELETE_GRACE_MS + 1000;
  const second = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(second.status, 'deleted');
  assert.equal(current, null);
  assert.equal(removeCalls, 2);
  assert.equal(rowCalls, 2);
});

test('si falla la marca condicional no se toca Storage ni la fila', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const calls: string[] = [];
  const { deps } = makeDeleteDeps(doc, {
    markDeleting: async () => false,
    removeObject: async () => {
      calls.push('remove');
      return { ok: true };
    },
    deleteRow: async () => {
      calls.push('delete');
      return { ok: true };
    }
  });

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.deepEqual(calls, []);
});

test('un pending espera la caducidad de la URL, no solo la gracia de worker', async () => {
  const t0 = Date.parse('2026-01-01T00:00:00.000Z');
  const doc = makeDoc({
    status: 'pending',
    attempts: 0,
    createdAt: new Date(t0).toISOString(),
    updatedAt: new Date(t0).toISOString()
  });
  const store = makeMutableDeps(doc, t0);

  const first = await deleteCvDocument(doc.id, store.deps);
  assert.equal(first.status, 'pending');
  assert.equal(store.current && store.current.errorCode, DELETE_PENDING_UPLOAD);
  assert.equal(
    first.status === 'pending' ? first.retryAfter : 0,
    SIGNED_UPLOAD_SECONDS + UPLOAD_URL_ISSUE_MARGIN_MS / 1000
  );
  assert.equal(store.markCalls, 1);
  assert.equal(store.removeCalls, 0);
  assert.equal(store.rowCalls, 0);

  store.advance(DELETE_GRACE_MS + 60 * 1000);
  const second = await deleteCvDocument(doc.id, store.deps);
  assert.equal(second.status, 'pending');
  assert.equal(store.markCalls, 1);
  assert.equal(store.removeCalls, 0);
  assert.equal(store.rowCalls, 0);
});

test('una subida completada antes de caducar la URL se borra en la purga posterior', async () => {
  const t0 = Date.parse('2026-01-01T00:00:00.000Z');
  const doc = makeDoc({
    status: 'pending',
    attempts: 0,
    createdAt: new Date(t0).toISOString(),
    updatedAt: new Date(t0).toISOString()
  });
  const store = makeMutableDeps(doc, t0);

  const first = await deleteCvDocument(doc.id, store.deps);
  assert.equal(first.status, 'pending');

  // El cliente termina la subida pasado el plazo de worker pero antes de que
  // caduque el token. El objeto existe; la tumba sigue pendiente.
  store.advance(DELETE_GRACE_MS + 60 * 1000);
  const second = await deleteCvDocument(doc.id, store.deps);
  assert.equal(second.status, 'pending');
  assert.equal(store.markCalls, 1);
  assert.equal(store.removeCalls, 0);

  // Agotado SIGNED_UPLOAD_SECONDS + margen, la URL ya no puede recrear nada.
  store.advance(SIGNED_UPLOAD_SECONDS * 1000 + UPLOAD_URL_ISSUE_MARGIN_MS);
  const third = await deleteCvDocument(doc.id, store.deps);
  assert.equal(third.status, 'deleted');
  assert.equal(store.markCalls, 1);
  assert.equal(store.removeCalls, 1);
  assert.equal(store.rowCalls, 1);
  assert.equal(store.current, null);
});

test('un pending creado hace más de dos horas se purga en la misma llamada', async () => {
  const old = new Date(
    Date.now() - SIGNED_UPLOAD_SECONDS * 1000 - UPLOAD_URL_ISSUE_MARGIN_MS - 60 * 1000
  ).toISOString();
  const doc = makeDoc({
    status: 'pending',
    attempts: 0,
    // `updated_at` es reciente, pero la URL se emitió tras `created_at`.
    // La decisión debe basarse en `created_at`, no en `updated_at`.
    createdAt: old,
    updatedAt: new Date().toISOString()
  });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.deepEqual(calls, [
    `mark:pending:0:${DELETE_PENDING_UPLOAD}`,
    `remove:${doc.storagePath}`,
    `delete:${doc.id}`
  ]);
});

test('processing mantiene la gracia de worker y no espera la URL de subida', async () => {
  const t0 = Date.parse('2026-01-01T00:00:00.000Z');
  const doc = makeDoc({
    status: 'processing',
    attempts: 1,
    createdAt: new Date(t0).toISOString(),
    updatedAt: new Date(t0).toISOString()
  });
  const store = makeMutableDeps(doc, t0);

  const first = await deleteCvDocument(doc.id, store.deps);
  assert.equal(first.status, 'pending');
  assert.equal(store.current && store.current.errorCode, DELETE_PENDING);
  assert.equal(store.markCalls, 1);

  store.advance(DELETE_GRACE_MS - 1000);
  const second = await deleteCvDocument(doc.id, store.deps);
  assert.equal(second.status, 'pending');
  assert.equal(store.markCalls, 1);
  assert.equal(store.removeCalls, 0);

  store.advance(2000);
  const third = await deleteCvDocument(doc.id, store.deps);
  assert.equal(third.status, 'deleted');
  assert.equal(store.markCalls, 1);
  assert.equal(store.removeCalls, 1);
  assert.equal(store.rowCalls, 1);
});

test('un estado desconocido espera la caducidad de la URL por seguridad', async () => {
  const doc = makeDoc({ status: 'unknown', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.deepEqual(calls, [`mark:unknown:1:${DELETE_PENDING_UPLOAD}`]);
});

test('descarga: firma 60 segundos con la ruta de PostgreSQL', async () => {
  const calls: Array<{ path: string; expiresIn: number }> = [];
  const doc = makeDoc();
  const deps: DownloadDeps = {
    findVisible: async () => ({ id: doc.id, storagePath: doc.storagePath }),
    sign: async (path, expiresIn) => {
      calls.push({ path, expiresIn });
      return 'https://example.test/firmada';
    }
  };

  const outcome = await createCvDownload(doc.id, deps);
  assert.equal(outcome.status, 'ok');
  assert.equal(outcome.status === 'ok' ? outcome.expiresIn : 0, 60);
  assert.deepEqual(calls, [{ path: doc.storagePath, expiresIn: 60 }]);
});

test('descarga: una tumba de eliminación no firma URL', async () => {
  for (const errorCode of [DELETE_PENDING, DELETE_PENDING_UPLOAD]) {
    let signed = false;
    const doc = makeDoc({ status: 'error', errorCode });
    const deps: DownloadDeps = {
      findVisible: async () => ({
        id: doc.id,
        storagePath: doc.storagePath,
        errorCode: doc.errorCode
      }),
      sign: async () => {
        signed = true;
        return 'https://example.test/no-deberia-firmarse';
      }
    };

    const outcome = await createCvDownload(doc.id, deps);
    assert.equal(outcome.status, 'not_found');
    assert.equal(signed, false);
  }
});

test('descarga: documento inexistente', async () => {
  const deps: DownloadDeps = {
    findVisible: async () => null,
    sign: async () => 'no-deberia-usarse'
  };
  const outcome = await createCvDownload(makeDoc().id, deps);
  assert.equal(outcome.status, 'not_found');
});

test('descarga: fallo al firmar no devuelve URL', async () => {
  const deps: DownloadDeps = {
    findVisible: async () => makeDoc({ status: 'error' }),
    sign: async () => { throw new Error('storage'); }
  };
  const outcome = await createCvDownload(makeDoc().id, deps);
  assert.equal(outcome.status, 'sign_error');
});
