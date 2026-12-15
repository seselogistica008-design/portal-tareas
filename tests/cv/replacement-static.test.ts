import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  'supabase/migrations/20261215045608_add_cv_replacement.sql',
  'utf8'
);
const schema = readFileSync('supabase/schema.sql', 'utf8');
const cloud = readFileSync('assets/cloud.js', 'utf8');
const core = readFileSync('assets/cv-core.js', 'utf8');
const app = readFileSync('assets/app.js', 'utf8');
const data = readFileSync('supabase/functions/_shared/cv/data.ts', 'utf8');
const validation = readFileSync('supabase/functions/_shared/cv/validation.ts', 'utf8');
const processSource = readFileSync('supabase/functions/_shared/cv/process.ts', 'utf8');
const createFn = readFileSync('supabase/functions/cv-create/index.ts', 'utf8');
const processFn = readFileSync('supabase/functions/cv-process/index.ts', 'utf8');
const sw = readFileSync('sw.js', 'utf8');

test('reemplazo: migración aditiva con puntero vigente, reemplazo activo único y protección del anterior', () => {
  assert.match(migration, /add column if not exists current_document_id uuid/);
  assert.match(migration, /add column if not exists replaces_document_id uuid/);
  assert.match(migration, /foreign key \(current_document_id\) references public\.cv_documents\(id\)[\s\S]*on delete set null/);
  assert.match(migration, /foreign key \(replaces_document_id\) references public\.cv_documents\(id\)[\s\S]*on delete set null/);
  assert.match(migration, /create unique index if not exists cv_documents_active_replacement_idx[\s\S]*status in \('pending', 'processing'\)/);
  assert.match(migration, /create or replace function public\.prepare_cv_replacement/);
  assert.match(migration, /create or replace function public\.promote_cv_replacement/);
  assert.match(migration, /create or replace function public\.prevent_cv_replacement_target_change/);
  assert.match(migration, /create trigger cv_documents_protect_replacement_target[\s\S]*before update or delete on public\.cv_documents/);
  assert.match(migration, /for update;/);
  assert.match(migration, /create unique index if not exists cv_documents_active_replacement_idx/);
  // La limpieza no crea tablas nuevas ni toca el análisis o los ajustes del perfil.
  assert.doesNotMatch(migration, /create table/i);
  assert.doesNotMatch(migration, /update\s+public\.cv_documents\s+set\s+analysis_profile/i);
  assert.doesNotMatch(migration, /update\s+public\.hr_candidates\s+set\s+profile_overrides/i);
  assert.doesNotMatch(migration, /delete\s+from\s+public\.cv_documents/i);
});

test('reemplazo: RPCs solo para service_role y sin permisos nuevos para el navegador', () => {
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /revoke all on function public\.prepare_cv_replacement\([^)]*\) from anon/);
  assert.match(migration, /revoke all on function public\.prepare_cv_replacement\([^)]*\) from authenticated/);
  assert.match(migration, /grant execute on function public\.prepare_cv_replacement\([^)]*\) to service_role/);
  assert.match(migration, /revoke all on function public\.promote_cv_replacement\(uuid\) from authenticated/);
  assert.match(migration, /grant execute on function public\.promote_cv_replacement\(uuid\) to service_role/);
  assert.doesNotMatch(migration, /grant execute on function public\.prepare_cv_replacement[^;]*to (anon|authenticated)/);
  assert.doesNotMatch(migration, /grant execute on function public\.promote_cv_replacement[^;]*to (anon|authenticated)/);
  assert.match(schema, /create unique index if not exists cv_documents_active_replacement_idx/);
  assert.match(schema, /create or replace function public\.prepare_cv_replacement/);
  assert.match(schema, /create or replace function public\.promote_cv_replacement/);
  assert.match(schema, /create trigger cv_documents_protect_replacement_target/);
  assert.match(schema, /grant execute on function public\.prepare_cv_replacement\([^)]*\) to service_role/);
  assert.match(schema, /grant execute on function public\.promote_cv_replacement\(uuid\) to service_role/);
  assert.doesNotMatch(schema, /grant\s+(insert|update|delete|all)[^;]*on public\.cv_documents to authenticated/i);
});

