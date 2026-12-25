import type { AnalysisRunInput, CollectedTable, JsonObject } from '../findings/analysis-definition.js';
import { SECTIONS } from '../health-profile/sections/section-definitions.js';

/** The route's limits (contracts/intelligence/reproductive-analysis.request.json). */
export const MAX_CYCLE_RECORDS = 500;

/** Columns the analysis reads. Free text (cycle notes, method details) is never read, so never sent or hashed. */
export const CYCLE_COLUMNS = ['id', 'periodStart', 'periodEnd', 'bleedingIntensity', 'source', 'verification'] as const;
export const PREGNANCY_COLUMNS = ['id', 'status', 'startedOn', 'endedOn'] as const;
export const CONTRACEPTION_COLUMNS = ['id', 'method', 'startedOn', 'endedOn'] as const;

/** The column saying how precise a contraception stop date is, named by the section's own definition. */
export const CONTRACEPTION_END_PRECISION = SECTIONS.contraception.dates.find((item) => item.field === 'endedOn')!.precisionColumn;

/** Methods acting through hormones, as the service names them (R-57). */
export const HORMONAL_METHODS: ReadonlySet<string> = new Set(['COMBINED_PILL', 'PROGESTOGEN_ONLY_PILL', 'HORMONAL_IUD', 'IMPLANT', 'INJECTION', 'PATCH', 'VAGINAL_RING']);

/** The engine's context codes for each recorded method; anything it has no code for is OTHER. */
const METHOD_CODE: Record<string, string> = {
  COMBINED_PILL: 'COMBINED_PILL',
  PROGESTOGEN_ONLY_PILL: 'PROGESTOGEN_ONLY_PILL',
  HORMONAL_IUD: 'HORMONAL_IUD',
  COPPER_IUD: 'COPPER_IUD',
  IMPLANT: 'IMPLANT',
  INJECTION: 'INJECTION',
  PATCH: 'PATCH',
  VAGINAL_RING: 'VAGINAL_RING',
};

const isString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const rowsOf = (input: AnalysisRunInput, table: string): JsonObject[] => input.tables.find((item: CollectedTable) => item.table === table)?.rows ?? [];

export interface ReproductiveRequest {
  /** The exact bytes sent; their SHA-256 must come back as `request_sha256`. */
  body: Buffer;
  cycleRecordIds: string[];
}

/**
 * Builds the minimal request the engine needs from what the analysis read (plan §3.2): the most recent cycle
 * records, whether a pregnancy is ongoing, and which contraception is active on the analysis date. No names, no
 * notes, no document data. The bytes are deterministic: same input, same body.
 */
export function buildReproductiveRequest(input: AnalysisRunInput): ReproductiveRequest {
  const cycles = rowsOf(input, 'CycleRecord')
    .filter((row) => isString(row.id) && isString(row.periodStart))
    .sort((a, b) => (text(a.periodStart) + text(a.id) < text(b.periodStart) + text(b.id) ? -1 : 1))
    .slice(-MAX_CYCLE_RECORDS);

  const cycleHistory = cycles.map((row) => ({
    id: text(row.id),
    period_start: text(row.periodStart),
    ...(isString(row.periodEnd) ? { period_end: row.periodEnd } : {}),
    ...(isString(row.bleedingIntensity) ? { bleeding_intensity: row.bleedingIntensity } : {}),
    source: text(row.source),
    verification: text(row.verification),
  }));

  const today = input.evaluationDate;
  const ongoingPregnancy = rowsOf(input, 'Pregnancy').some((row) => row.status === 'ONGOING');
  const active = new Set<string>();
  for (const row of rowsOf(input, 'ContraceptionPeriod')) {
    const started = isString(row.startedOn) ? row.startedOn : null;
    const ended = isString(row.endedOn) ? row.endedOn : null;
    if ((started === null || started <= today) && (ended === null || ended >= today)) {
      active.add(METHOD_CODE[text(row.method)] ?? 'OTHER');
    }
  }

  const request = {
    schema_version: '1.0',
    analysis_date: today,
    cycle_history: cycleHistory,
    observations: [],
    context: { ongoing_pregnancy: ongoingPregnancy, active_contraception: [...active].sort() },
  };
  return { body: Buffer.from(JSON.stringify(request), 'utf8'), cycleRecordIds: cycleHistory.map((record) => record.id) };
}
