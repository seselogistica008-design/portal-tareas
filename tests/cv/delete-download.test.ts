import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deleteCvDocument } from '../../supabase/functions/_shared/cv/delete.ts';
import type { DeleteDeps, DeletableDocument } from '../../supabase/functions/_shared/cv/delete.ts';
import { DELETE_GRACE_MS } from '../../supabase/functions/_shared/cv/constants.ts';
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
    markDeleting: async (id, status, attempts) => {
      calls.push(`mark:${status}:${attempts}`);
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

test('borra un documento completado: marca, elimina el objeto y después la fila', async () => {
  const doc = makeDoc({ status: 'completed', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.deepEqual(calls, [
    'mark:completed:1',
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
  assert.deepEqual(calls, ['mark:processing:1']);
});

test('una tumba reciente sigue pendiente y no toca Storage', async () => {
  const updatedAt = new Date(Date.now() - 60 * 1000).toISOString();
  const doc = makeDoc({
    status: 'error',
    attempts: 1,
    errorCode: 'delete_pending',
    updatedAt
  });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.ok(outcome.status === 'pending' && outcome.retryAfter > 0);
  assert.ok(outcome.status === 'pending' && outcome.retryAfter < DELETE_GRACE_MS / 1000);
  assert.deepEqual(calls, []);
});

test('tras el plazo de gracia se purga la tumba sin volver a marcarla', async () => {
  const updatedAt = new Date(Date.now() - DELETE_GRACE_MS - 60 * 1000).toISOString();
  const doc = makeDoc({
    status: 'error',
    attempts: 1,
    errorCode: 'delete_pending',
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
    'mark:completed:1',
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
    markDeleting: async (id, status, attempts) => {
      if (
        !current ||
        current.id !== id ||
        current.status !== status ||
        current.attempts !== attempts
      ) return false;

      current = {
        ...current,
        status: 'error',
        errorCode: 'delete_pending',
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
  assert.equal(current && current.errorCode, 'delete_pending');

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

test('un pendiente sin intentos espera la gracia por si la subida sigue en curso', async () => {
  const doc = makeDoc({ status: 'pending', attempts: 0 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.deepEqual(calls, ['mark:pending:0']);
});

test('un pendiente con intentos se trata como worker vivo', async () => {
  const doc = makeDoc({ status: 'pending', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.deepEqual(calls, ['mark:pending:1']);
});

test('un estado desconocido espera la gracia en lugar de purgar', async () => {
  const doc = makeDoc({ status: 'unknown', attempts: 1 });
  const { deps, calls } = makeDeleteDeps(doc);

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'pending');
  assert.deepEqual(calls, ['mark:unknown:1']);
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
  let signed = false;
  const doc = makeDoc({ status: 'error', errorCode: 'delete_pending' });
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
