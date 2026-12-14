import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CV_PROFILE_SCHEMA_VERSION,
  EXPERIENCE_TYPES,
  assertCvProfile,
  buildCvProfile
} from '../../supabase/functions/_shared/cv/analysis/profile.ts';
import type { CvAnalysisResult, ValidatedFact } from '../../supabase/functions/_shared/cv/analysis/types.ts';
import type { FactCategory } from '../../supabase/functions/_shared/cv/facts/types.ts';
import { FACT_CATEGORY_FIELDS } from '../../supabase/functions/_shared/cv/facts/types.ts';
import { buildCompletedUpdatePayload } from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import { sha256Hex } from '../../supabase/functions/_shared/cv/hash.ts';
import { AiError } from '../../supabase/functions/_shared/errors.ts';
import { validAnalysis } from './helpers.ts';

let factCounter = 0;

function fact(
  category: FactCategory,
  field: string,
  value: string,
  options: {
    unitId?: string | null;
    status?: 'explicit' | 'ambiguous';
    validity?: 'valid' | 'ambiguous' | 'invalid' | 'not_summarizable';
    id?: string;
  } = {}
): ValidatedFact {
  factCounter += 1;
  const id = options.id || `f${factCounter}`;
  return {
    fact: {
      id,
      category,
      field,
      value,
      status: options.status || 'explicit',
      unitId: options.unitId === undefined ? null : options.unitId,
      blockIds: ['b1'],
      evidence: [{ blockId: 'b1', page: 1, section: null, text: value }]
    },
    validity: options.validity || 'valid',
    issueCodes: []
  };
}

function result(
  facts: ValidatedFact[],
  lines: string[] = [],
  overrides: Partial<CvAnalysisResult> = {}
): CvAnalysisResult {
  return {
    facts,
    contradictions: [],
    warnings: [],
    summary: {
      status: 'ok',
      sections: lines.length ? [{
        kind: 'experience',
        heading: 'Experiencia profesional',
        statements: lines.map((text) => ({ text, factIds: [] }))
      }] : [],
      factIds: [],
      excludedFactIds: []
    },
    ...overrides
  };
}

function fullResult(): CvAnalysisResult {
  return result([
    fact('identity', 'full_name', 'Ana María Pérez'),
    fact('identity', 'email', 'ana.perez@example.test'),
    fact('identity', 'phone', '+52 55 1234 5678'),
    fact('identity', 'location', 'Ciudad de México'),
    fact('experience', 'company', 'Ficosa North America, S.A. de C.V.', { unitId: 'u-exp-1' }),
    fact('experience', 'position', 'Analista de datos', { unitId: 'u-exp-1' }),
    fact('experience', 'period', 'Enero 2020 - Diciembre 2024', { unitId: 'u-exp-1' }),
    fact('experience', 'responsibility', 'Elaboración de informes', { unitId: 'u-exp-1' }),
    fact('experience', 'activity', 'Revisión de indicadores', { unitId: 'u-exp-1' }),
    fact('experience', 'tool', 'Excel', { unitId: 'u-exp-1' }),
    fact('experience', 'company', 'Empresa Ficticia S.A.', { unitId: 'u-exp-2' }),
    fact('experience', 'position', 'Asistente administrativa', { unitId: 'u-exp-2' }),
    fact('experience', 'period', '2023 - 2024', { unitId: 'u-exp-2' }),
    fact('education', 'institution', 'Universidad Nacional Autónoma de México', { unitId: 'u-edu-1' }),
    fact('education', 'program', 'Administración', { unitId: 'u-edu-1' }),
    fact('education', 'level', 'Licenciatura', { unitId: 'u-edu-1' }),
    fact('education', 'period', '2015 - 2019', { unitId: 'u-edu-1' }),
    fact('skill', 'technical', 'SQL'),
    fact('skill', 'tool', 'Power BI'),
    fact('skill', 'administrative', 'Gestión documental'),
    fact('skill', 'operational', 'Planificación'),
    fact('skill', 'other', 'Trabajo en equipo'),
    fact('language', 'name', 'Inglés', { unitId: 'u-lang-1' }),
    fact('language', 'level', 'B2', { unitId: 'u-lang-1' }),
    fact('language', 'name', 'Español', { unitId: 'u-lang-2' }),
    fact('certification', 'name', 'Certificación ficticia', { unitId: 'u-cert-1' }),
    fact('certification', 'issuer', 'Instituto ficticio', { unitId: 'u-cert-1' }),
    fact('certification', 'period', '2022', { unitId: 'u-cert-1' }),
    fact('course', 'name', 'Curso ficticio', { unitId: 'u-course-1' }),
    fact('course', 'issuer', 'Academia ficticia', { unitId: 'u-course-1' }),
    fact('course', 'period', '2023', { unitId: 'u-course-1' }),
    fact('additional', 'availability', 'Inmediata')
  ], [
    'Analista de datos con experiencia en informes.',
    'Formación en Administración.',
    'Conocimientos de SQL y Power BI.'
  ]);
}

