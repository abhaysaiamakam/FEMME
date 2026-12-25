/**
 * What the cycle service says it used (M11.4, D3). Read from an answer that has already passed its contract check. A
 * trace that is not well formed, or names a record that was not sent, is dropped whole: the finding is still written and
 * its evidence says the records were not stated, rather than stating them wrongly.
 */
import type { ServiceTrace } from '../findings/evidence/types.js';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const CODE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const MAX = 20_000;

export function predictionTrace(response: unknown, sent: readonly string[]): ServiceTrace | null {
  const analysis = isObject(response) ? response.cycle_analysis : null;
  if (!isObject(analysis) || !Array.isArray(analysis.excluded_records) || analysis.excluded_records.length > MAX) return null;
  const ids = new Set(sent);
  const excluded: ServiceTrace['excluded'] = [];
  for (const item of analysis.excluded_records) {
    if (!isObject(item) || typeof item.record_id !== 'string' || !ids.has(item.record_id) || typeof item.reason !== 'string' || !CODE.test(item.reason)) return null;
    excluded.push({ table: 'CycleRecord', recordId: item.record_id, reason: item.reason });
  }
  return { counted: [], excluded };
}

const TABLES = { CYCLE: 'CycleRecord', OBSERVATION: 'ReproductiveObservation' } as const;
const COUNTS = ['cyclesConsidered', 'occurrences', 'evidenceRecords', 'evidenceObservations'];

export function patternsTrace(response: unknown, kind: string, sent: { cycleRecordIds: readonly string[]; observationIds: readonly string[] }): ServiceTrace | null {
  if (!isObject(response) || !Array.isArray(response.trace) || !Array.isArray(response.excluded_records)) return null;
  if (response.trace.length > MAX || response.excluded_records.length > MAX) return null;
  const ids = { CYCLE: new Set(sent.cycleRecordIds), OBSERVATION: new Set(sent.observationIds) };
  const counted: ServiceTrace['counted'] = [];
  for (const item of response.trace) {
    if (!isObject(item) || (item.record_type !== 'CYCLE' && item.record_type !== 'OBSERVATION')) return null;
    if (item.kind !== kind) continue;
    const { record_id: id, count, unit } = item;
    if (typeof id !== 'string' || !ids[item.record_type].has(id) || typeof count !== 'string' || !COUNTS.includes(count) || !Number.isSafeInteger(unit) || (unit as number) < 0) return null;
    counted.push({ table: TABLES[item.record_type], recordId: id, count, unit: unit as number });
  }
  const excluded: ServiceTrace['excluded'] = [];
  for (const item of response.excluded_records) {
    if (!isObject(item) || typeof item.record_id !== 'string' || !ids.CYCLE.has(item.record_id) || typeof item.reason !== 'string' || !CODE.test(item.reason)) return null;
    excluded.push({ table: 'CycleRecord', recordId: item.record_id, reason: item.reason });
  }
  return { counted, excluded };
}
