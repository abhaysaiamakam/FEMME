import { describe, expect, it } from 'vitest';

import { align } from '../alignment.js';
import type { ExtractedDomain } from '../cross-condition-data-layer.service.js';
import { datasetProblems } from '../dataset-validation.js';
import type { CxiDataset, DatasetHeader, SourceRow } from '../dataset.types.js';
import { READABLE_DOMAINS } from '../domain-registry.js';
import { datasetFingerprint } from '../fingerprint.js';
import { normaliseRow } from '../record-normalisation.js';

const WINDOW = { from: '2026-03-01', to: '2026-06-30' };
const TODAY = '2026-07-01';
const header = (window = WINDOW, evaluationDate = TODAY): DatasetHeader => ({
  contract: 'cxi-dataset/1', layerVersion: 1, window, evaluationDate, versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null,
});
const trust = (id: string) => ({ id, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });

/** The domains, as the extraction hands them on: every readable domain, the rows given for some. */
function domains(rows: Record<string, SourceRow[]>): ExtractedDomain[] {
  return READABLE_DOMAINS.map((domain) => {
    const own = (rows[domain.key] ?? []).map((row, index) => ({ ...trust(typeof row.id === 'string' ? row.id : `${domain.key}-${index}`), ...row }));
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ' as const, reason: null, read: own.length, kept: own.length, excluded: {} },
      rows: own,
      records: own.map((row) => normaliseRow(domain, row)),
    };
  });
}
const run = (rows: Record<string, SourceRow[]>, window = WINDOW, evaluationDate = TODAY, limit?: number): CxiDataset =>
  align({ header: header(window, evaluationDate), domains: domains(rows), ...(limit === undefined ? {} : { limit }) });

const day = (id: string, on: string, extra: SourceRow = {}): SourceRow => ({ id, type: 'WEIGHT', value: 60, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: on, measuredPrecision: 'DAY', ...extra });
const ids = (dataset: CxiDataset) => dataset.observations.map((item) => item.source.id);

