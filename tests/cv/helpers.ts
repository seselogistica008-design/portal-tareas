import type { CvAnalysis } from '../../supabase/functions/_shared/cv/ai/types.ts';
import type { CvDocumentState } from '../../supabase/functions/_shared/cv/process.ts';
import type { CvPipelineResult } from '../../supabase/functions/_shared/cv/integration.ts';
import { CV_ANALYSIS_SCHEMA_VERSION } from '../../supabase/functions/_shared/cv/analysis/persistence.ts';
import { buildDocument } from '../../supabase/functions/_shared/cv/document.ts';
import type { ReconstructedDocument } from '../../supabase/functions/_shared/cv/document.ts';

export function longSummary(words: number = 140): string {
  return Array.from({ length: words }, (_, index) => `palabra${index + 1}`).join(' ');
}

export function validAnalysis(overrides: Partial<CvAnalysis> = {}): CvAnalysis {
  return {
    candidateName: 'Candidata Ficticia',
    summary: longSummary(),
    experience: [
      {
        company: 'Empresa Ficticia S.L.',
        position: 'Analista',
        period: '2020 - 2024',
        responsibilities: 'Seguimiento y elaboración de informes.',
        activities: 'Revisión de documentación.',
        tools: ['Hoja de cálculo']
      }
    ],
    education: [
      {
        institution: 'Universidad Ficticia',
        program: 'Administración',
        level: 'Grado',
        period: '2019'
      }
    ],
    skills: {
      technical: ['Análisis de datos'],
      tools: ['Hoja de cálculo'],
      administrative: ['Gestión documental'],
      operational: ['Planificación'],
      other: ['Trabajo en equipo']
    },
    additional: {
      languages: ['Español'],
      certifications: ['No especificado'],
      courses: ['Ofimática'],
      availability: 'No especificado',
      notes: ['Datos ficticios']
    },
    ...overrides
  };
}

/** Forma exacta que devuelve el proveedor según el JSON Schema. */
export function apiAnalysis(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const analysis = validAnalysis();
  return {
    candidate_name: analysis.candidateName || 'No especificado',
    summary: analysis.summary,
    experience: analysis.experience,
    education: analysis.education,
    skills: analysis.skills,
    additional: analysis.additional,
    ...overrides
  };
}

export function makeDoc(overrides: Partial<CvDocumentState> = {}): CvDocumentState {
  return {
    id: 'a0a0a0a0-0001-4001-8001-000000000001',
    storagePath:
      'a0a0a0a0-0001-4001-8001-000000000001/b0b0b0b0-0001-4001-8001-000000000001.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    status: 'pending',
    attempts: 0,
    attemptId: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    errorCode: '',
    ...overrides
  };
}

export function pdfBytes(): Uint8Array {
  return new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
}

/** Documento sintético con texto suficiente para superar la longitud mínima. */
export function makePipelineDocument(text?: string): ReconstructedDocument {
  const content = text || [
    'Candidata Ficticia',
    'Experiencia profesional',
    'Empresa Ficticia',
    'Analista',
    '2020 - 2024',
    'Responsabilidades y actividades del puesto ficticio para pruebas.'
  ].join('\n');
  return buildDocument([{
    number: 1,
    blocks: content.split('\n').map((line) => ({
      kind: 'paragraph' as const,
      text: line,
      page: 1
    }))
  }]);
}

/** Resultado mínimo del pipeline para inyectar en processCvDocument. */
export function pipelineResult(
  candidateName: string = 'Candidata Ficticia',
  overrides: Partial<CvPipelineResult> = {}
): CvPipelineResult {
  const analysis = validAnalysis({ candidateName });
  return {
    analysis: {
      analysis,
      usage: { inputTokens: 1, outputTokens: 1 },
      model: 'modelo-ficticio-2026'
    },
    extraction: {
      facts: [],
      usage: { inputTokens: 1, outputTokens: 1 },
      model: 'modelo-ficticio-2026',
      promptVersion: 'cv-facts-v1'
    },
    result: {
      facts: [],
      contradictions: [],
      warnings: [],
      summary: {
        status: 'ok',
        sections: [{
          kind: 'experience',
          heading: 'Experiencia profesional',
          statements: [{ text: 'Analista en Empresa Ficticia.', factIds: [] }]
        }],
        factIds: [],
        excludedFactIds: []
      }
    },
    status: 'ok',
    counts: { valid: 0, ambiguous: 0, rejected: 0, notSummarizable: 0 },
    warnings: [],
    contradictions: [],
    persistenceTruncated: false,
    persistedAnalysis: {
      schema_version: CV_ANALYSIS_SCHEMA_VERSION,
      units: [],
      facts: [],
      contradictions: [],
      warnings: [],
      summary: {
        status: 'ok',
        sections: [{
          kind: 'experience',
          heading: 'Experiencia profesional',
          statements: [{ text: 'Analista en Empresa Ficticia.', factIds: [] }]
        }],
        factIds: [],
        excludedFactIds: []
      }
    },
    persistedBytes: 2,
    ...overrides
  };
}

export function docxHeader(): Uint8Array {
  return new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
}
