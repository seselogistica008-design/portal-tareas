/* Validación local de la respuesta de hechos. La evidencia textual se
   reconstruye desde el documento; nunca se acepta texto del proveedor. */

import { AiError } from '../../errors.ts';
import type { DocumentBlock, DocumentSection, ReconstructedDocument } from '../document.ts';
import {
  CATEGORIES_WITH_REQUIRED_UNIT,
  FACT_CATEGORIES,
  FACT_CATEGORY_FIELDS,
  MAX_FACTS,
  MAX_FACT_BLOCK_ID_CHARS,
  MAX_FACT_BLOCK_REFS,
  MAX_FACT_UNIT_ID_CHARS,
  MAX_FACT_VALUE_CHARS
} from './types.ts';
import type { CvFact, CvFactEvidence, FactCategory, FactStatus } from './types.ts';

const TOP_LEVEL_KEYS = ['facts'];
const FACT_KEYS = ['category', 'field', 'value', 'status', 'unit_id', 'block_ids'];

function fail(): never {
  throw new AiError('schema_invalid');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(record);
  return keys.length === allowed.length && keys.every((key) => allowed.includes(key));
}

function readString(value: unknown, maxLength: number, allowEmpty = false): string {
  if (typeof value !== 'string') fail();
  const text = value.trim();
  if (!allowEmpty && !text) fail();
  if (text.length > maxLength) fail();
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) fail();
  return text;
}

function readStatus(value: unknown): FactStatus {
  if (value !== 'explicit' && value !== 'ambiguous') fail();
  return value;
}

function readUnitId(value: unknown): string | null {
  if (value === null) return null;
  return readString(value, MAX_FACT_UNIT_ID_CHARS);
}

function readBlockIds(value: unknown): string[] {
  if (!Array.isArray(value)) fail();
  if (value.length < 1 || value.length > MAX_FACT_BLOCK_REFS) fail();
  const ids = value.map((id) => readString(id, MAX_FACT_BLOCK_ID_CHARS));
  if (new Set(ids).size !== ids.length) fail();
  return ids;
}

function evidenceText(block: DocumentBlock): string {
  if (block.text) return block.text;
  if (block.kind === 'table' && block.rows) {
    return block.rows.map((row) => row.join(' | ')).join('\n');
  }
  if (block.kind === 'list' && block.items) return block.items.join('\n');
  return '';
}

function normalizeEvidence(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('es');
}

function collectDocumentIndex(document: ReconstructedDocument) {
  const blocks = new Map<string, DocumentBlock>();
  for (const block of document.blocks) {
    if (!block.id) continue;
    if (blocks.has(block.id)) fail();
    blocks.set(block.id, block);
  }

  const units = new Map<string, { blockIds: string[] }>();
  for (const unit of document.units) {
    if (!unit.id || units.has(unit.id)) fail();
    units.set(unit.id, { blockIds: unit.blockIds });
  }

  const sections = new Map<string, DocumentSection>();
  for (const section of document.sections) {
    for (const block of section.blocks) {
      if (block.id && !sections.has(block.id)) sections.set(block.id, section);
    }
  }

  return { blocks, units, sections };
}

export function validateFactsResponse(
  value: unknown,
  document: ReconstructedDocument
): CvFact[] {
  if (!isRecord(value) || !hasExactKeys(value, TOP_LEVEL_KEYS)) fail();
  if (!Array.isArray(value.facts)) fail();
  if (value.facts.length > MAX_FACTS) fail();

  const index = collectDocumentIndex(document);
  const seen = new Set<string>();
  const facts: CvFact[] = [];

  for (const raw of value.facts) {
    if (!isRecord(raw) || !hasExactKeys(raw, FACT_KEYS)) fail();

    const category = raw.category;
    if (typeof category !== 'string' || !FACT_CATEGORIES.includes(category as FactCategory)) {
      fail();
    }
    const factCategory = category as FactCategory;

    const field = readString(raw.field, 80);
    if (!FACT_CATEGORY_FIELDS[factCategory].includes(field)) fail();

    const factValue = readString(raw.value, MAX_FACT_VALUE_CHARS);
    const status = readStatus(raw.status);
    const unitId = readUnitId(raw.unit_id);
    const blockIds = readBlockIds(raw.block_ids);

    const referenced: DocumentBlock[] = [];
    for (const blockId of blockIds) {
      const block = index.blocks.get(blockId);
      if (!block) fail();
      referenced.push(block);
    }

    if (unitId !== null) {
      const unit = index.units.get(unitId);
      if (!unit) fail();
      for (const blockId of blockIds) {
        if (!unit.blockIds.includes(blockId)) fail();
      }
    } else if (CATEGORIES_WITH_REQUIRED_UNIT.includes(factCategory)) {
      fail();
    }

    const evidence: CvFactEvidence[] = referenced.map((block) => {
      const text = evidenceText(block);
      if (!text) fail();
      return {
        blockId: block.id as string,
        page: block.page,
        section: index.sections.get(block.id as string)?.title || null,
        text
      };
    });

    const supportedText = normalizeEvidence(evidence.map((entry) => entry.text).join(' '));
    if (!supportedText.includes(normalizeEvidence(factValue))) fail();

    const duplicateKey = [
      factCategory,
      field,
      factValue.toLocaleLowerCase('es'),
      status,
      unitId || '',
      blockIds.slice().sort().join(',')
    ].join('|');
    if (seen.has(duplicateKey)) continue;
    seen.add(duplicateKey);

    facts.push({
      id: `f${facts.length + 1}`,
      category: factCategory,
      field,
      value: factValue,
      status,
      unitId,
      blockIds,
      evidence
    });
  }

  return facts;
}
