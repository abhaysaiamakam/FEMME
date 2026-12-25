import { DocumentType } from '../../generated/prisma/client.js';

export interface TypeSuggestion {
  type: DocumentType;
  level: 'STRONG' | 'WEAK';
  rulesVersion: string;
}

const SUGGESTIBLE = new Set<string>(Object.values(DocumentType).filter((type) => type !== DocumentType.OTHER));

/**
 * What the intelligence service suggests, if it is a suggestion we can hold (M5.2). Anything else is ignored:
 * a suggestion is optional, so a bad one never fails the extraction, and it can only ever name a known type.
 */
export function readTypeSuggestion(value: unknown): TypeSuggestion | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, level, rulesVersion } = value as Record<string, unknown>;
  if (typeof type !== 'string' || !SUGGESTIBLE.has(type)) return null;
  if (level !== 'STRONG' && level !== 'WEAK') return null;
  if (typeof rulesVersion !== 'string' || !/^[a-z0-9./-]{1,64}$/i.test(rulesVersion)) return null;
  return { type: type as DocumentType, level, rulesVersion };
}