test('convierte hechos válidos a cv-profile-v2 sin inventar campos', () => {
  const profile = buildCvProfile(fullResult());

  assert.equal(profile.schema_version, CV_PROFILE_SCHEMA_VERSION);
  assert.deepEqual(profile.candidate, {
    full_name: 'Ana María Pérez',
    age: null,
    email: 'ana.perez@example.test',
    phone: '+52 55 1234 5678',
    location: 'Ciudad de México'
  });
  assert.equal(profile.summary.split('\n').length, 3);
  assert.equal(profile.experience.length, 2);
  assert.equal(profile.experience[0].company, 'Ficosa North America, S.A. de C.V.');
  assert.equal(profile.experience[0].position, 'Analista de datos');
  assert.equal(profile.experience[0].type, null);
  assert.equal(profile.experience[0].period, 'Enero 2020 - Diciembre 2024');
  assert.deepEqual(profile.experience[0].responsibilities, ['Elaboración de informes']);
  assert.deepEqual(profile.experience[0].activities, ['Revisión de indicadores']);
  assert.deepEqual(profile.experience[0].tools, ['Excel']);
  assert.equal(profile.education[0].institution, 'Universidad Nacional Autónoma de México');
  assert.equal(profile.education[0].program, 'Administración');
  assert.equal(profile.education[0].level, 'Licenciatura');
  assert.equal(profile.education[0].status, null);
  assert.deepEqual(profile.skills.technical, ['SQL']);
  assert.deepEqual(profile.skills.tools, ['Power BI']);
  assert.deepEqual(profile.skills.professional, [
    'Gestión documental',
    'Planificación',
    'Trabajo en equipo'
  ]);
  assert.deepEqual(profile.languages, [
    { name: 'Inglés', level: 'B2' },
    { name: 'Español', level: null }
  ]);
  assert.deepEqual(profile.certifications, [{
    name: 'Certificación ficticia',
    issuer: 'Instituto ficticio',
    period: '2022'
  }]);
  assert.deepEqual(profile.courses, [{
    name: 'Curso ficticio',
    issuer: 'Academia ficticia',
    period: '2023'
  }]);
  assert.equal(profile.additional.availability, 'Inmediata');
  assert.equal(profile.additional.mobility, null);
  assert.equal(profile.additional.driver_license, null);
  assert.equal(profile.additional.salary_expectation, null);
  assert.deepEqual(profile.additional.achievements, []);
  assert.doesNotMatch(JSON.stringify(profile), /evidence|factIds|blockId|prompt|token|score|ranking/i);
});

test('experiencias traslapadas se conservan por separado', () => {
  const profile = buildCvProfile(fullResult());
  assert.equal(profile.experience.length, 2);
  assert.equal(profile.experience[0].period, 'Enero 2020 - Diciembre 2024');
  assert.equal(profile.experience[1].period, '2023 - 2024');
});

