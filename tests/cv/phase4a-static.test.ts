import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  'supabase/migrations/20261214100000_add_cv_candidates_profiles.sql',
  'utf8'
);
const profileRpcMigration = readFileSync(
  'supabase/migrations/20261214120000_add_cv_profile_overrides_rpc.sql',
  'utf8'
);
const profileAuditMigration = readFileSync(
  'supabase/migrations/20261214130000_fix_cv_profile_audit_effective_values.sql',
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
const profileSource = readFileSync('supabase/functions/_shared/cv/analysis/profile.ts', 'utf8');
const summarySource = readFileSync('supabase/functions/_shared/cv/analysis/summary.ts', 'utf8');
const factsTypes = readFileSync('supabase/functions/_shared/cv/facts/types.ts', 'utf8');
const factsSchema = readFileSync('supabase/functions/_shared/cv/facts/schema.ts', 'utf8');
const factsPrompt = readFileSync('supabase/functions/_shared/cv/facts/prompt.ts', 'utf8');
const factsValidate = readFileSync('supabase/functions/_shared/cv/facts/validate.ts', 'utf8');
const analysisValidate = readFileSync('supabase/functions/_shared/cv/analysis/validate.ts', 'utf8');
const persistenceSource = readFileSync('supabase/functions/_shared/cv/analysis/persistence.ts', 'utf8');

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
  assert.match(schema, /create or replace function public\.update_cv_candidate_profile/);
  assert.doesNotMatch(schema, /grant update \(profile_overrides\) on public\.hr_candidates to authenticated/);
  assert.match(profileRpcMigration, /create or replace function public\.update_cv_candidate_profile/);
  assert.match(profileRpcMigration, /security definer/);
  assert.match(profileRpcMigration, /set search_path = ''/);
  assert.match(profileRpcMigration, /public\.is_cv_hr_admin\(\)/);
  assert.match(profileRpcMigration, /insert into public\.hr_candidate_changes/);
  assert.match(profileRpcMigration, /changed_by/);
  assert.match(profileRpcMigration, /auth\.uid\(\)/);
  assert.match(profileRpcMigration, /revoke update \(profile_overrides\) on public\.hr_candidates from authenticated/);
  assert.match(profileRpcMigration, /drop policy if exists "hr_candidates_update_admin"/);
  assert.match(profileRpcMigration, /grant execute on function public\.update_cv_candidate_profile\(uuid, jsonb\) to authenticated/);
  assert.doesNotMatch(profileRpcMigration, /update\s+public\.cv_documents/i);
  assert.doesNotMatch(profileRpcMigration, /set\s+analysis_profile/i);
  assert.match(profileAuditMigration, /create or replace function public\.update_cv_candidate_profile/);
  assert.match(profileAuditMigration, /select d\.analysis_profile[\s\S]*from public\.cv_documents d/);
  assert.match(profileAuditMigration, /v_old_effective/);
  assert.match(profileAuditMigration, /v_new_effective/);
  assert.match(profileAuditMigration, /old_value,[\s\S]*new_value[\s\S]*v_old_effective,[\s\S]*v_new_effective/);
  assert.doesNotMatch(profileAuditMigration, /update\s+public\.cv_documents/i);
  assert.doesNotMatch(profileAuditMigration, /set\s+analysis_profile/i);
  assert.match(schema, /v_old_effective/);
  assert.match(schema, /v_new_effective/);
});