describe('placement in the window', () => {
  it('keeps both end days of the window and counts what lies outside', () => {
    const out = run({ measurements: [day('before', '2026-02-28'), day('first', '2026-03-01'), day('last', '2026-06-30'), day('after', '2026-07-01')] });
    expect(ids(out)).toEqual(['first', 'last']);
    expect(out.quality.placement.measurements).toMatchObject({ included: 2, outsideWindow: 2, unusableDate: 0, cutByLimit: 0, first: '2026-03-01', last: '2026-06-30', precisions: { DAY: 2 } });
    expect(datasetProblems(out)).toEqual([]);
  });

  it('a month overlapping the window stays a month; one wholly outside is left out', () => {
    const month = (id: string, on: string): SourceRow => day(id, on, { measuredPrecision: 'MONTH' });
    const out = run({ measurements: [month('feb', '2026-02-01'), month('mar', '2026-03-01'), month('jun', '2026-06-01'), month('jul', '2026-07-01')] });
    expect(ids(out)).toEqual(['mar', 'jun']);
    for (const item of out.observations) {
      expect(item.time).toMatchObject({ precision: 'MONTH' });
      expect(item.time).not.toHaveProperty('day');
      expect(item.flags).toContain('COARSE_DATE');
    }
  });

  it('a year overlapping the window stays a year, with no month or day', () => {
    const year = (id: string, on: string): SourceRow => day(id, on, { measuredPrecision: 'YEAR' });
    const out = run({ measurements: [year('y2025', '2025-01-01'), year('y2026', '2026-01-01'), year('y2027', '2027-01-01')] });
    expect(ids(out)).toEqual(['y2026']);
    expect(out.observations[0].time).toEqual({ precision: 'YEAR', year: 2026 });
  });

  it('a record with no usable date is left out and counted, not placed', () => {
    const out = run({ measurements: [day('unknown', '2026-04-01', { measuredPrecision: 'UNKNOWN', measuredOn: null }), day('none', '2026-04-01', { measuredPrecision: null, measuredOn: null }), day('ok', '2026-04-02')] });
    expect(ids(out)).toEqual(['ok']);
    expect(out.quality.placement.measurements.unusableDate).toBe(2);
    expect(out.quality.unusableDates).toBe(2);
  });

  it('places an instant by the civil day of its own capture zone, so the same instant in two zones is on two days', () => {
    const at = (id: string, zone: string): SourceRow => ({ ...day(id, '2026-04-01'), measuredAt: '2026-03-31T20:00:00', measuredPrecision: 'DATETIME', measuredOn: null, measuredTimeZone: zone, measuredTimeZoneSource: 'REQUEST' });
    const out = run({ measurements: [at('india', 'Asia/Kolkata'), at('newyork', 'America/New_York')] });
    const byId = Object.fromEntries(out.observations.map((item) => [item.source.id, item.time]));
    expect(byId.india).toMatchObject({ day: '2026-04-01', zone: 'Asia/Kolkata' });
    expect(byId.newyork).toMatchObject({ day: '2026-03-31', zone: 'America/New_York' });
  });

  it('an instant with no zone is placed on its UTC day and flagged, and a window edge uses that day', () => {
    const noZone: SourceRow = { ...day('z', '2026-03-01'), measuredAt: '2026-02-28T23:30:00', measuredPrecision: 'DATETIME', measuredOn: null, measuredTimeZone: null, measuredTimeZoneSource: 'NOT_CAPTURED' };
    const out = run({ measurements: [noZone] });
    expect(out.observations).toHaveLength(0);
    expect(out.quality.placement.measurements.outsideWindow).toBe(1);
    const inside = run({ measurements: [{ ...noZone, measuredAt: '2026-03-01T00:30:00' }] });
    expect(inside.observations[0].flags).toContain('ZONE_NOT_CAPTURED');
  });

  it('a laboratory result is placed by collection, else by report date and says so', () => {
    const lab = (id: string, extra: SourceRow): SourceRow => ({ id, testName: 'x', testMapping: 'UNMAPPED', value: 1, unit: null, ...extra });
    const out = run({
      'laboratory-results': [
        lab('both', { collectedOn: '2026-04-01', collectedPrecision: 'DAY', reportedOn: '2026-04-09', reportedPrecision: 'DAY' }),
        lab('reported', { collectedPrecision: 'UNKNOWN', reportedOn: '2026-04-09', reportedPrecision: 'DAY' }),
        lab('neither', { collectedPrecision: 'UNKNOWN', reportedPrecision: 'UNKNOWN' }),
      ],
    });
    const byId = Object.fromEntries(out.observations.map((item) => [item.source.id, item]));
    expect(byId.both.time).toEqual({ precision: 'DAY', day: '2026-04-01' });
    expect(byId.both.flags).not.toContain('REPORTED_DATE_USED');
    expect(byId.reported.time).toEqual({ precision: 'DAY', day: '2026-04-09' });
    expect(byId.reported.flags).toContain('REPORTED_DATE_USED');
    expect(byId.neither).toBeUndefined();
    expect(out.quality.placement['laboratory-results'].unusableDate).toBe(1);
  });

  it('a dose is placed when taken, else when it was due', () => {
    const dose = (id: string, extra: SourceRow): SourceRow => ({ id, medicationId: 'm', status: 'TAKEN', reportedDoseAmount: null, ...extra });
    const out = run({ 'medication-doses': [dose('taken', { takenAt: '2026-04-01T08:00:00', scheduledFor: '2026-03-31T08:00:00' }), dose('missed', { takenAt: null, scheduledFor: '2026-04-02T08:00:00', status: 'MISSED' }), dose('none', { takenAt: null, scheduledFor: null })] });
    const byId = Object.fromEntries(out.observations.map((item) => [item.source.id, item.time]));
    expect(byId.taken).toMatchObject({ day: '2026-04-01' });
    expect(byId.missed).toMatchObject({ day: '2026-04-02' });
    expect(byId.none).toBeUndefined();
  });

  it('an episode with an end date keeps its end', () => {
    const out = run({ symptoms: [{ id: 's', name: 'x', termMapping: 'UNMAPPED', startedOn: '2026-04-01', startedPrecision: 'DAY', endedOn: '2026-04-03', endedPrecision: 'DAY' }] });
    expect(out.observations[0].ended).toEqual({ precision: 'DAY', day: '2026-04-03' });
  });
});

