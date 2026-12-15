import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

test('contrato: migración, schema.sql y pruebas SQL coinciden', () => {
  const schema = read('supabase/schema.sql');
  const migration = read('supabase/migrations/20261214060926_add_cv_analysis_persistence.sql');

  for (const source of [schema, migration]) {
    assert.match(source, /analysis_status/);
    assert.match(source, /analysis_result/);
    assert.match(source, /in \('ok', 'partial'\)/);
    assert.match(source, /jsonb_typeof\(analysis_result\) = 'object'/);
  }

  assert.match(migration, /add column if not exists analysis_status text/);
  assert.match(migration, /add column if not exists analysis_result jsonb/);
  assert.ok(existsSync('tests/sql/76_cv_analysis_persistence.sql'));
  assert.match(
    read('tests/sql/76_cv_analysis_persistence.sql'),
    /analysis_status_check/
  );
});

test('contrato: la versión persistida y la interfaz coinciden', () => {
  const persistence = read('supabase/functions/_shared/cv/analysis/persistence.ts');
  const core = read('assets/cv-core.js');

  assert.match(persistence, /CV_ANALYSIS_SCHEMA_VERSION = 'cv-analysis-v1'/);
  assert.match(core, /ANALYSIS_SCHEMA_VERSION = 'cv-analysis-v1'/);
  assert.match(persistence, /PersistedAnalysisStatus = 'ok' \| 'partial'/);
  assert.match(persistence, /version: typeof CV_ANALYSIS_SCHEMA_VERSION/);
  assert.match(persistence, /units: DocumentUnit\[\]/);
  assert.match(persistence, /facts: ValidatedFact\[\]/);
  assert.match(persistence, /summary: SafeSummary/);
});

test('contrato: la capa de datos expone los campos que consume la vista', () => {
  const cloud = read('assets/cloud.js');
  const app = read('assets/app.js');

  assert.match(cloud, /analysis_status/);
  assert.match(cloud, /analysis_result/);
  assert.match(cloud, /analysisStatus: analysisStatus/);
  assert.match(cloud, /analysisResult: analysisResult/);
  assert.match(app, /CvCore\.normalizeAnalysis\(doc\)/);
  assert.match(app, /summary\.factRefs/);
  assert.match(app, /summary\.excludedRefs/);
});

test('contrato: el límite de persistencia es 1 MiB y no se trunca', () => {
  const persistence = read('supabase/functions/_shared/cv/analysis/persistence.ts');
  assert.match(persistence, /MAX_ANALYSIS_RESULT_BYTES = 1024 \* 1024/);
  assert.match(persistence, /new TextEncoder\(\)\.encode\(json\)\.length/);
  assert.match(persistence, /analysis_too_large/);
  assert.doesNotMatch(persistence, /\.slice\(0, MAX_ANALYSIS_RESULT_BYTES\)/);
});

test('contrato: la migración es aditiva, aplicada externamente y sin SQL operativo', () => {
  const migration = read('supabase/migrations/20261214060926_add_cv_analysis_persistence.sql');
  assert.match(migration, /se aplicó externamente en `pruebas` y en producción/);
  assert.doesNotMatch(migration, /insert into|update public\.cv_documents|delete from/i);
});
