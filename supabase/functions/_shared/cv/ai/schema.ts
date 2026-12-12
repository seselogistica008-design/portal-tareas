/* JSON Schema estricto para Structured Outputs de OpenAI.

   Todas las propiedades son obligatorias y additionalProperties es false,
   como exige el modo strict. Los límites de longitud y de elementos también
   se validan en validate.ts antes de escribir en PostgreSQL. */

export const CV_ANALYSIS_SCHEMA_NAME = 'cv_analysis';

export const CV_ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['candidate_name', 'summary', 'experience', 'education', 'skills', 'additional'],
  properties: {
    candidate_name: { type: 'string', maxLength: 160 },
    summary: { type: 'string', minLength: 400, maxLength: 4000 },
    experience: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['company', 'position', 'period', 'responsibilities', 'activities', 'tools'],
        properties: {
          company: { type: 'string', maxLength: 200 },
          position: { type: 'string', maxLength: 200 },
          period: { type: 'string', maxLength: 120 },
          responsibilities: { type: 'string', maxLength: 2000 },
          activities: { type: 'string', maxLength: 2000 },
          tools: {
            type: 'array',
            maxItems: 20,
            items: { type: 'string', maxLength: 120 }
          }
        }
      }
    },
    education: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['institution', 'program', 'level', 'period'],
        properties: {
          institution: { type: 'string', maxLength: 200 },
          program: { type: 'string', maxLength: 200 },
          level: { type: 'string', maxLength: 120 },
          period: { type: 'string', maxLength: 120 }
        }
      }
    },
    skills: {
      type: 'object',
      additionalProperties: false,
      required: ['technical', 'tools', 'administrative', 'operational', 'other'],
      properties: {
        technical: {
          type: 'array',
          maxItems: 40,
          items: { type: 'string', maxLength: 120 }
        },
        tools: {
          type: 'array',
          maxItems: 40,
          items: { type: 'string', maxLength: 120 }
        },
        administrative: {
          type: 'array',
          maxItems: 40,
          items: { type: 'string', maxLength: 120 }
        },
        operational: {
          type: 'array',
          maxItems: 40,
          items: { type: 'string', maxLength: 120 }
        },
        other: {
          type: 'array',
          maxItems: 40,
          items: { type: 'string', maxLength: 120 }
        }
      }
    },
    additional: {
      type: 'object',
      additionalProperties: false,
      required: ['languages', 'certifications', 'courses', 'availability', 'notes'],
      properties: {
        languages: {
          type: 'array',
          maxItems: 10,
          items: { type: 'string', maxLength: 80 }
        },
        certifications: {
          type: 'array',
          maxItems: 20,
          items: { type: 'string', maxLength: 200 }
        },
        courses: {
          type: 'array',
          maxItems: 20,
          items: { type: 'string', maxLength: 200 }
        },
        availability: { type: 'string', maxLength: 300 },
        notes: {
          type: 'array',
          maxItems: 10,
          items: { type: 'string', maxLength: 500 }
        }
      }
    }
  }
} as const;
