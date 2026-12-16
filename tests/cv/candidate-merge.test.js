const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CvCore = require('../../assets/cv-core.js');
const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const adminHr = { active: true, department: 'hr', role: 'admin', isSuperAdmin: false };
const memberHr = { active: true, department: 'hr', role: 'member', isSuperAdmin: false };

function chainFixture() {
  return {
    candidates: [
      { id: 'a', mergedIntoId: 'b' },
      { id: 'b', mergedIntoId: 'c' },
      { id: 'c', mergedIntoId: null },
      { id: 'd', mergedIntoId: null }
    ],
    merges: [
      { id: 'm2', sourceCandidateId: 'b', targetCandidateId: 'c', mergedAt: '2026-01-03T10:00:00.000Z' },
      { id: 'm1', sourceCandidateId: 'a', targetCandidateId: 'b', mergedAt: '2026-01-02T10:00:00.000Z' }
    ]
  };
}

test('fusión: estados de ficha original, absorbente y terminal', () => {
  const { candidates, merges } = chainFixture();
  const byId = Object.fromEntries(candidates.map((c) => [c.id, c]));

  assert.equal(CvCore.isMergedCvCandidate(byId.a), true);
  assert.equal(CvCore.isMergedCvCandidate(byId.c), false);
  assert.equal(CvCore.cvCandidateState(byId.a, merges), 'terminal');
  assert.equal(CvCore.cvCandidateState(byId.c, merges), 'absorbing');
  assert.equal(CvCore.cvCandidateState(byId.d, merges), 'original');
  assert.deepEqual(
    CvCore.activeCvCandidates(candidates).map((candidate) => candidate.id),
    ['c', 'd']
  );
});

test('fusión: resolución de raíz y cadena A -> B -> C', () => {
  const { candidates, merges } = chainFixture();

  assert.deepEqual(CvCore.resolveCvMergeRoot('a', candidates, merges), {
    ok: true,
    rootId: 'c',
    path: ['a', 'b', 'c']
  });
  assert.deepEqual(CvCore.resolveCvMergeRoot('c', candidates, merges), {
    ok: true,
    rootId: 'c',
    path: ['c']
  });
  assert.deepEqual(CvCore.resolveCvMergeRoot('d', candidates, merges), {
    ok: true,
    rootId: 'd',
    path: ['d']
  });

  const lineage = CvCore.collectCvMergeLineage('a', candidates, merges);
  assert.equal(lineage.ok, true);
  assert.equal(lineage.rootId, 'c');
  assert.deepEqual(lineage.candidateIds, ['c', 'b', 'a']);
  assert.deepEqual(lineage.events.map((event) => event.id), ['m1', 'm2']);
  assert.equal(CvCore.hasInconsistentCvMergeChain(candidates, merges), false);
});

test('fusión: cadena inconsistente, ciclo y evento faltante se detectan', () => {
  const missingEvent = {
    candidates: [{ id: 'a', mergedIntoId: 'b' }, { id: 'b', mergedIntoId: null }],
    merges: []
  };
  const missing = CvCore.collectCvMergeLineage('a', missingEvent.candidates, missingEvent.merges);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'missing_event');
  assert.equal(CvCore.hasInconsistentCvMergeChain(missingEvent.candidates, missingEvent.merges), true);

  const cycle = {
    candidates: [{ id: 'a', mergedIntoId: 'b' }, { id: 'b', mergedIntoId: 'a' }],
    merges: [
      { id: 'm1', sourceCandidateId: 'a', targetCandidateId: 'b', mergedAt: '2026-01-02T10:00:00.000Z' },
      { id: 'm2', sourceCandidateId: 'b', targetCandidateId: 'a', mergedAt: '2026-01-03T10:00:00.000Z' }
    ]
  };
  const cyclic = CvCore.resolveCvMergeRoot('a', cycle.candidates, cycle.merges);
  assert.equal(cyclic.ok, false);
  assert.equal(cyclic.code, 'cycle');
  assert.equal(CvCore.hasInconsistentCvMergeChain(cycle.candidates, cycle.merges), true);
});

