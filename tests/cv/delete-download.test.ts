import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deleteCvDocument } from '../../supabase/functions/_shared/cv/delete.ts';
import type { DeleteDeps } from '../../supabase/functions/_shared/cv/delete.ts';
import { createCvDownload } from '../../supabase/functions/_shared/cv/download.ts';
import type { DownloadDeps } from '../../supabase/functions/_shared/cv/download.ts';
import { makeDoc } from './helpers.ts';

test('borra el objeto y después la fila, con la ruta de PostgreSQL', async () => {
  const calls: string[] = [];
  const doc = makeDoc();
  const deps: DeleteDeps = {
    findVisible: async () => doc,
    removeObject: async (path) => {
      calls.push(`remove:${path}`);
      return { ok: true };
    },
    deleteRow: async (id) => {
      calls.push(`delete:${id}`);
      return { ok: true };
    }
  };

  const outcome = await deleteCvDocument(doc.id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.deepEqual(calls, [
    `remove:${doc.storagePath}`,
    `delete:${doc.id}`
  ]);
});

test('documento inexistente es idempotente', async () => {
  let touched = false;
  const deps: DeleteDeps = {
    findVisible: async () => null,
    removeObject: async () => { touched = true; return { ok: true }; },
    deleteRow: async () => { touched = true; return { ok: true }; }
  };
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'not_found');
  assert.equal(touched, false);
});

test('no se borra un documento en procesamiento reciente', async () => {
  let removed = false;
  let deleted = false;
  const deps: DeleteDeps = {
    findVisible: async () => makeDoc({ status: 'processing' }),
    removeObject: async () => { removed = true; return { ok: true }; },
    deleteRow: async () => { deleted = true; return { ok: true }; }
  };
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'conflict');
  assert.equal(removed, false);
  assert.equal(deleted, false);
});

test('un procesamiento obsoleto sí se puede borrar', async () => {
  const updatedAt = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  let removed = false;
  let deleted = false;
  const deps: DeleteDeps = {
    findVisible: async () => makeDoc({ status: 'processing', updatedAt }),
    removeObject: async () => { removed = true; return { ok: true }; },
    deleteRow: async () => { deleted = true; return { ok: true }; }
  };
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.equal(removed, true);
  assert.equal(deleted, true);
});

test('si Storage falla no se borra la fila', async () => {
  let deleted = false;
  const deps: DeleteDeps = {
    findVisible: async () => makeDoc({ status: 'error' }),
    removeObject: async () => ({ ok: false }),
    deleteRow: async () => { deleted = true; return { ok: true }; }
  };
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'storage_error');
  assert.equal(deleted, false);
});

test('si el objeto ya no existe se continúa con la fila', async () => {
  let deleted = false;
  const deps: DeleteDeps = {
    findVisible: async () => makeDoc({ status: 'error' }),
    removeObject: async () => ({ ok: true, notFound: true }),
    deleteRow: async () => { deleted = true; return { ok: true }; }
  };
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'deleted');
  assert.equal(deleted, true);
});

test('si falla el borrado de la fila se informa db_error', async () => {
  const deps: DeleteDeps = {
    findVisible: async () => makeDoc({ status: 'error' }),
    removeObject: async () => ({ ok: true }),
    deleteRow: async () => ({ ok: false })
  };
  const outcome = await deleteCvDocument(makeDoc().id, deps);
  assert.equal(outcome.status, 'db_error');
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
