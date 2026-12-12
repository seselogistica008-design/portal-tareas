import type { CvAnalysis } from '../../supabase/functions/_shared/cv/ai/types.ts';
import type { CvDocumentState } from '../../supabase/functions/_shared/cv/process.ts';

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

export function docxHeader(): Uint8Array {
  return new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
}