describe('spans stay spans, and an open end is never closed by guessing', () => {
  const condition = (id: string, extra: SourceRow): SourceRow => ({ id, name: 'x', termMapping: 'UNMAPPED', status: 'ACTIVE', ...extra });
  const spanIds = (dataset: CxiDataset) => dataset.spans.map((item) => item.source.id);

  it('a closed span that overlaps the window is kept with both ends; one that ended before it is not', () => {
    const out = run({
      conditions: [
        condition('inside', { diagnosedOn: '2026-01-01', diagnosedPrecision: 'DAY', resolvedOn: '2026-04-01', resolvedPrecision: 'DAY', status: 'RESOLVED' }),
        condition('over', { diagnosedOn: '2025-01-01', diagnosedPrecision: 'DAY', resolvedOn: '2025-12-31', resolvedPrecision: 'DAY', status: 'RESOLVED' }),
      ],
    });
    expect(spanIds(out)).toEqual(['inside']);
    expect(out.spans[0].end).toEqual({ precision: 'DAY', day: '2026-04-01' });
    expect(out.quality.placement.conditions.outsideWindow).toBe(1);
  });

  it('an ongoing span with no end is open, reaches the evaluation date, and is kept for a later window', () => {
    const out = run({ conditions: [condition('open', { diagnosedOn: '2020-01-01', diagnosedPrecision: 'YEAR' })] });
    expect(out.spans[0]).toMatchObject({ end: null, start: { precision: 'YEAR', year: 2020 } });
    expect(out.spans[0].flags).toEqual(expect.arrayContaining(['OPEN_ENDED', 'COARSE_DATE']));
    // open means it was still going on: a window before it began does not include it
    const early = run({ conditions: [condition('open', { diagnosedOn: '2026-05-01', diagnosedPrecision: 'DAY' })] }, { from: '2026-01-01', to: '2026-02-28' });
    expect(early.spans).toHaveLength(0);
  });

  it('a span that is not ongoing and has no end date is not open: its end is not recorded, and it is a point', () => {
    const resolved = condition('r', { diagnosedOn: '2026-04-01', diagnosedPrecision: 'DAY', status: 'RESOLVED' });
    const out = run({ conditions: [resolved] });
    expect(out.spans[0].flags).toContain('END_NOT_RECORDED');
    expect(out.spans[0].flags).not.toContain('OPEN_ENDED');
    // it is not stretched to the evaluation date: a window after its start does not include it
    expect(run({ conditions: [resolved] }, { from: '2026-05-01', to: '2026-06-30' }).spans).toHaveLength(0);
  });

  it('a span with no start is kept only when it has an end, or is ongoing and the window reaches the evaluation date', () => {
    const noStart = (id: string, extra: SourceRow) => condition(id, { diagnosedPrecision: 'UNKNOWN', ...extra });
    const out = run({
      conditions: [
        noStart('ended', { resolvedOn: '2026-04-01', resolvedPrecision: 'DAY', status: 'RESOLVED' }),
        noStart('ongoing', {}),
        noStart('nothing', { status: 'RESOLVED' }),
      ],
    }, { from: '2026-03-01', to: TODAY });
    expect(spanIds(out).sort()).toEqual(['ended', 'ongoing']);
    expect(out.spans.every((span) => span.start === null && span.flags.includes('START_NOT_RECORDED'))).toBe(true);
    expect(out.quality.placement.conditions.unusableDate).toBe(1);
    // a past window cannot say an undated ongoing condition was there
    expect(run({ conditions: [noStart('ongoing', {})] }, WINDOW).spans).toHaveLength(0);
    expect(datasetProblems(out)).toEqual([]);
  });

  it('medication courses, schedules, cycles, pregnancy and contraception are spans with their own ongoing rules', () => {
    const out = run({
      medications: [{ id: 'med', name: 'x', status: 'ACTIVE', startedOn: '2026-04-01', startedPrecision: 'DAY', doseAmount: null }, { id: 'med2', name: 'y', status: 'COMPLETED', startedOn: '2026-04-01', startedPrecision: 'DAY', doseAmount: null }],
      'medication-schedules': [{ id: 'sch', medicationId: 'med', frequencyType: 'DAILY', timesOfDay: [], daysOfWeek: [], startsAt: '2026-04-01T00:00:00', endsAt: null, timezone: 'Asia/Kolkata', isActive: true }],
      cycles: [{ id: 'cy', periodStart: '2026-04-05', periodEnd: null }, { id: 'cy2', periodStart: '2026-04-05', periodEnd: '2026-04-09' }],
      pregnancy: [{ id: 'pg', status: 'ONGOING', startedOn: '2026-04-01', startedPrecision: 'MONTH' }],
      contraception: [{ id: 'ct', method: 'CONDOM', isCurrent: false, startedOn: '2026-04-01', startedPrecision: 'DAY', endedPrecision: null }],
    });
    const flagsOf = (id: string) => out.spans.find((span) => span.source.id === id)!.flags;
    expect(flagsOf('med')).toContain('OPEN_ENDED');
    expect(flagsOf('med2')).toContain('END_NOT_RECORDED');
    expect(flagsOf('sch')).toContain('OPEN_ENDED');
    expect(flagsOf('cy')).toContain('END_NOT_RECORDED');
    expect(flagsOf('cy2')).not.toEqual(expect.arrayContaining(['OPEN_ENDED', 'END_NOT_RECORDED']));
    expect(flagsOf('pg')).toEqual(expect.arrayContaining(['OPEN_ENDED', 'COARSE_DATE']));
    expect(flagsOf('ct')).toContain('END_NOT_RECORDED');
    expect(out.spans.find((span) => span.source.id === 'sch')!.start).toMatchObject({ zone: 'Asia/Kolkata', day: '2026-04-01' });
    expect(datasetProblems(out)).toEqual([]);
  });
});

