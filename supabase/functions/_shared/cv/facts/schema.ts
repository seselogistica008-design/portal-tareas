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
  required: ['facts'],
  properties: {
    facts: {
      type: 'array',
      maxItems: MAX_FACTS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['category', 'field', 'value', 'profile_value', 'status', 'unit_id', 'block_ids'],
        properties: {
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
