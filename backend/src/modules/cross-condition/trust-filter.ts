import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { ExclusionReason, SourceRow } from './dataset.types.js';
import { REPRODUCTIVE_EVENT_SCOPE } from './domain-registry.js';

/**
 * Which records the data layer will not use, and why (plan D6). Pure: it looks at one row.
 *
 * Left out: a record she or a clinician **rejected**; a value **extracted from a document and not yet confirmed** (it is not
 * a record of hers until she confirms it, DOC-024); an allergy she **refuted**; a health event of the lifestyle kind (lifestyle
 * information is not read in version 1, M10.1 D5); and a health event of a reproductive category when that scope was not
 * granted. Everything else is kept with its provenance and verification label, so a later insight can say where it came from.
 *
 * Duplicates set aside by M2.4 are already left out by the findings reader (plan D12) and are not seen here.
 */
export function exclusionFor(table: string, row: SourceRow, grantedScopes: ReadonlySet<PermissionScope>): ExclusionReason | null {
  if (row.verification === 'REJECTED') return 'REJECTED';
  if (row.source === 'AI_EXTRACTED' && row.verification === 'UNVERIFIED') return 'UNCONFIRMED_EXTRACTION';
  if (table === 'Allergy' && row.assessment === 'REFUTED') return 'REFUTED';
  if (table === 'HealthEvent') {
    if (row.type === 'LIFESTYLE') return 'LIFESTYLE_POLICY';
    if (row.category != null && !grantedScopes.has(REPRODUCTIVE_EVENT_SCOPE)) return 'SCOPE_DENIED';
  }
  return null;
}