describe('what describes her is a state: never cut by the window', () => {
  it('an empty profile or history says nothing and is left out, counted', () => {
    const out = run({ profile: [{ id: 'p', birthDate: null }], 'reproductive-history': [{ id: 'r', menarcheAgeYears: null, menarcheOn: null, menarchePrecision: null }] });
    expect(out.observations).toEqual([]);
    expect(out.quality.placement.profile.unusableDate).toBe(1);
    expect(out.quality.placement['reproductive-history'].unusableDate).toBe(1);
  });

  it('birth date, history and family history are kept whatever the window, with a time or none', () => {
    const out = run({
      profile: [{ id: 'p', birthDate: '1990-05-01' }],
      'family-history': [{ id: 'f', relative: 'MOTHER', conditionText: 'diabetes', onsetAgeYears: 50 }],
      allergies: [{ id: 'a', substance: 'x', category: 'MEDICATION', assertion: 'CONFIRMED', onsetOn: '2010-01-01', onsetPrecision: 'YEAR' }],
      'reproductive-history': [{ id: 'r', menarcheAgeYears: 13, menarcheOn: null, menarchePrecision: 'UNKNOWN' }],
    });
    const byId = Object.fromEntries(out.observations.map((item) => [item.source.id, item]));
    expect(byId.p.time).toEqual({ precision: 'DAY', day: '1990-05-01' });
    expect(byId.f.time).toBeNull();
    expect(byId.a.time).toEqual({ precision: 'YEAR', year: 2010 });
    expect(byId.r.time).toBeNull();
    expect(datasetProblems(out)).toEqual([]);
  });
});