test('datos ausentes producen null y listas vacías', () => {
  const profile = buildCvProfile(result([]));
  assert.equal(profile.candidate.full_name, null);
  assert.equal(profile.candidate.age, null);
  assert.equal(profile.candidate.email, null);
  assert.equal(profile.candidate.phone, null);
  assert.equal(profile.candidate.location, null);
  assert.equal(profile.summary, '');
  assert.deepEqual(profile.experience, []);
  assert.deepEqual(profile.education, []);
  assert.deepEqual(profile.skills, { technical: [], professional: [], tools: [] });
  assert.deepEqual(profile.languages, []);
  assert.deepEqual(profile.certifications, []);
  assert.deepEqual(profile.courses, []);
  assert.deepEqual(profile.additional, {
    availability: null,
    mobility: null,
    driver_license: null,
    salary_expectation: null,
    achievements: []
  });
});

test('la edad no se calcula ni se toma de una nota libre', () => {
  const withNote = result([
    fact('identity', 'full_name', 'Candidato Ficticio'),
    fact('additional', 'note', 'Edad: 35 años')
  ]);
  const profile = buildCvProfile(withNote);
  assert.equal(profile.candidate.age, null);
  // El contrato actual no expone un campo age; no se inventa ni se calcula.
  assert.equal(FACT_CATEGORY_FIELDS.identity.includes('age'), false);
});

test('fechas literales, nombres oficiales y personas con acentos se conservan', () => {
  const profile = buildCvProfile(fullResult());
  assert.equal(profile.experience[0].period, 'Enero 2020 - Diciembre 2024');
  assert.equal(profile.experience[0].company, 'Ficosa North America, S.A. de C.V.');
  assert.equal(profile.education[0].institution, 'Universidad Nacional Autónoma de México');
  assert.equal(profile.candidate.full_name, 'Ana María Pérez');
});

test('el periodo conserva los espacios internos del CV', () => {
  const profile = buildCvProfile(result([
    fact('experience', 'company', 'Empresa Ficticia', { unitId: 'u-1' }),
    fact('experience', 'position', 'Puesto Ficticio', { unitId: 'u-1' }),
    fact('experience', 'period', 'Enero  2020  -  Diciembre 2024', { unitId: 'u-1' })
  ]));
  assert.equal(profile.experience[0].period, 'Enero  2020  -  Diciembre 2024');
});

test('varios idiomas y certificaciones en una misma unidad se emparejan por orden', () => {
  const profile = buildCvProfile(result([
    fact('language', 'name', 'Inglés', { unitId: 'u-lang' }),
    fact('language', 'level', 'B2', { unitId: 'u-lang' }),
    fact('language', 'name', 'Francés', { unitId: 'u-lang' }),
    fact('language', 'level', 'A2', { unitId: 'u-lang' }),
    fact('certification', 'name', 'Certificación A', { unitId: 'u-cert' }),
    fact('certification', 'issuer', 'Emisor A', { unitId: 'u-cert' }),
    fact('certification', 'period', '2022', { unitId: 'u-cert' }),
    fact('certification', 'name', 'Certificación B', { unitId: 'u-cert' }),
    fact('certification', 'issuer', 'Emisor B', { unitId: 'u-cert' }),
    fact('certification', 'period', '2023', { unitId: 'u-cert' })
  ]));

  assert.deepEqual(profile.languages, [
    { name: 'Inglés', level: 'B2' },
    { name: 'Francés', level: 'A2' }
  ]);
  assert.deepEqual(profile.certifications, [
    { name: 'Certificación A', issuer: 'Emisor A', period: '2022' },
    { name: 'Certificación B', issuer: 'Emisor B', period: '2023' }
  ]);
});