test('reemplazo: cv-create registra el pending en el mismo candidato y no crea otra ficha', () => {
  assert.match(createFn, /validateReplacementRequest/);
  assert.match(createFn, /buildReplacementDraft/);
  assert.match(createFn, /const upload = await createUploadUrl\(env, draft\.storage_path\)/);
  assert.match(createFn, /insertReplacementDocument\(env, replacement\.oldDocumentId, draft\)/);
  assert.match(createFn, /replacement: true/);
  assert.doesNotMatch(createFn, /from\('hr_candidates'\)/);
  assert.match(validation, /function validateReplacementRequest/);
  assert.match(validation, /function buildReplacementDraft/);
  assert.match(validation, /files\.length !== 1/);
  assert.match(data, /rpc\('prepare_cv_replacement'/);
  assert.match(data, /rpc\('promote_cv_replacement'/);
  assert.match(data, /insertReplacementDocument/);
  assert.match(data, /replacement_unavailable/);
  assert.match(data, /replacement_conflict/);
});

test('reemplazo: activa tras validar bytes, limpia el anterior y tolera limpieza pendiente', () => {
  const activationIndex = processSource.indexOf('if (doc.replacesDocumentId)');
  const authorizeIndex = processSource.indexOf('let authorized = false;');
  assert.ok(activationIndex > 0 && authorizeIndex > activationIndex);
  assert.match(processSource, /activateReplacement/);
  assert.match(processSource, /throw new AiError\('replacement_conflict'\)/);
  assert.match(processSource, /throw new AiError\('replacement_unavailable'\)/);
  assert.match(processSource, /throw new AiError\('replacement_failed'\)/);
  assert.match(processSource, /cleanup: activation\.cleanup/);
  assert.match(processSource, /return \{ status: 'error', code, attempts: nextAttempts, replacement \}/);
  assert.match(processFn, /activateCvReplacement\(env, id\)/);
  assert.match(processFn, /if \(outcome\.replacement\) response\.replacement = outcome\.replacement/);
  assert.match(data, /removeObject\(env, storagePath\)/);
  assert.match(data, /deleteDocumentRow\(env, oldDocumentId\)/);
  assert.match(data, /cleanup: rowDeleted \? 'deleted' : 'pending'/);
  assert.match(data, /replacedDocumentId: null, cleanup: 'deleted'/);
});

test('reemplazo: UI solo admin, acción explícita y aviso honesto de limpieza pendiente', () => {
  assert.match(core, /function hasActiveCvReplacement/);
  assert.match(core, /function canReplaceCv/);
  assert.match(core, /function cvDocumentLabel/);
  assert.match(core, /Archivo anterior pendiente de eliminación/);
  assert.match(core, /Reemplazo pendiente/);
  assert.match(cloud, /function createCvReplacement/);
  assert.match(cloud, /createCvReplacement: createCvReplacement/);
  assert.match(cloud, /row\.replaces_document_id/);
  assert.match(cloud, /candidate\.current_document_id/);
  assert.match(cloud, /isCurrent:/);
  assert.match(cloud, /replacement\.cleanup === 'pending'/);
  assert.match(app, /data-action="cv-replace"/);
  assert.match(app, /data-form="cv-replace"/);
  assert.match(app, /function openCvReplaceModal/);
  assert.match(app, /function handleCvReplaceForm/);
  assert.match(app, /DB\.createCvReplacement/);
  assert.match(app, /DB\.deleteCvDocument\(created\.id\)/);
  assert.match(app, /CV reemplazado correctamente\. El archivo anterior se eliminó\./);
  assert.match(app, /no se pudo eliminar el archivo anterior/);
  assert.match(app, /doc\.status === 'completed' && doc\.isCurrent === true/);
  assert.match(app, /CvCore\.cvDocumentLabel\(doc\)/);
  assert.doesNotMatch(app, /from\('cv_documents'\)/);
  assert.match(sw, /CACHE_VERSION = 'portal-tareas-v84'/);
});
