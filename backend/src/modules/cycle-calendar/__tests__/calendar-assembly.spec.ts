import { describe, expect, it } from 'vitest';

import { MAX_CALENDAR_DAYS, PHASE_MAPPING_VERSION, assembleCalendar, datesBetween, type CalendarInput, type EstimateRow, type EstimateType } from '../calendar-assembly.js';

const base: CalendarInput = {
  from: '2026-02-01', to: '2026-03-01', today: '2026-02-10',
  periods: [{ recordId: 'A', start: '2026-01-01', end: '2026-01-05' }, { recordId: 'B', start: '2026-01-29', end: '2026-02-02' }],
  latestPeriodRecordId: 'B', observations: [], estimates: [], pregnancyOngoing: false,
};
const estimate = (type: EstimateType, date: string, lower: string | null, upper: string | null, over: Partial<EstimateRow> = {}): EstimateRow => ({
  type, date, lower, upper, findingId: type.startsWith('FERTILE') || type === 'OVULATION' ? 'f-fertility' : 'f-next', findingStatus: 'CURRENT', engineVersion: 'engine-1', staleSince: null, ...over,
});
const withEstimates: CalendarInput = {
  ...base,
  estimates: [
    estimate('NEXT_PERIOD', '2026-02-26', '2026-02-24', '2026-02-28'),
    estimate('OVULATION', '2026-02-12', '2026-02-10', '2026-02-14'),
    estimate('FERTILE_WINDOW_START', '2026-02-07', '2026-02-06', '2026-02-08'),
    estimate('FERTILE_WINDOW_END', '2026-02-13', '2026-02-12', '2026-02-14'),
  ],
};
const day = (output: ReturnType<typeof assembleCalendar>, date: string) => output.days.find((item) => item.date === date)!;
const phases = (output: ReturnType<typeof assembleCalendar>, from: string, to: string) => datesBetween(from, to).map((date) => day(output, date).phase.label);