test('solo se usan hechos válidos, explícitos y no bloqueados', () => {
  const base = fullResult();
  base.facts.push(
    fact('skill', 'technical', 'Habilidad ambigua', { validity: 'ambiguous' }),
    fact('skill', 'technical', 'Habilidad inválida', { validity: 'invalid' }),
    fact('skill', 'technical', 'Habilidad bloqueada'),
    fact('skill', 'technical', 'Habilidad no explícita', { status: 'ambiguous' })
  );
  const blocked = base.facts[base.facts.length - 2];
  base.contradictions.push({
    code: 'duplicate_value',
    severity: 'warning',
    factIds: [blocked.fact.id],
    unitIds: [],
    blocking: true
  });

  const profile = buildCvProfile(base);
  assert.deepEqual(profile.skills.technical, ['SQL']);
});

test('los tipos de experiencia son el contrato permitido y no se infieren', () => {
  const profile = buildCvProfile(fullResult());
  assert.equal(profile.experience[0].type, null);
  assert.deepEqual([...EXPERIENCE_TYPES], ['formal', 'internship', 'social_service', 'freelance']);

  const typed = { ...profile, experience: [{ ...profile.experience[0], type: 'formal' }] };
  assert.doesNotThrow(() => assertCvProfile(typed));

  const invalid = { ...profile, experience: [{ ...profile.experience[0], type: 'practicas' }] };
  assert.throws(
    () => assertCvProfile(invalid),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
});

test('rechaza perfiles con versión o estructura inválidas', () => {
  const profile = buildCvProfile(fullResult());
  assert.throws(
    () => assertCvProfile({ ...profile, schema_version: 'cv-profile-v1' }),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
  assert.throws(
    () => assertCvProfile({ ...profile, experience: 'no-es-un-arreglo' }),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
  assert.throws(
    () => assertCvProfile({ ...profile, skills: { technical: 'SQL', professional: [], tools: [] } }),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
});

test('el payload de finalización persiste perfil y hash junto al análisis', () => {
  const profile = buildCvProfile(fullResult());
  const persisted = {
    schema_version: 'cv-analysis-v1' as const,
    units: [],
    facts: [],
    contradictions: [],
    warnings: [],
    summary: {
      status: 'ok' as const,
      sections: [],
      factIds: [],
      excludedFactIds: []
    }
  };
  const hash = 'a'.repeat(64);
  const payload = buildCompletedUpdatePayload(
    {
      analysis: validAnalysis(),
      usage: { inputTokens: 10, outputTokens: 5 },
      model: 'modelo-ficticio'
    },
    'cv-facts-v1',
    { status: 'ok', result: persisted },
    profile,
    hash
  );

  assert.equal(payload.status, 'completed');
  assert.deepEqual(payload.analysis_profile, profile);
  assert.equal(payload.file_sha256, hash);
  assert.deepEqual(payload.analysis_result, persisted);
  assert.equal(payload.error_code, null);
});

test('el payload rechaza un hash o perfil inválidos', () => {
  const profile = buildCvProfile(fullResult());
  const validResult = {
    analysis: validAnalysis(),
    usage: { inputTokens: 1, outputTokens: 1 },
    model: 'modelo-ficticio'
  };
  const persisted = {
    schema_version: 'cv-analysis-v1' as const,
    units: [],
    facts: [],
    contradictions: [],
    warnings: [],
    summary: { status: 'ok' as const, sections: [], factIds: [], excludedFactIds: [] }
  };
  assert.throws(
    () => buildCompletedUpdatePayload(validResult, 'cv-facts-v1', { status: 'ok', result: persisted }, profile, 'no-es-sha'),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
  assert.throws(
    () => buildCompletedUpdatePayload(
      validResult,
      'cv-facts-v1',
      { status: 'ok', result: persisted },
      { ...profile, schema_version: 'otra' as typeof CV_PROFILE_SCHEMA_VERSION },
      'a'.repeat(64)
    ),
    (error: unknown) => error instanceof AiError && error.code === 'analysis_invalid'
  );
});

test('SHA-256 se calcula sobre los bytes reales', async () => {
  const bytes = new TextEncoder().encode('abc');
  assert.equal(
    await sha256Hex(bytes),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.match(await sha256Hex(new TextEncoder().encode('otro archivo')), /^[0-9a-f]{64}$/);
});
