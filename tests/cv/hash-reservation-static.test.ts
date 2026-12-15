import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  'supabase/migrations/20261214150000_add_cv_hash_reservations.sql',
  'utf8'
);
const schema = readFileSync('supabase/schema.sql', 'utf8');
const data = readFileSync('supabase/functions/_shared/cv/data.ts', 'utf8');
const processSource = readFileSync('supabase/functions/_shared/cv/process.ts', 'utf8');
const processFn = readFileSync('supabase/functions/cv-process/index.ts', 'utf8');
const sqlTest = readFileSync('tests/sql/79_cv_hash_reservation.sql', 'utf8');
const core = readFileSync('assets/cv-core.js', 'utf8');
const sw = readFileSync('sw.js', 'utf8');

test('reserva hash: tabla independiente con PK, propietario, intento, estado y expiración', () => {
  assert.match(migration, /create table if not exists public\.cv_hash_reservations/);
  assert.match(migration, /file_sha256 text primary key/);
  assert.match(migration, /document_id uuid not null references public\.cv_documents\(id\) on delete cascade/);
  assert.match(migration, /attempt_id uuid not null/);
  assert.match(migration, /state in \('processing', 'completed'\)/);
  assert.match(migration, /expires_at is not null/);
  assert.match(migration, /state = 'completed' and expires_at is null/);
  assert.match(migration, /create index if not exists cv_hash_reservations_document_idx/);
  assert.match(migration, /alter table public\.cv_hash_reservations enable row level security/);
  assert.doesNotMatch(migration, /create unique index[^;]*cv_documents[^;]*file_sha256/i);
  assert.match(schema, /create table if not exists public\.cv_hash_reservations/);
  assert.match(schema, /create or replace function public\.acquire_cv_hash_reservation/);
});

test('reserva hash: RPC atómica solo para service_role y sin escritura directa del navegador', () => {
  assert.match(migration, /create or replace function public\.acquire_cv_hash_reservation/);
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /for update;/);
  assert.match(migration, /exception when unique_violation then/);
  assert.match(migration, /'status', 'acquired'/);
  assert.match(migration, /'status', 'duplicate'/);
  assert.match(migration, /'status', 'lease_lost'/);
  assert.match(migration, /interval '15 minutes'/);
  assert.match(migration, /revoke all on public\.cv_hash_reservations from public/);
  assert.match(migration, /revoke all on public\.cv_hash_reservations from anon/);
  assert.match(migration, /revoke all on public\.cv_hash_reservations from authenticated/);
  assert.match(migration, /revoke all on function public\.acquire_cv_hash_reservation\(uuid, uuid, text\) from anon/);
  assert.match(migration, /revoke all on function public\.acquire_cv_hash_reservation\(uuid, uuid, text\) from authenticated/);
  assert.match(migration, /grant execute on function public\.acquire_cv_hash_reservation\(uuid, uuid, text\) to service_role/);
  assert.doesNotMatch(migration, /grant\s+(all|select|insert|update|delete)[^;]*on public\.cv_hash_reservations to (anon|authenticated)/i);
  assert.doesNotMatch(migration, /grant execute on function public\.acquire_cv_hash_reservation[^;]*to (anon|authenticated)/);
});

test('reserva hash: solo sustituye si el propietario no está vigente según documento e intento', () => {
  assert.match(migration, /v_owner\.status = 'processing'/);
  assert.match(migration, /v_owner\.error_code is null/);
  assert.match(migration, /v_owner\.attempt_id = v_res\.attempt_id/);
  assert.match(migration, /v_owner\.updated_at is not null/);
  assert.match(migration, /now\(\) - v_owner\.updated_at <= interval '15 minutes'/);
  assert.match(migration, /La expiración de expires_at por sí sola NO permite robar/);
  assert.doesNotMatch(migration, /if v_res\.expires_at > now\(\) then/);
  assert.match(schema, /now\(\) - v_owner\.updated_at <= interval '15 minutes'/);
  assert.doesNotMatch(schema, /if v_res\.expires_at > now\(\) then/);
});

