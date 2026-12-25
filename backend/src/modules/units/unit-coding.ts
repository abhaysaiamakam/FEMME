import { resolveUnit } from './unit-conversion.js';
import type { UnitStatus } from './unit-registry.js';

/** What is stored beside a unit text (M2.3): the UCUM code and how it was reached. The text itself is never replaced. */
export interface UnitCoding {
  unitCode: string | null;
  unitMapping: UnitStatus;
}

/** Reads a unit text against the registry, optionally inside one quantity kind. Unknown text is flagged, never refused here. */
export function codeUnit(text: string, kind?: string): UnitCoding {
  const { status, unit } = resolveUnit(text, kind === undefined ? {} : { kind });
  return { unitCode: unit ? unit.code : null, unitMapping: status };
}

/** For an optional unit: no unit reported means no coding at all (not "unmapped"). */
export function codeOptionalUnit(text: string | null | undefined): { unitCode: string | null; unitMapping: UnitStatus | null } {
  if (text === null || text === undefined) return { unitCode: null, unitMapping: null };
  return codeUnit(text);
}