test('edición de perfiles: UI solo admin, ajustes separados y auditoría', () => {
  assert.match(core, /function normalizeOriginalProfile\(doc\)/);
  assert.match(core, /function applyProfileOverrides\(profile, overrides, options\)/);
  assert.match(core, /function diffProfileOverrides\(original, edited\)/);
  assert.match(core, /function profileOverridesEqual\(left, right\)/);
  assert.match(cloud, /function saveCvProfileOverrides\(candidateId, overrides\)/);
  assert.match(cloud, /rpc\('update_cv_candidate_profile'/);
  assert.match(cloud, /from\('hr_candidate_changes'\)/);
  assert.match(cloud, /profileOverrides: mappedCandidate\.profileOverrides/);
  assert.match(cloud, /getCvCandidateChanges: getCvCandidateChanges/);
  assert.match(app, /const canEditProfile = canManage && profile\.available && !!doc\.candidateId/);
  assert.match(app, /data-action="cv-edit-profile"/);
  assert.match(app, /data-form="cv-profile"/);
  assert.match(app, /handleCvProfileForm/);
  assert.match(app, /CvCore\.diffProfileOverrides/);
  assert.match(app, /DB\.saveCvProfileOverrides/);
  assert.match(app, /data-action="cv-profile-history"/);
  assert.match(app, /CvCore\.profileOverrideLabel/);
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
  assert.match(processFn, /acquireCvHashReservation/);
  assert.match(processFn, /saveCompleted\(env, id, result, attemptId, promptVersion, analysis, profile, sha256\)/);
  assert.match(processSource, /sha256 = await \(deps\.sha256 \|\| sha256Hex\)\(bytes\)/);
  assert.match(processSource, /if \(reservation\.status === 'duplicate'\) throw new AiError\('duplicate_file'\)/);
  assert.match(processSource, /const profile = pipeline\.profile \|\| buildCvProfile\(pipeline\.result\)/);
  assert.match(processSource, /deps\.saveCompleted\([\s\S]*profile,[\s\S]*sha256/);
});

test('data.ts persiste hash/perfil y limpia la traza al reclamar', () => {
  assert.match(data, /analysis_profile: null/);
  assert.match(data, /file_sha256: null/);
  assert.match(data, /acquireCvHashReservation/);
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

test('el perfil usa profile_value en español y el contrato name/institution/date', () => {
  assert.match(factsTypes, /profileValue\?: string \| null/);
  assert.match(factsTypes, /PROFILE_VALUE_FIELDS/);
  assert.match(factsTypes, /usesProfileValue/);
  assert.match(factsTypes, /factDisplayValue/);
  assert.match(factsTypes, /experience: \['position', 'responsibility', 'activity'\]/);
  assert.match(factsTypes, /education: \['program', 'level'\]/);
  assert.match(factsTypes, /skill: \['administrative', 'operational', 'other'\]/);
  assert.match(factsSchema, /profile_value/);
  assert.match(factsSchema, /required: \['category', 'field', 'value', 'profile_value', 'status', 'unit_id', 'block_ids'\]/);
  assert.match(factsSchema, /profile_value: \{[\s\S]*type: \['string', 'null'\]/);
  assert.match(factsPrompt, /profile_value/);
  assert.match(factsPrompt, /Usa `profile_value` con la traducción al español únicamente cuando el campo sea genérico y realmente necesite traducción/);
  assert.match(factsPrompt, /Usa `profile_value: null` cuando el campo esté protegido/);
  assert.match(factsValidate, /raw\.profile_value !== null/);
  assert.match(factsValidate, /usesProfileValue\(factCategory, field\)/);
  assert.match(analysisValidate, /usesProfileValue\(projected\.category, field\)/);
  assert.match(analysisValidate, /usesProfileValue\(category, field\)/);
  assert.match(persistenceSource, /usesProfileValue\(entry\.fact\.category, entry\.fact\.field\)/);
  assert.match(profileSource, /factDisplayValue/);
  assert.doesNotMatch(profileSource, /function factProfileValue/);
  assert.match(summarySource, /factDisplayValue/);
  assert.doesNotMatch(summarySource, /factText/);
  assert.match(profileSource, /interface CvProfileCertification[\s\S]*institution: string \| null;[\s\S]*date: string \| null;/);
  assert.match(profileSource, /interface CvProfileCourse[\s\S]*institution: string \| null;[\s\S]*date: string \| null;/);
  assert.match(core, /institution: profileStringOrNull\(/);
  assert.match(core, /date: profileStringOrNull\(/);
  assert.match(app, /item\.institution/);
  assert.match(app, /item\.date/);
});

test('la limpieza de candidatos reporta fallos y no oculta errores de Supabase', () => {
  assert.match(data, /deleteOrphanCandidates/);
  assert.match(data, /referenceError = result\.error/);
  assert.match(data, /deleteError = result\.error/);
  assert.match(data, /\.select\('candidate_id'\)[\s\S]*\.in\('candidate_id'/);
  assert.match(data, /\.delete\(\)[\s\S]*\.in\('id', orphanIds\)[\s\S]*\.select\('id'\)/);
  assert.match(data, /deletedCount !== orphanIds\.length/);
  assert.match(data, /incomplete_delete/);
  assert.match(data, /candidate_cleanup_failed/);
  assert.match(data, /document_cleanup_failed/);
  assert.match(data, /remaining:/);
  assert.match(data, /return \{ ok: false \};/);
  assert.doesNotMatch(data, /La ficha huérfana no impide completar la limpieza del lote/);
});