test('reserva hash: autorización atómica valida documento y reserva en una RPC security definer', () => {
  const authFunction = migration.slice(
    migration.indexOf('create or replace function public.authorize_cv_ai_processing'),
    migration.indexOf('alter table public.cv_hash_reservations enable row level security')
  );
  assert.ok(authFunction.length > 0);
  assert.match(migration, /create or replace function public\.authorize_cv_ai_processing\(/);
  assert.match(authFunction, /returns boolean/);
  assert.match(authFunction, /security definer/);
  assert.match(authFunction, /set search_path = ''/);
  assert.match(authFunction, /from public\.cv_documents d[\s\S]*for update/);
  assert.match(authFunction, /from public\.cv_hash_reservations r[\s\S]*for update/);
  assert.match(authFunction, /v_doc\.status <> 'processing'/);
  assert.match(authFunction, /v_doc\.error_code is not null/);
  assert.match(authFunction, /v_doc\.attempt_id is distinct from p_attempt_id/);
  assert.match(authFunction, /v_res\.file_sha256 is distinct from p_file_sha256/);
  assert.match(authFunction, /v_res\.state <> 'processing'/);
  assert.match(authFunction, /v_res\.document_id is distinct from p_document_id/);
  assert.match(authFunction, /v_res\.attempt_id is distinct from p_attempt_id/);
  assert.match(authFunction, /update public\.cv_documents d[\s\S]*set status = 'processing'/);
  assert.match(authFunction, /update public\.cv_hash_reservations r[\s\S]*set expires_at = now\(\) \+ interval '15 minutes'/);
  assert.match(migration, /revoke all on function public\.authorize_cv_ai_processing\(uuid, uuid, text\) from public/);
  assert.match(migration, /revoke all on function public\.authorize_cv_ai_processing\(uuid, uuid, text\) from anon/);
  assert.match(migration, /revoke all on function public\.authorize_cv_ai_processing\(uuid, uuid, text\) from authenticated/);
  assert.match(migration, /grant execute on function public\.authorize_cv_ai_processing\(uuid, uuid, text\) to service_role/);
  assert.doesNotMatch(migration, /grant execute on function public\.authorize_cv_ai_processing[^;]*to (anon|authenticated)/);
  assert.match(schema, /create or replace function public\.authorize_cv_ai_processing/);
  assert.match(schema, /alter table public\.cv_hash_reservations enable row level security/);
  assert.match(schema, /grant execute on function public\.authorize_cv_ai_processing\(uuid, uuid, text\) to service_role/);
});

test('reserva hash: trigger finaliza o libera según intento y documento', () => {
  assert.match(migration, /create or replace function public\.sync_cv_document_hash_reservation/);
  assert.match(migration, /r\.attempt_id = new\.attempt_id/);
  assert.match(migration, /r\.document_id = new\.id/);
  assert.match(migration, /r\.expires_at > now\(\)/);
  assert.match(migration, /r\.attempt_id = old\.attempt_id/);
  assert.match(migration, /old\.status = 'completed' and new\.status <> 'completed'/);
  assert.match(migration, /create trigger cv_documents_sync_hash_reservation[\s\S]*before update on public\.cv_documents/);
  assert.match(schema, /create trigger cv_documents_sync_hash_reservation/);
});

test('reserva hash: cv-process adquiere antes de extraer y nunca llama a IA en duplicado', () => {
  assert.match(processSource, /acquireHashReservation\(/);
  assert.match(processSource, /if \(reservation\.status === 'duplicate'\) throw new AiError\('duplicate_file'\)/);
  assert.match(processSource, /if \(reservation\.status === 'lease_lost'\)/);
  assert.match(processSource, /if \(reservation\.status !== 'acquired'\) throw new AiError\('internal'\)/);
  assert.doesNotMatch(processSource, /findCompletedHash/);
  const reserveIndex = processSource.indexOf('deps.acquireHashReservation');
  const extractIndex = processSource.indexOf('deps.extractDocument');
  const analyzeIndex = processSource.indexOf('deps.analyzeDocument');
  assert.ok(reserveIndex > 0 && extractIndex > reserveIndex && analyzeIndex > extractIndex);
  assert.match(processFn, /acquireCvHashReservation/);
  assert.match(processFn, /acquireHashReservation: \(id, attemptId, hash\)/);
  assert.doesNotMatch(processFn, /findCompletedHash/);
  assert.match(data, /rpc\('acquire_cv_hash_reservation'/);
  assert.match(data, /acquireCvHashReservation/);
  assert.doesNotMatch(data, /findCompletedHash/);
  assert.match(core, /Este archivo ya fue procesado o se está procesando/);
  assert.match(sw, /CACHE_VERSION = 'portal-tareas-v84'/);
});

test('reserva hash: cv-process pasa el SHA-256 a la autorización previa a la IA', () => {
  assert.match(processSource, /authorizeAi\(id: string, attemptId: string, sha256: string\): Promise<boolean>/);
  assert.match(processSource, /deps\.authorizeAi\(doc\.id, attemptId, sha256\)/);
  const authIndex = processSource.indexOf('deps.authorizeAi(doc.id, attemptId, sha256)');
  const analyzeIndex = processSource.indexOf('deps.analyzeDocument(document)');
  assert.ok(authIndex > 0 && analyzeIndex > authIndex);
  const dataAuth = data.slice(
    data.indexOf('export async function authorizeAi'),
    data.indexOf('/** Marca la tumba')
  );
  assert.match(dataAuth, /rpc\('authorize_cv_ai_processing'/);
  assert.match(dataAuth, /p_document_id: documentId/);
  assert.match(dataAuth, /p_attempt_id: attemptId/);
  assert.match(dataAuth, /p_file_sha256: fileSha256/);
  assert.doesNotMatch(dataAuth, /\.from\('cv_documents'\)/);
  assert.match(processFn, /authorizeAi: \(id, attemptId, hash\) => authorizeAi\(env, id, attemptId, hash\)/);
});

test('reserva hash: SQL cubre autorización A-D y carrera transaccional con dblink', () => {
  assert.match(sqlTest, /public\.authorize_cv_ai_processing/);
  assert.match(sqlTest, /CVHASH-07/);
  assert.match(sqlTest, /CVHASH-08/);
  assert.match(sqlTest, /query ilike '%authorize_cv_ai_processing%'/);
  assert.match(sqlTest, /wait_event_type = 'Lock'/);
});
