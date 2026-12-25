import { DATA_RIGHTS_REGISTRY, NOT_COLLECTED_YET } from './data-rights.registry.js';

/** The data inventory (GOV-015, SEC-071), written from the registry so that the two cannot differ. */
export function renderDataInventory(): string {
  const rows = Object.entries(DATA_RIGHTS_REGISTRY)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([table, entry]) => {
      const exported = entry.export === 'INCLUDED' ? 'yes' : `no: ${entry.export.excluded}`;
      return `| ${table} | ${entry.holds} | ${entry.sensitivity} | ${exported} | ${entry.erasure} | ${entry.retention} |`;
    });
  return [
    '# Data inventory',
    '',
    'Generated from `backend/src/modules/data-rights/data-rights.registry.ts`; do not edit by hand. A test fails when this file differs.',
    '',
    'Export, deletion and the retention purge follow these columns (M2.7). Periods per category are in `backend/src/modules/data-rights/retention/retention.policies.ts`; they are **owner-approved placeholders, not legally reviewed**, and no legal basis is established (R-27, M6.4). Backups would keep erased data until they expire; none exist yet (M6.2). Uploaded files and export archives are unencrypted until M5.1 (R-06). **No data owner is named per table** (GOV-015, owner to decide).',
    '',
    'Erasure: CASCADE removed with the account row; ANONYMISE row kept, her identifier cleared; EXPLICIT the deletion workflow must remove it; RETAIN kept on purpose; NOT_HERS holds nothing about a patient.',
    '',
    `Tables: ${rows.length}. Categories of DAT-031 for which nothing is collected yet: ${NOT_COLLECTED_YET.join(', ')}.`,
    '',
    'The AI conversation, message, memory and setting tables exist since M13.1 and are in her export and her deletion, but nothing in production writes a conversation until the assistant is built (M13.4); AI conversations therefore stay listed above as not yet collected.',
    '',
    '| Table | Holds | Sensitivity | In her export | Erasure | Retention category |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
