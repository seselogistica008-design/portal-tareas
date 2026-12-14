import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  'supabase/migrations/20261214100000_add_cv_candidates_profiles.sql',
  'utf8'
);
const schema = readFileSync('supabase/schema.sql', 'utf8');
const cloud = readFileSync('assets/cloud.js', 'utf8');
const core = readFileSync('assets/cv-core.js', 'utf8');
const app = readFileSync('assets/app.js', 'utf8');
const data = readFileSync('supabase/functions/_shared/cv/data.ts', 'utf8');
const processSource = readFileSync('supabase/functions/_shared/cv/process.ts', 'utf8');
const createFn = readFileSync('supabase/functions/cv-create/index.ts', 'utf8');
const processFn = readFileSync('supabase/functions/cv-process/index.ts', 'utf8');
const deleteFn = readFileSync('supabase/functions/cv-delete/index.ts', 'utf8');
const downloadFn = readFileSync('supabase/functions/cv-download/index.ts', 'utf8');

test('migración 4A: candidatos, perfil, hash y auditoría aditiva', () => {
  assert.match(migration, /create table if not exists public\.hr_candidates/);
  assert.match(migration, /profile_overrides jsonb not null default '\{\}'::jsonb/);
  assert.match(migration, /create table if not exists public\.hr_candidate_changes/);
  assert.match(migration, /add column if not exists candidate_id uuid/);
  assert.match(migration, /add column if not exists file_sha256 text/);
  assert.match(migration, /add column if not exists analysis_profile jsonb/);
  assert.match(migration, /foreign key \(candidate_id\) references public\.hr_candidates/);
  assert.match(migration, /file_sha256 ~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(migration, /cv-profile-v2/);
  assert.match(migration, /for doc in[\s\S]*where candidate_id is null/);
  assert.match(migration, /set candidate_id = new_candidate_id/);
  assert.doesNotMatch(migration, /drop column/i);
  assert.doesNotMatch(migration, /update\s+public\.cv_documents\s+set\s+analysis_result/i);
});

test('migración 4A: separación viewer/admin y RLS sin escrituras de auditoría', () => {
  assert.match(migration, /create or replace function public\.is_cv_hr_viewer/);
  assert.match(migration, /create or replace function public\.is_cv_hr_admin/);
  assert.match(migration, /p\.role = 'admin'/);
  assert.match(migration, /create policy "hr_candidates_select_hr"/);
  assert.match(migration, /create policy "hr_candidates_update_admin"/);
  assert.match(migration, /create policy "hr_candidate_changes_select_hr"/);
  assert.match(migration, /grant update \(profile_overrides\) on public\.hr_candidates to authenticated/);
  assert.match(migration, /revoke all on public\.hr_candidate_changes from authenticated/);
  assert.doesNotMatch(migration, /create policy "hr_candidate_changes_(insert|update|delete)/i);
  assert.match(migration, /using \(public\.is_cv_hr_viewer\(\)\)/);
});

test('schema.sql refleja el contrato 4A', () => {
  assert.match(schema, /create table if not exists public\.hr_candidates/);
  assert.match(schema, /create table if not exists public\.hr_candidate_changes/);
  assert.match(schema, /candidate_id uuid references public\.hr_candidates/);
  assert.match(schema, /file_sha256 text/);
  assert.match(schema, /analysis_profile jsonb/);
  assert.match(schema, /create or replace function public\.is_cv_hr_viewer/);
  assert.match(schema, /create or replace function public\.is_cv_hr_admin/);
  assert.match(schema, /grant update \(profile_overrides\) on public\.hr_candidates to authenticated/);
});

test('Edge Functions exigen admin para escribir y viewer para descargar', () => {
  assert.match(createFn, /requireCvHrAdmin/);
  assert.match(processFn, /requireCvHrAdmin/);
  assert.match(deleteFn, /requireCvHrAdmin/);
  assert.match(downloadFn, /requireCvHrViewer/);
  assert.doesNotMatch(createFn, /requireCvHr\(/);
  assert.doesNotMatch(processFn, /requireCvHr\(/);
  assert.doesNotMatch(deleteFn, /requireCvHr\(/);
  assert.doesNotMatch(downloadFn, /requireCvHr\(/);
});

test('cv-process calcula SHA-256, evita IA en duplicados y persiste perfil', () => {
  assert.match(processFn, /sha256Hex/);
  assert.match(processFn, /findCompletedHash/);
  assert.match(processFn, /saveCompleted\(env, id, result, attemptId, promptVersion, analysis, profile, sha256\)/);
  assert.match(processSource, /sha256 = await \(deps\.sha256 \|\| sha256Hex\)\(bytes\)/);
  assert.match(processSource, /if \(duplicate\) throw new AiError\('duplicate_file'\)/);
  assert.match(processSource, /const profile = pipeline\.profile \|\| buildCvProfile\(pipeline\.result\)/);
  assert.match(processSource, /deps\.saveCompleted\([\s\S]*profile,[\s\S]*sha256/);
});

test('data.ts persiste hash/perfil y limpia la traza al reclamar', () => {
  assert.match(data, /analysis_profile: null/);
  assert.match(data, /file_sha256: null/);
  assert.match(data, /findCompletedHash/);
  assert.match(data, /file_sha256/);
  assert.match(data, /buildCompletedUpdatePayload\([\s\S]*profile,[\s\S]*fileSha256/);
});

test('cloud.js lee candidato y perfil sin exponer el hash al navegador', () => {
  assert.match(cloud, /candidate_id/);
  assert.match(cloud, /analysis_profile/);
  assert.match(cloud, /analysisProfile: analysisProfile/);
  assert.doesNotMatch(cloud, /CV_COLUMNS = '.*file_sha256/);
});

test('cv-core normaliza cv-profile-v2 y distingue admin de viewer', () => {
  assert.match(core, /PROFILE_SCHEMA_VERSION = 'cv-profile-v2'/);
  assert.match(core, /function normalizeProfile\(doc\)/);
  assert.match(core, /function canManageCv\(user\)/);
  assert.match(core, /user\.role === 'admin'/);
});

test('la ficha RH muestra el perfil y no el diagnóstico técnico', () => {
  assert.match(app, /CvCore\.canManageCv/);
  assert.match(app, /CvCore\.normalizeProfile\(doc\)/);
  assert.match(app, /cvProfileSectionsHTML/);
  assert.match(app, /cvLegacySectionsHTML/);
  assert.doesNotMatch(app, /\+\s*cvAnalysisHTML\(doc, analysis\)/);
  assert.match(app, /canManage[\s\S]*cv-delete/);
});
