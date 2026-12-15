import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

function cvAppSection(): string {
  const app = read('assets/app.js');
  const start = app.indexOf('// Resumir CVs');
  const end = app.indexOf('function openPrivateSpaceModal', start);
  assert.ok(start !== -1 && end > start, 'sección CV de app.js presente');
  return app.slice(start, end);
}

test('seguridad: la configuración pública usa solo una clave anon', () => {
  const config = read('assets/config.js');
  const match = /supabaseKey:\s*"([^"]+)"/.exec(config);
  assert.ok(match);
  const jwt = JSON.parse(Buffer.from(match[1].split('.')[1], 'base64url').toString('utf8'));
  assert.equal(jwt.role, 'anon');
  assert.doesNotMatch(config, /service_role|SERVICE_ROLE|OPENAI_API_KEY|DEEPSEEK_API_KEY/);
});

test('seguridad: la interfaz CV no escribe ni guarda evidencias en el navegador', () => {
  const app = cvAppSection();
  const core = read('assets/cv-core.js');
  assert.doesNotMatch(app, /localStorage|sessionStorage/);
  assert.doesNotMatch(core, /localStorage|sessionStorage/);
  assert.doesNotMatch(app, /console\.(log|info|warn|error)/);
  assert.doesNotMatch(core, /console\.(log|info|warn|error)/);
  assert.doesNotMatch(app, /from\(['"]cv_documents['"]\)/);
  assert.doesNotMatch(app, /\.(insert|update|delete|upsert)\s*\(/);
});

test('seguridad: la capa CV solo lee y selecciona los campos de análisis', () => {
  const cloud = read('assets/cloud.js');
  const start = cloud.indexOf('// Resumir CVs');
  const end = cloud.indexOf('function exportData', start);
  assert.ok(start !== -1 && end > start);
  const section = cloud.slice(start, end);

  assert.match(section, /analysis_status/);
  assert.match(section, /analysis_result/);
  const reads = [...section.matchAll(/from\(['"]cv_documents['"]\)([\s\S]{0,220})/g)];
  assert.ok(reads.length >= 1);
  for (const match of reads) {
    assert.ok(!/\.(insert|update|delete|upsert)\s*\(/.test(match[1]), match[1]);
  }
});

test('seguridad: RLS de cv_documents sigue siendo exclusiva de RH y solo SELECT', () => {
  const schema = read('supabase/schema.sql');
  assert.match(schema, /create policy "cv_documents_select_hr"/);
  assert.match(schema, /using \(public\.is_cv_hr_viewer\(\)\)/);
  assert.match(schema, /revoke all on public\.cv_documents from authenticated/);
  assert.match(schema, /grant select on public\.cv_documents to authenticated/);
  assert.doesNotMatch(
    schema,
    /grant\s+(insert|update|delete|all)[^;]*on public\.cv_documents to authenticated/i
  );
});

test('seguridad: la migración de análisis no toca RLS, grants ni datos', () => {
  const migration = read('supabase/migrations/20261214060926_add_cv_analysis_persistence.sql');
  assert.match(migration, /analysis_status/);
  assert.match(migration, /analysis_result/);
  assert.doesNotMatch(migration, /row level security|create policy|grant |revoke /i);
  assert.doesNotMatch(migration, /update\s+public\.cv_documents\s+set/i);
  assert.doesNotMatch(migration, /security definer/i);
});

test('privacidad: los logs de cv-process no incluyen contenido del CV', () => {
  const index = read('supabase/functions/cv-process/index.ts');
  const logBlocks = [...index.matchAll(/logEvent\('cv-process'[\s\S]*?\}\);/g)].map((match) => match[0]);
  assert.ok(logBlocks.length >= 2);
  for (const block of logBlocks) {
    assert.doesNotMatch(block, /summary|evidence|candidateName|storage_path|original_file_name/i);
  }
});
