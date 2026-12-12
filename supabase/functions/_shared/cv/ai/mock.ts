/* Proveedor simulado para pruebas automatizadas. No hace red. */

import type {
  AiProvider,
  AiResult,
  CvAnalysis,
  StructuredProvider,
  StructuredRequest,
  StructuredResponse
} from './types.ts';

const MOCK_SUMMARY = [
  'Perfil ficticio de prueba con trayectoria en administración y análisis de datos. Ha trabajado en entornos de logística y atención al cliente, coordinando tareas de seguimiento, elaboración de informes y mejora de procesos internos. Su experiencia incluye la gestión de documentación, la preparación de reportes periódicos y la comunicación con equipos multidisciplinares.',
  'Entre sus responsabilidades destacan la organización de archivos, la revisión de incidencias, el apoyo a la planificación de rutas y la actualización de bases de datos. Ha utilizado hojas de cálculo, herramientas de gestión de tareas y sistemas internos de consulta. También ha participado en la formación de nuevas incorporaciones y en la documentación de procedimientos.',
  'Cuenta con formación ficticia en administración de empresas y cursos de ofimática y análisis de datos. Este contenido no corresponde a ninguna persona real y se utiliza únicamente para validar el flujo técnico de la herramienta.'
].join('\n\n');

export function mockAnalysis(overrides: Partial<CvAnalysis> = {}): CvAnalysis {
  return {
    candidateName: 'Candidata Ficticia',
    summary: MOCK_SUMMARY,
    experience: [
      {
        company: 'Empresa Ficticia S.L.',
        position: 'Analista administrativa',
        period: '2020 - 2024',
        responsibilities: 'Seguimiento de documentación y elaboración de informes.',
        activities: 'Revisión de incidencias y apoyo a planificación.',
        tools: ['Hoja de cálculo', 'Sistema interno']
      }
    ],
    education: [
      {
        institution: 'Universidad Ficticia',
        program: 'Administración de Empresas',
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
      notes: ['Datos ficticios para pruebas']
    },
    ...overrides
  };
}

export class MockAiProvider implements AiProvider {
  id = 'mock';
  model = 'mock-model';
  calls: string[] = [];
  result: AiResult;
  error: Error | null;

  constructor(result?: AiResult, error?: Error) {
    this.result = result || {
      analysis: mockAnalysis(),
      usage: { inputTokens: 1200, outputTokens: 600 },
      model: 'mock-model'
    };
    this.error = error || null;
  }

  async analyze(text: string): Promise<AiResult> {
    this.calls.push(text);
    if (this.error) throw this.error;
    return this.result;
  }
}

/** Proveedor estructurado de pruebas: dos respuestas encoladas, sin red. */
export class MockStructuredProvider implements StructuredProvider {
  id = 'mock-structured';
  model = 'mock-structured-model';
  calls: StructuredRequest[] = [];
  responses: StructuredResponse[];
  error: Error | null;

  constructor(responses: StructuredResponse[] = [], error?: Error) {
    this.responses = responses.slice();
    this.error = error || null;
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    this.calls.push(request);
    if (this.error) throw this.error;
    const response = this.responses.shift();
    if (!response) throw new Error('mock_structured_without_response');
    return response;
  }
}