describe('the calendar window', () => {
  it('has one entry for every date from the first to the last, and marks only today', () => {
    const output = assembleCalendar(base);
    expect(output.days).toHaveLength(29);
    expect(output.days[0].date).toBe('2026-02-01');
    expect(output.days[28].date).toBe('2026-03-01');
    expect(output.days.filter((item) => item.isToday).map((item) => item.date)).toEqual(['2026-02-10']);
    expect(assembleCalendar({ ...base, today: '2030-01-01' }).days.some((item) => item.isToday)).toBe(false);
    expect(MAX_CALENDAR_DAYS).toBe(366);
  });

  it('counts a leap day and a year end correctly', () => {
    expect(datesBetween('2024-02-28', '2024-03-01')).toEqual(['2024-02-28', '2024-02-29', '2024-03-01']);
    expect(datesBetween('2025-12-30', '2026-01-02')).toEqual(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02']);
    expect(datesBetween('2026-05-05', '2026-05-05')).toEqual(['2026-05-05']);
  });
});

describe('what was recorded (REP-042: facts, apart from estimates)', () => {
  it('marks each day of a recorded period with its record and its day number, inclusive of both ends', () => {
    const output = assembleCalendar(base);
    expect(day(output, '2026-02-01').recorded).toEqual([{ kind: 'RECORDED', labelCode: 'RECORDED_PERIOD', recordId: 'B', dayOfPeriod: 4 }]);
    expect(day(output, '2026-02-02').recorded[0]).toMatchObject({ dayOfPeriod: 5 });
    expect(day(output, '2026-02-03').recorded).toEqual([]);
    const start = assembleCalendar({ ...base, from: '2026-01-27', to: '2026-02-03' });
    expect(day(start, '2026-01-29').recorded[0]).toMatchObject({ dayOfPeriod: 1 });
    expect(day(start, '2026-01-28').recorded).toEqual([]);
  });

  it('marks only the start day of a period with no recorded end, never inventing the rest', () => {
    const open = assembleCalendar({ ...base, from: '2026-02-01', to: '2026-02-05', periods: [{ recordId: 'C', start: '2026-02-01', end: null }], latestPeriodRecordId: 'C' });
    expect(day(open, '2026-02-01').recorded[0]).toMatchObject({ recordId: 'C', dayOfPeriod: 1 });
    expect(day(open, '2026-02-02').recorded).toEqual([]);
    expect(day(open, '2026-02-02').phase).toMatchObject({ label: 'UNKNOWN', reason: 'PERIOD_END_NOT_RECORDED' });
  });

  it('carries observations as type and code only, in a fixed order, on their own day', () => {
    const output = assembleCalendar({ ...base, observations: [
      { id: 'o2', type: 'SPOTTING', valueCode: 'PRESENT', observedOn: '2026-02-12' },
      { id: 'o1', type: 'CERVICAL_MUCUS', valueCode: 'WATERY', observedOn: '2026-02-12' },
      { id: 'o3', type: 'BASAL_BODY_TEMPERATURE', valueCode: null, observedOn: '2026-02-13' },
    ] });
    expect(day(output, '2026-02-12').recorded).toEqual([
      { kind: 'RECORDED', labelCode: 'RECORDED_OBSERVATION', recordId: 'o1', type: 'CERVICAL_MUCUS', valueCode: 'WATERY' },
      { kind: 'RECORDED', labelCode: 'RECORDED_OBSERVATION', recordId: 'o2', type: 'SPOTTING', valueCode: 'PRESENT' },
    ]);
    expect(day(output, '2026-02-13').recorded[0]).toMatchObject({ type: 'BASAL_BODY_TEMPERATURE', valueCode: null });
    expect(Object.keys(day(output, '2026-02-13').recorded[0]).sort()).toEqual(['kind', 'labelCode', 'recordId', 'type', 'valueCode']);
  });
});

describe('with no current estimate nothing is estimated (the production state while no rule exists)', () => {
  it('has no estimated entry and no estimated phase, only recorded periods and unknown days with reasons', () => {
    const output = assembleCalendar(base);
    expect(output.days.every((item) => item.estimated.length === 0)).toBe(true);
    expect(new Set(output.days.map((item) => item.phase.label))).toEqual(new Set(['MENSTRUAL', 'UNKNOWN']));
    expect(day(output, '2026-02-03').phase).toMatchObject({ label: 'UNKNOWN', reason: 'NO_CURRENT_OVULATION_ESTIMATE', basis: null, current: null });
    expect(day(assembleCalendar({ ...base, from: '2026-01-06', to: '2026-01-08' }), '2026-01-06').phase.reason).toBe('NO_OVULATION_ESTIMATE_FOR_CYCLE');
    expect(day(assembleCalendar({ ...base, from: '2025-12-30', to: '2026-01-02' }), '2025-12-30').phase.reason).toBe('BEFORE_FIRST_RECORDED_PERIOD');
  });

  it('never infers a phase from a fixed day of the cycle, however long the window', () => {
    const output = assembleCalendar({ ...base, from: '2026-01-29', to: '2026-12-31' });
    expect(output.days.filter((item) => item.phase.basis === 'ESTIMATED')).toEqual([]);
  });
});

describe('with current estimates, worked by hand', () => {
  const output = assembleCalendar(withEstimates);

  it('labels the days between the recorded period and the estimated next period', () => {
    expect(phases(output, '2026-02-01', '2026-02-02')).toEqual(['MENSTRUAL', 'MENSTRUAL']);
    expect(phases(output, '2026-02-03', '2026-02-11').every((label) => label === 'FOLLICULAR')).toBe(true);
    expect(day(output, '2026-02-12').phase.label).toBe('OVULATORY');
    expect(phases(output, '2026-02-13', '2026-02-25').every((label) => label === 'LUTEAL')).toBe(true);
    expect(day(output, '2026-02-26').phase).toMatchObject({ label: 'UNKNOWN', reason: 'BEYOND_ESTIMATED_NEXT_PERIOD' });
    expect(day(output, '2026-03-01').phase.label).toBe('UNKNOWN');
  });

  it('says on every estimated phase that it is estimated, which finding it rests on and which version', () => {
    expect(day(output, '2026-02-12').phase).toEqual({
      label: 'OVULATORY', labelCode: 'PHASE_OVULATORY_ESTIMATED', basis: 'ESTIMATED', reason: null, findingId: 'f-fertility',
      methodVersion: `${PHASE_MAPPING_VERSION}+engine-1`, current: true,
    });
    expect(day(output, '2026-02-05').phase.labelCode).toBe('PHASE_FOLLICULAR_ESTIMATED');
    expect(day(output, '2026-02-20').phase.labelCode).toBe('PHASE_LUTEAL_ESTIMATED');
    expect(day(output, '2026-02-01').phase).toMatchObject({ labelCode: 'PHASE_MENSTRUAL_RECORDED', basis: 'RECORDED', findingId: null });
  });

  it('keeps earlier cycles unknown: an estimate exists only for the latest recorded cycle', () => {
    const past = assembleCalendar({ ...withEstimates, from: '2026-01-06', to: '2026-01-28' });
    expect(past.days.every((item) => item.phase.label === 'UNKNOWN' && item.phase.reason === 'NO_OVULATION_ESTIMATE_FOR_CYCLE')).toBe(true);
  });

  it('places each estimate as its own typed entry: the point, its band and the fertile window', () => {
    const at = (date: string) => day(output, date).estimated.map((item) => `${item.type}:${item.position}`).sort();
    expect(at('2026-02-12')).toEqual(['FERTILE_WINDOW:WINDOW', 'OVULATION:ESTIMATE']);
    expect(at('2026-02-13')).toEqual(['FERTILE_WINDOW:WINDOW', 'OVULATION:BAND']);                 // the last day of the window is in it
    expect(at('2026-02-14')).toEqual(['OVULATION:BAND']);
    expect(at('2026-02-10')).toEqual(['FERTILE_WINDOW:WINDOW', 'OVULATION:BAND']);
    expect(at('2026-02-14')).toEqual(['OVULATION:BAND']);
    expect(at('2026-02-07')).toEqual(['FERTILE_WINDOW:WINDOW']);
    expect(at('2026-02-06')).toEqual([]);
    expect(at('2026-02-26')).toEqual(['NEXT_PERIOD:ESTIMATE']);
    expect(at('2026-02-24')).toEqual(['NEXT_PERIOD:BAND']);
    expect(day(output, '2026-02-26').estimated[0]).toEqual({
      kind: 'ESTIMATED', labelCode: 'ESTIMATED_PERIOD', type: 'NEXT_PERIOD', position: 'ESTIMATE', findingId: 'f-next', methodVersion: 'engine-1', current: true,
      disclaimers: ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'],
    });
  });

  it('shows a fertile window only when both its ends come from the same finding', () => {
    const mixed = assembleCalendar({ ...withEstimates, estimates: withEstimates.estimates.map((row) => (row.type === 'FERTILE_WINDOW_END' ? { ...row, findingId: 'other' } : row)) });
    expect(mixed.days.flatMap((item) => item.estimated).some((item) => item.type === 'FERTILE_WINDOW')).toBe(false);
  });

  it('keeps recorded and estimated entries in different fields with disjoint label codes', () => {
    const entries = output.days.flatMap((item) => [...item.recorded, ...item.estimated]);
    expect(new Set(output.days.flatMap((item) => item.recorded.map((entry) => entry.kind)))).toEqual(new Set(['RECORDED']));
    expect(new Set(output.days.flatMap((item) => item.estimated.map((entry) => entry.kind)))).toEqual(new Set(['ESTIMATED']));
    const recordedCodes = new Set(output.days.flatMap((item) => item.recorded.map((entry) => entry.labelCode)));
    const estimatedCodes = new Set(output.days.flatMap((item) => item.estimated.map((entry) => entry.labelCode)));
    expect([...recordedCodes].filter((code) => estimatedCodes.has(code as never))).toEqual([]);
    expect(entries.length).toBeGreaterThan(0);
  });

  it('refuses to label phases from estimates that contradict the records', () => {
    const early = assembleCalendar({ ...withEstimates, estimates: withEstimates.estimates.map((row) => (row.type === 'OVULATION' ? { ...row, date: '2026-02-02' } : row)) });
    expect(day(early, '2026-02-05').phase).toMatchObject({ label: 'UNKNOWN', reason: 'ESTIMATE_INCONSISTENT_WITH_RECORDS' });
    const reversed = assembleCalendar({ ...withEstimates, estimates: withEstimates.estimates.map((row) => (row.type === 'NEXT_PERIOD' ? { ...row, date: '2026-02-12' } : row)) });
    expect(day(reversed, '2026-02-20').phase.reason).toBe('ESTIMATE_INCONSISTENT_WITH_RECORDS');
  });

  it('has an unknown luteal phase when no next-period estimate exists', () => {
    const noNext = assembleCalendar({ ...withEstimates, estimates: withEstimates.estimates.filter((row) => row.type !== 'NEXT_PERIOD') });
    expect(day(noNext, '2026-02-14').phase).toMatchObject({ label: 'UNKNOWN', reason: 'NO_NEXT_PERIOD_ESTIMATE' });
    expect(day(noNext, '2026-02-05').phase.label).toBe('FOLLICULAR');
  });
});

describe('a stale estimate is never shown as a future date', () => {
  const stale = assembleCalendar({ ...withEstimates, estimates: withEstimates.estimates.map((row) => ({ ...row, findingStatus: 'STALE' as const, staleSince: '2026-02-09T10:00:00.000Z' })) });

  it('puts nothing on any day and lists each stale finding once per type, with no date', () => {
    expect(stale.days.every((item) => item.estimated.length === 0)).toBe(true);
    expect(stale.days.every((item) => item.phase.basis !== 'ESTIMATED')).toBe(true);
    expect(stale.staleEstimates).toEqual([
      { type: 'FERTILE_WINDOW_END', findingId: 'f-fertility', staleSince: '2026-02-09T10:00:00.000Z' },
      { type: 'FERTILE_WINDOW_START', findingId: 'f-fertility', staleSince: '2026-02-09T10:00:00.000Z' },
      { type: 'NEXT_PERIOD', findingId: 'f-next', staleSince: '2026-02-09T10:00:00.000Z' },
      { type: 'OVULATION', findingId: 'f-fertility', staleSince: '2026-02-09T10:00:00.000Z' },
    ]);
    expect(JSON.stringify(stale.staleEstimates)).not.toMatch(/2026-02-(12|26)/);
  });

  it('lists a finding once per type even when its rows are repeated', () => {
    const doubled = assembleCalendar({ ...withEstimates, estimates: [...stale.staleEstimates.map((row) => estimate(row.type, '2026-02-12', null, null, { findingId: row.findingId, findingStatus: 'STALE', staleSince: row.staleSince })), ...withEstimates.estimates.map((row) => ({ ...row, findingStatus: 'STALE' as const, staleSince: '2026-02-09T10:00:00.000Z' }))] });
    expect(doubled.staleEstimates).toHaveLength(4);
    expect(new Set(doubled.staleEstimates.map((row) => `${row.findingId}-${row.type}`)).size).toBe(4);
  });

  it('shows the current estimate and ignores a stale one of the same type', () => {
    const mixed = assembleCalendar({ ...withEstimates, estimates: [...withEstimates.estimates, estimate('NEXT_PERIOD', '2026-03-05', null, null, { findingId: 'old', findingStatus: 'STALE', staleSince: '2026-02-01T00:00:00.000Z' })] });
    expect(day(mixed, '2026-02-26').estimated.some((item) => item.type === 'NEXT_PERIOD')).toBe(true);
    expect(day(mixed, '2026-03-01').estimated).toEqual([]);
    expect(mixed.staleEstimates).toEqual([{ type: 'NEXT_PERIOD', findingId: 'old', staleSince: '2026-02-01T00:00:00.000Z' }]);
  });
});

describe('an ongoing pregnancy (DD-016 interim, still open)', () => {
  const paused = assembleCalendar({ ...withEstimates, pregnancyOngoing: true, estimates: [...withEstimates.estimates, estimate('NEXT_PERIOD', '2026-03-05', null, null, { findingId: 'old', findingStatus: 'STALE' })] });

  it('suppresses every estimate and every estimated phase, with a code, and keeps what was recorded', () => {
    expect(paused.estimatesSuppressed).toBe('PREGNANCY_ONGOING');
    expect(paused.days.every((item) => item.estimated.length === 0)).toBe(true);
    expect(paused.staleEstimates).toEqual([]);
    expect(day(paused, '2026-02-05').phase).toMatchObject({ label: 'UNKNOWN', reason: 'PREGNANCY_ONGOING' });
    expect(day(paused, '2026-02-01').recorded[0]).toMatchObject({ kind: 'RECORDED', recordId: 'B' });
    expect(day(paused, '2026-02-01').phase.label).toBe('MENSTRUAL');
    expect(assembleCalendar(base).estimatesSuppressed).toBeNull();
  });
});

describe('properties', () => {
  const rng = (seed: number) => () => ((seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296) / 4_294_967_296);

  it('is deterministic and independent of the order of its inputs, and its codes name no diagnosis', () => {
    const random = rng(7);
    for (let round = 0; round < 40; round += 1) {
      const periods = Array.from({ length: 1 + Math.floor(random() * 5) }, (_, index) => {
        const start = new Date(Date.UTC(2026, 0, 1) + (index * 28 + Math.floor(random() * 4)) * 86_400_000);
        return { recordId: `r${index}`, start: start.toISOString().slice(0, 10), end: random() < 0.8 ? new Date(start.getTime() + 4 * 86_400_000).toISOString().slice(0, 10) : null };
      });
      const input: CalendarInput = { ...withEstimates, periods, latestPeriodRecordId: periods[periods.length - 1].recordId, from: '2026-01-01', to: '2026-06-30', pregnancyOngoing: random() < 0.2,
        observations: Array.from({ length: 6 }, (_, index) => ({ id: `o${index}`, type: 'SPOTTING', valueCode: 'PRESENT', observedOn: new Date(Date.UTC(2026, 0, 1) + Math.floor(random() * 150) * 86_400_000).toISOString().slice(0, 10) })) };
      const first = assembleCalendar(input);
      const shuffled = assembleCalendar({ ...input, periods: [...input.periods].reverse(), observations: [...input.observations].reverse(), estimates: [...input.estimates].reverse() });
      expect(shuffled).toEqual(first);
      expect(JSON.stringify(assembleCalendar(input))).toBe(JSON.stringify(first));
      const codes = JSON.stringify(first).match(/"(?:labelCode|reason|label)":"([A-Z_]+)"/g) ?? [];
      expect(codes.filter((code) => /IRREGULAR|ABNORMAL|NORMAL|DISORDER|SYNDROME|DIAGNOS|PATHOLOG|HEALTHY|INFERTIL/.test(code))).toEqual([]);
    }
  });

  it('shows an estimated phase only where a current ovulation estimate and a recorded period end make it possible', () => {
    const random = rng(11);
    for (let round = 0; round < 60; round += 1) {
      const kept = withEstimates.estimates.filter(() => random() < 0.6);
      const output = assembleCalendar({ ...withEstimates, estimates: kept.map((row) => (random() < 0.3 ? { ...row, findingStatus: 'STALE' as const } : row)) });
      const hasCurrentOvulation = output.days.some((item) => item.estimated.some((entry) => entry.type === 'OVULATION'));
      const anyEstimatedPhase = output.days.some((item) => item.phase.basis === 'ESTIMATED');
      if (!hasCurrentOvulation) expect(anyEstimatedPhase).toBe(false);
    }
  });

  it('marks exactly the recorded period days of the window as menstrual', () => {
    const output = assembleCalendar({ ...base, from: '2026-01-01', to: '2026-02-28' });
    const menstrual = output.days.filter((item) => item.phase.label === 'MENSTRUAL').map((item) => item.date);
    expect(menstrual).toEqual([...datesBetween('2026-01-01', '2026-01-05'), ...datesBetween('2026-01-29', '2026-02-02')]);
    expect(output.days.filter((item) => item.recorded.some((entry) => entry.labelCode === 'RECORDED_PERIOD')).map((item) => item.date)).toEqual(menstrual);
  });
});

describe('recorded entries added in M7.4', () => {
  const symptom = (id: string) => ({ id, firstDay: '2026-02-10', lastDay: '2026-02-10', termCode: null, termDisplay: null, severity: null, painScore: null, painLocations: [] });
  const checkIn = (id: string) => ({ id, day: '2026-02-10', kind: 'MOOD', rating: 3, stressLevel: null });

  it('are in a fixed order whatever order they arrive in, each only on its own day', () => {
    const output = assembleCalendar({ ...base, symptoms: [symptom('s2'), symptom('s1')], checkIns: [checkIn('c2'), checkIn('c1')], bleeding: [{ id: 'b1', day: '2026-02-11', intensity: 'LIGHT' }] });
    expect(day(output, '2026-02-10').recorded.map((entry) => entry.recordId)).toEqual(['s1', 's2', 'c1', 'c2']);
    expect(output.days.filter((item) => item.recorded.some((entry) => entry.recordId === 'b1')).map((item) => item.date)).toEqual(['2026-02-11']);
  });
});