describe('order, limit and determinism', () => {
  const many = (count: number, perDay: number): SourceRow[] =>
    Array.from({ length: count }, (_, i) => day(`m${String(i).padStart(3, '0')}`, `2026-03-${String(1 + Math.floor(i / perDay)).padStart(2, '0')}`));

  it('does not depend on the order the rows were read', () => {
    const rows = many(12, 3);
    const forward = run({ measurements: rows, symptoms: [{ id: 's', name: 'x', termMapping: 'UNMAPPED', startedOn: '2026-03-02', startedPrecision: 'DAY' }] });
    const reversed = run({ symptoms: [{ id: 's', name: 'x', termMapping: 'UNMAPPED', startedOn: '2026-03-02', startedPrecision: 'DAY' }], measurements: [...rows].reverse() });
    const scramble = (row: SourceRow) => ((typeof row.id === 'string' ? row.id.charCodeAt(2) : 0) * 7) % 5;
    const shuffled = run({ measurements: [...rows].sort((a, b) => scramble(a) - scramble(b)) });
    expect(reversed.observations.map((item) => item.source.id)).toEqual(forward.observations.map((item) => item.source.id));
    expect(datasetFingerprint(reversed)).toBe(datasetFingerprint(forward));
    expect(shuffled.observations.filter((item) => item.domain === 'measurements').map((item) => item.source.id)).toEqual(forward.observations.filter((item) => item.domain === 'measurements').map((item) => item.source.id));
  });

  it('is ordered by day, then domain, kind and id', () => {
    const out = run({ measurements: [day('b', '2026-04-02'), day('a', '2026-04-02'), day('c', '2026-04-01')] });
    expect(ids(out)).toEqual(['c', 'a', 'b']);
  });

  it('cuts at the limit by whole days, the oldest first, keeps the newest, and says so', () => {
    const out = run({ measurements: many(12, 3) }, WINDOW, TODAY, 7);
    // four days of three: the two newest whole days fit (6), a third would make 9
    expect(out.observations).toHaveLength(6);
    expect(out.observations[0].time).toMatchObject({ day: '2026-03-03' });
    expect(out.observations.at(-1)!.time).toMatchObject({ day: '2026-03-04' });
    expect(out.quality.truncated).toBe(true);
    expect(out.quality.effectiveWindow).toEqual({ from: '2026-03-03', to: WINDOW.to });
    expect(out.quality.placement.measurements).toMatchObject({ included: 6, cutByLimit: 6, first: '2026-03-03' });
    expect(datasetProblems(out)).toEqual([]);
  });

  it('never cuts something still going on for having started long ago', () => {
    const out = run({
      measurements: many(12, 3),
      conditions: [{ id: 'ongoing', name: 'x', termMapping: 'UNMAPPED', status: 'ACTIVE', diagnosedOn: '2020-01-01', diagnosedPrecision: 'YEAR' }],
    }, WINDOW, TODAY, 4);
    expect(out.spans.map((span) => span.source.id)).toEqual(['ongoing']);
    expect(out.observations).toHaveLength(3);
    expect(datasetProblems(out)).toEqual([]);
  });

  it('cuts a course that ended long ago before a newer record', () => {
    const out = run({
      measurements: [day('new', '2026-06-01')],
      conditions: [{ id: 'old', name: 'x', termMapping: 'UNMAPPED', status: 'RESOLVED', diagnosedOn: '2026-03-02', diagnosedPrecision: 'DAY', resolvedOn: '2026-03-09', resolvedPrecision: 'DAY' }],
    }, WINDOW, TODAY, 1);
    expect(out.spans).toEqual([]);
    expect(ids(out)).toEqual(['new']);
    expect(out.quality.effectiveWindow).toEqual({ from: '2026-03-10', to: WINDOW.to });
  });

  it('is not truncated at exactly the limit', () => {
    const out = run({ measurements: many(6, 3) }, WINDOW, TODAY, 6);
    expect(out.quality.truncated).toBe(false);
    expect(out.quality.effectiveWindow).toEqual(WINDOW);
    expect(out.observations).toHaveLength(6);
  });

  it('a state is never cut, and uses up its share of the limit', () => {
    const out = run({ measurements: many(12, 3), profile: [{ id: 'p', birthDate: '1990-05-01' }] }, WINDOW, TODAY, 7);
    expect(out.observations.some((item) => item.source.id === 'p')).toBe(true);
    expect(out.observations.filter((item) => item.domain === 'measurements')).toHaveLength(6);
    // the state's share matters at a day boundary: nine would hold three whole days, eight hold two
    const nine = run({ measurements: many(12, 3), profile: [{ id: 'p', birthDate: '1990-05-01' }] }, WINDOW, TODAY, 9);
    expect(nine.observations.filter((item) => item.domain === 'measurements')).toHaveLength(6);
    const tight = run({ measurements: many(12, 3), profile: [{ id: 'p', birthDate: '1990-05-01' }] }, WINDOW, TODAY, 4);
    expect(tight.observations.filter((item) => item.domain === 'measurements')).toHaveLength(3);
    expect(tight.observations.some((item) => item.source.id === 'p')).toBe(true);
    expect(tight.observations.filter((item) => item.domain === 'measurements').map((item) => item.source.id)).toEqual(['m009', 'm010', 'm011']);
  });

  it('when even the newest day is over the limit it keeps what fits of that day, in order, and says so', () => {
    const out = run({ measurements: many(6, 6) }, WINDOW, TODAY, 2);
    expect(ids(out)).toEqual(['m000', 'm001']);
    expect(out.quality.truncated).toBe(true);
    expect(out.quality.effectiveWindow).toEqual({ from: '2026-03-01', to: WINDOW.to });
    expect(datasetProblems(out)).toEqual([]);
  });

  it('a month or year reaching past the window never leaves a covered window that starts after it ends', () => {
    const window = { from: '2026-03-01', to: '2026-03-15' };
    const month = (id: string): SourceRow => day(id, '2026-03-01', { measuredPrecision: 'MONTH' });
    const whole = run({ measurements: [month('a'), month('b'), month('c')] }, window, TODAY, 2);
    expect(whole.quality.effectiveWindow).toEqual({ from: '2026-03-15', to: '2026-03-15' });
    expect(datasetProblems(whole)).toEqual([]);
    const later = run({ measurements: [day('y', '2026-01-01', { measuredPrecision: 'YEAR' }), month('a'), day('d', '2026-03-10')] }, window, TODAY, 1);
    expect(ids(later)).toEqual(['y']);
    expect(later.quality.effectiveWindow).toEqual({ from: '2026-03-15', to: '2026-03-15' });
    expect(datasetProblems(later)).toEqual([]);
  });

  it('places a state in the order of its own date, among the events', () => {
    const out = run({
      measurements: [day('early', '2026-03-05'), day('late', '2026-04-20')],
      allergies: [{ id: 'allergy', substance: 'x', category: 'MEDICATION', assertion: 'CONFIRMED', onsetOn: '2026-04-10', onsetPrecision: 'DAY' }],
    });
    expect(ids(out)).toEqual(['early', 'allergy', 'late']);
  });

  it('an empty dataset is sound', () => {
    const out = run({});
    expect(out.observations).toEqual([]);
    expect(out.spans).toEqual([]);
    expect(out.quality.truncated).toBe(false);
    expect(datasetProblems(out)).toEqual([]);
  });

  it('reports the precision mix and range of what stayed', () => {
    const out = run({ measurements: [day('a', '2026-03-05'), day('b', '2026-04-01', { measuredPrecision: 'MONTH' })] });
    expect(out.quality.placement.measurements).toMatchObject({ precisions: { DAY: 1, MONTH: 1 }, first: '2026-03-05', last: '2026-04-30' });
  });

  it('a domain that was not read has no placement', () => {
    const base = domains({});
    base[0] = { ...base[0], report: { ...base[0].report, status: 'DENIED', reason: 'SCOPE_NOT_GRANTED', read: 0, kept: 0 }, rows: [], records: [] };
    const out = align({ header: header(), domains: base });
    expect(out.quality.placement.profile).toBeUndefined();
    expect(datasetProblems(out)).toEqual([]);
  });
});
