/* JSON Schema estricto para la extracción de hechos.
   La IA solo devuelve IDs de bloques/unidades y valores; el texto de evidencia
   lo reconstruye el servidor desde el documento original. */

import {
  FACT_CATEGORIES,
  FACT_FIELDS,
  MAX_FACTS,
  MAX_FACT_BLOCK_ID_CHARS,
  MAX_FACT_BLOCK_REFS,
  MAX_FACT_UNIT_ID_CHARS,
  MAX_FACT_VALUE_CHARS
} from './types.ts';

export const CV_FACTS_SCHEMA_NAME = 'cv_facts';

export const CV_FACTS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['facts', 'professional_summary'],
  properties: {
    facts: {
      type: 'array',
      maxItems: MAX_FACTS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['source_id', 'category', 'field', 'value', 'profile_value', 'status', 'unit_id', 'block_ids'],
        properties: {
          source_id: { type: 'string', pattern: '^x[1-9][0-9]* { type: 'string', enum: FACT_CATEGORIES },
          field: { type: 'string', enum: FACT_FIELDS },
          value: { type: 'string', minLength: 1, maxLength: MAX_FACT_VALUE_CHARS },
          profile_value: {
            type: ['string', 'null'],
            minLength: 1,
            maxLength: MAX_FACT_VALUE_CHARS
          },
          status: { type: 'string', enum: ['explicit', 'ambiguous'] },
          unit_id: {
            type: ['string', 'null'],
            maxLength: MAX_FACT_UNIT_ID_CHARS
          },
          block_ids: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_FACT_BLOCK_REFS,
            items: { type: 'string', maxLength: MAX_FACT_BLOCK_ID_CHARS }
          }
        }
      }
    },
    professional_summary: {
      type: 'object',
      additionalProperties: false,
      required: ['profile', 'experience', 'education', 'skills', 'certifications_languages', 'additional'],
      properties: Object.fromEntries([
        'profile', 'experience', 'education', 'skills', 'certifications_languages', 'additional'
      ].map((section) => [section, {
        type: 'array',
        maxItems: 12,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'fact_ids'],
          properties: {
            text: { type: 'string', minLength: 1, maxLength: 900 },
            fact_ids: {
              type: 'array',
              minItems: 1,
              maxItems: 8,
              items: { type: 'string', pattern: '^x[1-9][0-9]*
, maxLength: 40 },
          category: { type: 'string', enum: FACT_CATEGORIES },
          field: { type: 'string', enum: FACT_FIELDS },
          value: { type: 'string', minLength: 1, maxLength: MAX_FACT_VALUE_CHARS },
          profile_value: {
            type: ['string', 'null'],
            minLength: 1,
            maxLength: MAX_FACT_VALUE_CHARS
          },
          status: { type: 'string', enum: ['explicit', 'ambiguous'] },
          unit_id: {
            type: ['string', 'null'],
            maxLength: MAX_FACT_UNIT_ID_CHARS
          },
          block_ids: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_FACT_BLOCK_REFS,
            items: { type: 'string', maxLength: MAX_FACT_BLOCK_ID_CHARS }
          }
        }
      }
    }
  }
} as const;
, maxLength: 40 }
            }
          }
        }
      }]))
    }
  }
} as const;
, maxLength: 40 },
          category: { type: 'string', enum: FACT_CATEGORIES },
          field: { type: 'string', enum: FACT_FIELDS },
          value: { type: 'string', minLength: 1, maxLength: MAX_FACT_VALUE_CHARS },
          profile_value: {
            type: ['string', 'null'],
            minLength: 1,
            maxLength: MAX_FACT_VALUE_CHARS
          },
          status: { type: 'string', enum: ['explicit', 'ambiguous'] },
          unit_id: {
            type: ['string', 'null'],
            maxLength: MAX_FACT_UNIT_ID_CHARS
          },
          block_ids: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_FACT_BLOCK_REFS,
            items: { type: 'string', maxLength: MAX_FACT_BLOCK_ID_CHARS }
          }
        }
      }
    }
  }
} as const;
