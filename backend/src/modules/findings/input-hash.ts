import { canonicalize, sha256Hex } from './canonical-json.js';
import type { AnalysisRunInput } from './analysis-definition.js';

/**
 * The reproducibility hash of a calculation (plan §3.5, INT-007): SHA-256 of the canonical JSON of
 * the analysis identity, the exact rule versions, the evaluation date, the slot and every record read
 * with its values. The same inputs and versions always give the same hash; any changed input,
 * rule version or analysis version gives a different one.
 */
export function computeInputHash(analysis: { key: string; version: number }, input: AnalysisRunInput): string {
  return sha256Hex(
    canonicalize({
      analysis: { key: analysis.key, version: analysis.version },
      evaluationDate: input.evaluationDate,
      slot: { findingType: input.findingType, subjectKey: input.subjectKey },
      rules: [...input.rules]
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.version - b.version))
        .map((rule) => ({ key: rule.key, version: rule.version, definitionSha256: rule.definitionSha256, parameters: rule.parameters })),
      records: [...input.records]
        .sort((a, b) => (a.table + '\u0000' + a.id < b.table + '\u0000' + b.id ? -1 : 1))
        .map((record) => ({ table: record.table, id: record.id, revision: record.revision, fingerprint: record.fingerprint, values: record.values })),
      tables: [...input.tables]
        .sort((a, b) => (a.table < b.table ? -1 : 1))
        .map((table) => ({ table: table.table, fingerprint: table.fingerprint, rows: table.rows })),
    }),
  );
}