test('fusión: permisos de edición y reemplazo bloqueados en ficha terminal', () => {
  assert.equal(CvCore.canMergeCv(adminHr), true);
  assert.equal(CvCore.canMergeCv(memberHr), false);
  assert.equal(CvCore.canEditCvProfile(adminHr, { candidateId: 'c', isCurrent: true }, { id: 'c' }), true);
  assert.equal(CvCore.canEditCvProfile(adminHr, { candidateId: 'c', isCurrent: false }, { id: 'c' }), false);
  assert.equal(CvCore.canEditCvProfile(adminHr, { candidateId: 'a', isCurrent: true }, { id: 'a', mergedIntoId: 'b' }), false);
  assert.equal(CvCore.canEditCvProfile(memberHr, { candidateId: 'c', isCurrent: true }, { id: 'c' }), false);

  const doc = {
    id: 'doc-1',
    candidateId: 'a',
    isCurrent: true,
    status: 'completed',
    errorCode: null
  };
  assert.equal(CvCore.canReplaceCv(doc, [doc], { id: 'a' }), true);
  assert.equal(CvCore.canReplaceCv(doc, [doc], { id: 'a', mergedIntoId: 'b' }), false);
});

test('fusión: construcción estricta de decisiones de override', () => {
  const conflicts = [
    { field_path: 'candidate.email', target_present: true, source_present: true },
    { field_path: 'candidate.phone', target_present: false, source_present: true },
    { field_path: 'summary', target_present: true, source_present: false }
  ];

  const missing = CvCore.buildCvMergeDecisions(conflicts, {
    'candidate.email': { choice: 'source' }
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'missing');
  assert.equal(missing.fieldPath, 'candidate.phone');

  const invalidTarget = CvCore.buildCvMergeDecisions(conflicts, {
    'candidate.email': { choice: 'target' },
    'candidate.phone': { choice: 'target' },
    summary: { choice: 'target' }
  });
  assert.equal(invalidTarget.ok, false);
  assert.equal(invalidTarget.code, 'invalid');
  assert.equal(invalidTarget.fieldPath, 'candidate.phone');

  const invalidChoice = CvCore.buildCvMergeDecisions(conflicts, {
    'candidate.email': { choice: 'otra' },
    'candidate.phone': { choice: 'source' },
    summary: { choice: 'remove' }
  });
  assert.equal(invalidChoice.ok, false);
  assert.equal(invalidChoice.code, 'invalid');

  const built = CvCore.buildCvMergeDecisions(conflicts, {
    'candidate.email': { choice: 'source' },
    'candidate.phone': { choice: 'value', rawValue: '["555","000"]' },
    summary: { choice: 'remove' }
  });
  assert.equal(built.ok, true);
  assert.deepEqual(built.decisions, {
    'candidate.email': 'source',
    'candidate.phone': { value: ['555', '000'] },
    summary: 'remove'
  });

  assert.equal(CvCore.cvMergeManualValue('32'), 32);
  assert.equal(CvCore.cvMergeManualValue('null'), null);
  assert.deepEqual(CvCore.cvMergeManualValue('["SQL"]'), ['SQL']);
  assert.equal(CvCore.cvMergeManualValue('texto libre'), 'texto libre');
  assert.equal(CvCore.cvMergeManualValue(''), '');
  assert.deepEqual(CvCore.buildCvMergeDecisions([], {}), { ok: true, decisions: {} });
  assert.match(CvCore.cvMergeBlockerLabel('active_replacement'), /reemplazo/i);
  assert.match(CvCore.cvMergeBlockerLabel('merge_no_current_document'), /documento vigente/i);
  assert.match(CvCore.cvMergeBlockerLabel('invalid_replacement_chain'), /cadena de reemplazos/i);
  assert.match(CvCore.cvMergeBlockerLabel('desconocido'), /operación incompatible/i);
});

test('fusión: deduplicación del historial por id de cambio', () => {
  const changes = [
    { id: 'c1', candidateId: 'a', fieldPath: 'summary' },
    { id: 'c2', candidateId: 'b', fieldPath: 'candidate.email' },
    { id: 'c1', candidateId: 'a', fieldPath: 'summary' }
  ];
  assert.deepEqual(CvCore.dedupeCvChanges(changes).map((change) => change.id), ['c1', 'c2']);
  assert.deepEqual(CvCore.dedupeCvChanges(null), []);
});

test('la interfaz ya no expone operaciones para fusionar fichas', () => {
  const cloud = read('assets/cloud.js');
  const app = read('assets/app.js');
  const styles = read('assets/styles.css');

  assert.doesNotMatch(cloud, /function previewCvCandidateMerge\(/);
  assert.doesNotMatch(cloud, /function mergeCvCandidates\(/);
  assert.doesNotMatch(cloud, /rpc\('merge_cv_candidates'/);
  assert.match(cloud, /async function getCvCandidateMerges\(/);
  assert.doesNotMatch(app, /Fusionar fichas|cv-merge-open|cv-merge-select|cv-merge-confirm|cvMergeDraft/);
  assert.doesNotMatch(app, /DB\.previewCvCandidateMerge|DB\.mergeCvCandidates/);
  assert.doesNotMatch(styles, /cv-merge-/);
});
test('fusión estática: el perfil vigente no depende de analysis_result', () => {
  const schema = read('supabase/schema.sql');
  assert.match(schema, /select d\.candidate_id, d\.analysis_profile[\s\S]*into v_base_candidate, v_base_profile/);
  assert.match(schema, /'analysis_result_sha256', case when d\.analysis_result is null then null/);
  assert.match(schema, /'analysis_profile_sha256', case when d\.analysis_profile is null then null/);
});




test('el resumen de CV se presenta como narrativa y no como panel de categorías', () => {
  const app = read('assets/app.js');
  const styles = read('assets/styles.css');
  assert.match(app, /cv-summary-paragraph/);
  assert.match(app, /Resumen ejecutivo para Recursos Humanos/);
  assert.doesNotMatch(app, /cv-summary-validation/);
  assert.match(styles, /cv-professional-summary \.cv-summary-paragraph/);
});

test('el asistente de CV solo acepta comandos curriculares y reutiliza la revisión guardada', () => {
  const app = read('assets/app.js');
  assert.match(app, /function cvAssistantIntent/);
  assert.match(app, /data-form="cv-agent"/);
  assert.match(app, /Revisa este CV/);
  assert.match(app, /Este asistente está limitado a revisar currículums/);
  assert.match(app, /No se realizó una llamada adicional a la IA/);
  assert.match(app, /processedNow/);
  assert.match(app, /DB\.processCvDocument\(doc\.id\)/);
  assert.match(app, /function cvAssistantStoredSummaryHTML/);
  assert.match(app, /CvCore\.normalizeProfile\(doc\)/);
});
test('fusión SQL: migración y schema consolidado con invariantes de seguridad', () => {
  const migrationPath = 'supabase/migrations/20261215045613_add_cv_candidate_merge.sql';
  const migration = read(migrationPath);
  const schema = read('supabase/schema.sql');
  const sqlTest = read('tests/sql/80_cv_candidate_merge.sql');

  for (const source of [migration, schema]) {
    assert.match(source, /create table if not exists public\.cv_candidate_merges/);
    assert.match(source, /merged_into_candidate_id uuid/);
    assert.match(source, /merge_id uuid/);
    assert.match(source, /cv_guard_hr_candidate_merge/);
    assert.match(source, /cv_guard_document_candidate_state/);
    assert.match(source, /cv_guard_hr_candidate_delete/);
    assert.match(source, /cv_guard_merge_event_delete/);
    assert.match(source, /create trigger cv_candidate_merges_no_delete[\s\S]*before update or delete on public\.cv_candidate_merges/);
    assert.match(source, /revoke all on public\.cv_candidate_merges from service_role;/);
    assert.match(source, /with recursive chain\(id, visited, is_cycle\)[\s\S]*not ch\.is_cycle/);
    assert.match(source, /merge_no_current_document/);
    assert.match(source, /merged_by uuid references public\.profiles\(id\) on delete restrict/);
    assert.match(source, /jsonb_build_object\('code', 'invalid_replacement_chain'\)/);
    assert.match(source, /Campo de perfil fuera de rango/);
    assert.match(source, /v_parts\[2\] <> v_idx::text/);
    assert.match(source, /jsonb_typeof\(p_profile -> v_parts\[1\]\) is distinct from 'array'/);
    assert.match(source, /jsonb_typeof\(v_profile -> v_parts\[1\]\) is distinct from 'array'/);
    assert.match(source, /cv_assert_candidate_merge_consistency/);
    assert.match(source, /create constraint trigger cv_candidates_merge_consistency[\s\S]*deferrable initially deferred/);
    assert.match(source, /create constraint trigger cv_candidate_merges_state_consistency[\s\S]*deferrable initially deferred/);
    assert.match(source, /function public\.preview_cv_candidate_merge/);
    assert.match(source, /function public\.merge_cv_candidates/);
    assert.match(source, /function public\.delete_cv_documents_safe/);
    assert.match(source, /function public\.cleanup_cv_orphan_candidates/);
    assert.match(source, /lock_timeout = '5s'/);
    assert.match(source, /merge_preview_stale/);
    assert.match(source, /merge_retryable_conflict/);
    assert.match(source, /delete_retryable_conflict/);
    assert.match(source, /'retryable', true/);
    assert.match(source, /order by c\.id[\s\S]*for update;[\s\S]*order by d\.id[\s\S]*for update;[\s\S]*order by r\.file_sha256/);
    assert.match(source, /pgcrypto/);
    assert.match(source, /digest\(convert_to\(p_value::text, 'UTF8'\), 'sha256'\)/);
    assert.match(source, /cv_candidate_merges_select_hr/);
    assert.match(source, /grant execute on function public\.preview_cv_candidate_merge[\s\S]*to authenticated/);
    assert.match(source, /grant execute on function public\.merge_cv_candidates[\s\S]*to authenticated/);
    assert.match(source, /grant execute on function public\.delete_cv_documents_safe[\s\S]*to service_role/);
    assert.match(source, /grant execute on function public\.cleanup_cv_orphan_candidates[\s\S]*to service_role/);
    assert.doesNotMatch(source, /grant (insert|update|delete)[^;]*on public\.cv_candidate_merges to authenticated/i);
  }

  assert.match(schema, /create unique index if not exists hr_candidates_current_document_unique_idx/);
  assert.match(migration, /alter table public\.cv_candidate_merges[\s\S]*foreign key \(merged_by\) references public\.profiles\(id\) on delete restrict/);
  assert.match(schema, /La ficha está fusionada y no puede editarse/);
  assert.match(schema, /La ficha está fusionada y no admite reemplazos/);
  assert.match(schema, /La ficha está fusionada y no admite promociones/);
  assert.match(schema, /bloquear ambos documentos en orden determinista/i);
  assert.match(sqlTest, /dblink_connect/);
  assert.match(sqlTest, /merge_retryable_conflict/);
  assert.match(sqlTest, /delete_retryable_conflict/);
  assert.match(sqlTest, /rollback intermedio/);
  assert.match(sqlTest, /append-only: PostgreSQL aceptó UPDATE/);
  assert.match(sqlTest, /ciclo preexistente: el trigger no detectó/);
  assert.match(sqlTest, /FK merged_by: no está configurada como ON DELETE RESTRICT/);
  assert.match(sqlTest, /cadena inválida caso/);
  assert.match(sqlTest, /TESTS 80 CV CANDIDATE MERGE OK/);
});

test('fusión backend: data.ts usa RPCs seguras y no borra fichas directamente', () => {
  const data = read('supabase/functions/_shared/cv/data.ts');
  assert.match(data, /rpc\('cleanup_cv_orphan_candidates'/);
  assert.match(data, /rpc\('delete_cv_documents_safe'/);
  assert.match(data, /retryable/);
  assert.match(data, /candidate_cleanup_failed/);
  assert.match(data, /document_cleanup_failed/);
  assert.doesNotMatch(data, /client\.from\('hr_candidates'\)\.delete\(/);
});
