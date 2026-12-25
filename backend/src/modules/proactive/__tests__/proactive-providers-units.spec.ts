import { describe, expect, it } from 'vitest';

import { PREFERENCES, PROACTIVE_KIND_KEYS } from '../../experience/preference-registry.js';
import { POLICY } from '../policy/config.js';
import { KIND_KEYS, type KindKey } from '../proactive-kinds.js';
import type { ProviderContext } from '../provider.js';
import { checkSupport } from '../policy/support.js';
import { AppointmentsProvider } from '../providers/appointments.provider.js';
import { GoalsProvider } from '../providers/goals.provider.js';
import { SummaryScheduleProvider } from '../providers/summary-schedule.provider.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import { RoutineProvider } from '../providers/routine.provider.js';
import { ReadinessProvider } from '../providers/readiness.provider.js';
import { FindingsProvider } from '../providers/findings.provider.js';
import { LifeStageProvider } from '../providers/life-stage.provider.js';
import { MedicationsProvider } from '../providers/medications.provider.js';
import { PredictionsProvider } from '../providers/predictions.provider.js';
import { RecordsProvider } from '../providers/records.provider.js';
import { dayOf, daysBetween, sensitivityOf, statesFromList, topicOf, viewDay } from '../providers/util.js';
import { readSettings, WINDOWS } from '../settings.js';
import { validateProviders } from '../provider.js';
import { DAY, NOW } from './helpers.js';

const ctx = (kinds: KindKey[] = [...KIND_KEYS]): ProviderContext => ({ userId: 'u', now: NOW, timeZone: 'Asia/Kolkata', language: 'en', cfg: POLICY, kinds: new Set(kinds) });
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString().slice(0, 10);
const ahead = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString().slice(0, 10);
const dayView = (iso: string | null, precision = 'DAY') => (iso === null ? null : { value: iso, precision });

describe('reading a record the way the services report it', () => {
  it('knows a day from a partial date', () => {
    expect(viewDay({ value: '2027-03-01', precision: 'DAY' })?.toISOString()).toBe('2027-03-01T00:00:00.000Z');
    expect(viewDay({ value: '2027-03', precision: 'MONTH' })).toBeNull();
    expect(viewDay({ value: null, precision: 'UNKNOWN' })).toBeNull();
    expect(viewDay(null)).toBeNull();
    expect(dayOf('nonsense')).toBeNull();
    expect(dayOf(new Date('2027-03-01T10:00:00Z'))?.getUTCDate()).toBe(1);
    expect(daysBetween(new Date('2027-03-01'), new Date('2027-03-04T12:00:00Z'))).toBe(3);
    expect(daysBetween(new Date('2027-03-04'), new Date('2027-03-01'))).toBe(0);
  });

  it('gives a topic and the sensitivities only from words of a subject, never from her text', () => {
    expect(topicOf('relationship:migraine-sleep')).toBe('MIGRAINE');
    expect(topicOf('thyroid-tsh')).toBe('THYROID');
    expect(topicOf('x-pmdd-luteal')).toBe('MOOD');
    expect(topicOf('something unrelated')).toBe('RECORDS');
    expect(sensitivityOf('migraine-pregnancy-mood').sort()).toEqual(['MOOD', 'PREGNANCY']);
    expect(sensitivityOf('ovulation-trying')).toEqual(['FERTILITY']);
    expect(sensitivityOf('migraine-sleep')).toEqual([]);
  });

  it('gives the state of what is still there, changed, or gone', () => {
    const support = [{ type: 'SYMPTOM' as const, id: 'a', revision: 1 }, { type: 'SYMPTOM' as const, id: 'b', revision: 1 }, { type: 'SYMPTOM' as const, id: 'c', revision: 1 }];
    const states = statesFromList(support, 'SYMPTOM', new Map([['a', { revision: 1, open: true }], ['b', { revision: 2, open: false }]]), true);
    expect(states.get('SYMPTOM:a')).toEqual({ status: 'CURRENT', revision: 1 });
    expect(states.get('SYMPTOM:b')).toEqual({ status: 'EDITED', revision: 2 });
    expect(states.get('SYMPTOM:c')).toEqual({ status: 'DELETED' });
  });
});

describe('her settings (all off until she says)', () => {
  it('is everything off, a weekly digest and the morning window when nothing is stored', () => {
    const s = readSettings({});
    expect(s.switches).toMatchObject({ master: false, digest: 'WEEKLY', window: WINDOWS.MORNING });
    expect(s.switches.kinds.size).toBe(0);
    expect(s.switches.notifyKinds.size).toBe(0);
    expect(s.discreet).toBe(false);
    expect(s.sensitiveNotify.size).toBe(0);
  });
  it('reads what she chose, and ignores anything unknown', () => {
    const s = readSettings({ 'proactive.master': 'ON', 'proactive.kinds': ['NOTICE_CHANGE', 'SCARE_HER'], 'proactive.notify': ['NOTICE_CHANGE'], 'proactive.digestEvery': 'EACH', 'proactive.window': 'EVENING', 'proactive.discreet': 'ON', 'proactive.sensitiveNotify': ['REVIEW_PATTERN'] });
    expect(s.switches.master).toBe(true);
    expect([...s.switches.kinds]).toEqual(['NOTICE_CHANGE']);
    expect([...s.switches.notifyKinds]).toEqual(['NOTICE_CHANGE']);
    expect(s.switches.digest).toBe('EACH');
    expect(s.switches.window).toEqual({ startHour: 18, endHour: 21 });
    expect(s.discreet).toBe(true);
    expect([...s.sensitiveNotify]).toEqual(['REVIEW_PATTERN']);
    expect(readSettings({ 'proactive.master': 'MAYBE', 'proactive.digestEvery': 'HOURLY', 'proactive.window': 'NIGHT' }).switches).toMatchObject({ master: false, digest: 'WEEKLY', window: WINDOWS.MORNING });
  });
  it('keeps the experience registry and the engine on the same fifteen kinds, all off by default', () => {
    expect([...PROACTIVE_KIND_KEYS].sort()).toEqual([...KIND_KEYS].sort());
    expect(PREFERENCES['proactive.master']?.defaultValue).toBe('OFF');
    expect(PREFERENCES['proactive.kinds']?.defaultValue).toEqual([]);
    expect(PREFERENCES['proactive.notify']?.defaultValue).toEqual([]);
    expect(PREFERENCES['proactive.sensitiveNotify']?.defaultValue).toEqual([]);
    expect(PREFERENCES['proactive.discreet']?.defaultValue).toBe('OFF');
    expect(PREFERENCES['proactive.digestEvery']?.defaultValue).toBe('WEEKLY');
    for (const key of Object.keys(PREFERENCES).filter((k) => k.startsWith('proactive.'))) expect(PREFERENCES[key]?.inferFrom, key).toBeNull();
  });
});

const finding = (over: Record<string, unknown> = {}) => ({ id: 'f1', analysisKey: 'cross-condition-relationship', findingType: 'relationship', subjectKey: 'migraine-sleep', outcome: 'RESULT', current: true, status: 'CURRENT', inputHash: 'h'.repeat(64), computedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), missingInformation: [], limitations: [], inputs: [{ recordTable: 'SymptomEntry', recordId: 'r1', wholeTable: false }, { recordTable: 'SymptomEntry', recordId: 'r2', wholeTable: false }, { recordTable: 'X', recordId: null, wholeTable: true }], ...over });

describe('the findings provider', () => {
  const make = (current: unknown[], history: Record<string, unknown[]> = {}, get?: (id: string) => unknown) => new FindingsProvider({ list: async () => current, history: async (_u: string, id: string) => history[id] ?? [], get: async (_u: string, id: string) => { const v = get?.(id); if (!v) throw new Error('not found'); return v; } } as never, { listMyPredictions: async () => [] } as never);

  it('says "enough to look at together" for a first relationship result, counting only real records', async () => {
    const [c] = await make([finding()]).detect(ctx());
    expect(c).toMatchObject({ kind: 'ANALYSIS_READY', supportClass: 'FINDING_RESULT', whyCode: 'FINDING_AVAILABLE', params: { n: 2, topic: 'MIGRAINE' } });
    expect(c?.support).toEqual([{ type: 'FINDING', id: 'f1' }]);
    expect(c?.dedupeKey).toBe(`ANALYSIS_READY|relationship:migraine-sleep|${'h'.repeat(16)}`);
  });
  it('says "a pattern worth discussing" for a first discovery result', async () => {
    expect((await make([finding({ findingType: 'discovery', analysisKey: 'pattern-discovery' })]).detect(ctx()))[0]?.kind).toBe('REVIEW_PATTERN');
  });
  it('says "looks different" only when a later result differs from the one it replaced', async () => {
    const earlier = finding({ id: 'f0', inputHash: 'e'.repeat(64), computedAt: new Date(NOW.getTime() - 40 * DAY).toISOString() });
    const [changed] = await make([finding()], { f1: [finding(), earlier] }).detect(ctx());
    expect(changed).toMatchObject({ kind: 'NOTICE_CHANGE', whyCode: 'FINDING_CHANGED', params: { days: 38 } });
    expect(await make([finding()], { f1: [finding(), { ...earlier, inputHash: 'h'.repeat(64) }] }).detect(ctx())).toEqual([]);
  });
  it('is silent for a finding with no result, an old one, another kind of finding, or a kind she did not choose', async () => {
    expect(await make([finding({ outcome: 'INSUFFICIENT_DATA' })]).detect(ctx())).toEqual([]);
    expect(await make([finding({ computedAt: new Date(NOW.getTime() - 30 * DAY).toISOString() })]).detect(ctx())).toEqual([]);
    expect(await make([finding({ findingType: 'cycle-summary' })]).detect(ctx())).toEqual([]);
    expect(await make([finding()]).detect(ctx(['NOTICE_CHANGE']))).toEqual([]);
    expect(await make([finding({ current: false, status: 'STALE' })]).detect(ctx())).toEqual([]);
  });
  it('lowers the strength of a finding that is missing things or carries limits, and keeps its sensitivity', async () => {
    const [plain] = await make([finding()]).detect(ctx());
    const [thin] = await make([finding({ missingInformation: ['a', 'b'], limitations: ['x'], subjectKey: 'pregnancy-mood' })]).detect(ctx());
    expect(plain?.signals.strength).toBe(85);
    expect(thin?.signals.strength).toBe(60);
    expect([...(thin?.sensitivity ?? [])].sort()).toEqual(['MOOD', 'PREGNANCY']);
  });
  it('reports what is true now about each finding it made an item from', async () => {
    const p = make([], {}, (id) => (id === 'cur' ? { status: 'CURRENT', outcome: 'RESULT' } : id === 'old' ? { status: 'SUPERSEDED', outcome: 'RESULT' } : id === 'stale' ? { status: 'STALE', outcome: 'RESULT' } : id === 'nodata' ? { status: 'CURRENT', outcome: 'INSUFFICIENT_DATA' } : null));
    const states = await p.states('u', ['cur', 'old', 'stale', 'nodata', 'gone'].map((id) => ({ type: 'FINDING' as const, id })));
    expect(states.get('FINDING:cur')).toEqual({ status: 'CURRENT', outcome: 'RESULT' });
    expect(states.get('FINDING:old')?.status).toBe('SUPERSEDED');
    expect(states.get('FINDING:stale')?.status).toBe('STALE');
    expect(states.get('FINDING:nodata')?.outcome).toBe('INSUFFICIENT_DATA');
    expect(states.get('FINDING:gone')).toEqual({ status: 'DELETED' });
  });
});

describe('the records provider', () => {
  const make = (symptoms: unknown[], cycles: unknown[]) => new RecordsProvider({ listMySymptoms: async () => symptoms } as never, { listMyCycleRecords: async () => cycles } as never);
  const sym = (id: string, started: string | null, ended: unknown = null, revision = 1) => ({ id, revision, startedOn: dayView(started), endedOn: ended });

  it('raises an open symptom from the third day, and not before', async () => {
    const out = await make([sym('a', ago(2)), sym('b', ago(3)), sym('c', ago(4))], []).detect(ctx());
    expect(out.map((c) => c.support[0]?.id).sort()).toEqual(['b', 'c']);
    expect(out[0]).toMatchObject({ kind: 'FOLLOW_UP_EPISODE', params: { topic: 'SYMPTOMS' } });
  });
  it('is silent for a symptom she ended, one with no exact start, and one open more than 60 days', async () => {
    expect(await make([sym('a', ago(10), { value: ago(5), precision: 'DAY' }), { id: 'b', revision: 1, startedOn: { value: '2027-02', precision: 'MONTH' }, endedOn: null }, sym('c', ago(61))], []).detect(ctx())).toEqual([]);
  });
  it('raises a period with no end from the 14th day, and not before', async () => {
    const cycle = (id: string, start: string, end: string | null = null) => ({ id, revision: 1, periodStart: start, periodEnd: end });
    const out = await make([], [cycle('a', ago(13)), cycle('b', ago(14)), cycle('c', ago(30), ago(25)), cycle('d', ago(121))]).detect(ctx());
    expect(out.map((c) => c.support[0]?.id)).toEqual(['b']);
    expect(out[0]).toMatchObject({ kind: 'INCOMPLETE_RECORD', params: { date: ago(14), topic: 'PERIOD' } });
  });
  it('asks the services only for what she switched on', async () => {
    let asked = 0;
    const provider = new RecordsProvider({ listMySymptoms: async () => { asked += 1; return []; } } as never, { listMyCycleRecords: async () => { asked += 10; return []; } } as never);
    await provider.detect(ctx(['INCOMPLETE_RECORD']));
    expect(asked).toBe(10);
  });
  it('says a record she ended, changed or deleted no longer stands', async () => {
    const p = make([sym('open', ago(5)), sym('closed', ago(5), { value: ago(1), precision: 'DAY' }, 2)], []);
    const states = await p.states('u', [{ type: 'SYMPTOM', id: 'open', revision: 1 }, { type: 'SYMPTOM', id: 'closed', revision: 1 }, { type: 'SYMPTOM', id: 'gone' }]);
    expect(states.get('SYMPTOM:open')?.status).toBe('CURRENT');
    expect(states.get('SYMPTOM:closed')?.status).toBe('EDITED');
    expect(states.get('SYMPTOM:gone')?.status).toBe('DELETED');
  });
});

describe('the other providers', () => {
  it('documents: raises one waiting 3 days, not 2', async () => {
    const provider = new DocumentsProvider({ listMyDocuments: async () => ({ data: [{ id: 'a', updatedAt: new Date(NOW.getTime() - 2 * DAY) }, { id: 'b', updatedAt: new Date(NOW.getTime() - 3 * DAY) }] }) } as never);
    const out = await provider.detect(ctx());
    expect(out.map((c) => c.support[0]?.id)).toEqual(['b']);
    expect((await provider.states('u', [{ type: 'DOCUMENT', id: 'b' }, { type: 'DOCUMENT', id: 'zzz' }])).get('DOCUMENT:zzz')?.status).toBe('DELETED');
  });
  it('medicines: raises after 90 days of no touch, using only the newest active one', async () => {
    const med = (id: string, days: number, status = 'ACTIVE') => ({ id, status, revision: 1, updatedAt: new Date(NOW.getTime() - days * DAY) });
    const make = (rows: unknown[]) => new MedicationsProvider({ listMyMedications: async () => rows } as never);
    expect(await make([med('a', 89)]).detect(ctx())).toEqual([]);
    const [c] = await make([med('a', 120), med('b', 90), med('c', 400, 'STOPPED')]).detect(ctx());
    expect(c).toMatchObject({ kind: 'MEDICATION_LIST_CHECK', params: { days: 90 } });
    expect(c?.support[0]?.id).toBe('b');
    expect(await make([]).detect(ctx())).toEqual([]);
    const states = await make([med('a', 120), med('b', 5)]).states('u', [{ type: 'MEDICATION', id: 'a', revision: 1 }]);
    expect(states.get('MEDICATION:a')?.status).toBe('EDITED');
  });
  it('appointments: raises one today to 7 days ahead, not yesterday and not in 8 days', async () => {
    const event = (id: string, type: string, day: string) => ({ id, type, revision: 1, occurredOn: dayView(day) });
    const provider = new AppointmentsProvider({ listMyEvents: async () => [event('past', 'APPOINTMENT', ago(1)), event('today', 'APPOINTMENT', ago(0)), event('week', 'APPOINTMENT', ahead(7)), event('far', 'APPOINTMENT', ahead(8)), event('symptom', 'SYMPTOM', ahead(2))] } as never, { upcoming: async () => [] } as never);
    expect((await provider.detect(ctx())).map((c) => c.support[0]?.id).sort()).toEqual(['today', 'week']);
  });
  it('appointments: raises a planned visit from the appointment record with only its date, and stops when the visit changes or goes (H4)', async () => {
    const day = (offset: number) => new Date(`${ahead(offset)}T00:00:00.000Z`);
    const asked: Array<[Date, Date]> = [];
    const stored = new Map([['v1', 2]]);
    const provider = new AppointmentsProvider({ listMyEvents: async () => [] } as never, {
      upcoming: async (_user: string, from: Date, until: Date) => { asked.push([from, until]); return [{ id: 'v1', day: day(3), revision: 2 }]; },
      revisions: async (_user: string, ids: string[]) => new Map(ids.filter((id) => stored.has(id)).map((id) => [id, stored.get(id)!])),
    } as never);
    const found = await provider.detect(ctx());
    expect(found.map((c) => [c.kind, c.support])).toEqual([['APPOINTMENT_PREP', [{ type: 'APPOINTMENT', id: 'v1', revision: 2 }]]]);
    expect(JSON.stringify(found)).not.toMatch(/clinician|place|title/i);
    expect(asked[0][1].getTime() - asked[0][0].getTime()).toBe(7 * DAY);
    const support = [{ type: 'APPOINTMENT' as const, id: 'v1', revision: 2 }];
    expect((await provider.states('u', support)).get('APPOINTMENT:v1')).toEqual({ status: 'CURRENT', revision: 2 });
    stored.set('v1', 3); // attended, cancelled or moved: the revision moves on
    expect((await provider.states('u', support)).get('APPOINTMENT:v1')?.revision).toBe(3);
    expect(checkSupport(support, 'CONFIRMED_RECORD', await provider.states('u', support))).toEqual({ valid: false, reason: 'RECORD_CHANGED' });
    stored.delete('v1');
    expect(checkSupport(support, 'CONFIRMED_RECORD', await provider.states('u', support))).toEqual({ valid: false, reason: 'RECORD_DELETED' });
  });
  it('life stage: raises a stage confirmed in the last 14 days, tags the pregnancy family, and withdraws when she moves on', async () => {
    const view = (stage: string, confirmedDays: number, entryId = 'e1') => ({ current: { stage, entryId: stage === 'UNSET' ? null : entryId, effectiveOn: ago(confirmedDays), confirmedAt: new Date(NOW.getTime() - confirmedDays * DAY) }, history: [{ id: 'e0' }, { id: entryId }] });
    const make = (v: unknown) => new LifeStageProvider({ get: async () => v } as never);
    expect((await make(view('TRACKING', 14)).detect(ctx()))).toHaveLength(1);
    expect(await make(view('TRACKING', 15)).detect(ctx())).toEqual([]);
    expect(await make(view('UNSET', 1)).detect(ctx())).toEqual([]);
    expect((await make(view('PREGNANCY_ENDED', 1)).detect(ctx()))[0]?.sensitivity).toEqual(['PREGNANCY']);
    expect((await make(view('CONCEIVING', 1)).detect(ctx()))[0]?.sensitivity).toEqual(['FERTILITY']);
    expect((await make(view('MOTHERHOOD', 1)).detect(ctx()))[0]?.sensitivity).toEqual(['BABY']);
    const moved = await make({ current: { stage: 'POSTPARTUM', entryId: 'e2', confirmedAt: NOW }, history: [{ id: 'e1' }, { id: 'e2' }] }).states('u', [{ type: 'STAGE', id: 'e1' }, { type: 'STAGE', id: 'e2' }, { type: 'STAGE', id: 'e9' }]);
    expect([moved.get('STAGE:e1')?.status, moved.get('STAGE:e2')?.status, moved.get('STAGE:e9')?.status]).toEqual(['EDITED', 'CURRENT', 'DELETED']);
  });
  describe('predictions', () => {
    const make = (rows: unknown[], complete = 3) => new PredictionsProvider({ listMyPredictions: async () => rows } as never, { listMyCycleRecords: async () => Array.from({ length: complete }, () => ({ periodEnd: ago(10) })) } as never);
    const row = (over: Record<string, unknown> = {}) => ({ id: 'p1', type: 'NEXT_PERIOD', predictedDate: ahead(2), confidence: '0.8', current: true, ...over });
    it('raises an estimate within 3 days, labelled with how sure it is', async () => {
      const [c] = await make([row()]).detect(ctx());
      expect(c).toMatchObject({ kind: 'UPCOMING_EXPECTED', estimate: 'HIGH', supportClass: 'PREDICTION_ESTIMATE', params: { n: 3, topic: 'PERIOD' } });
      expect((await make([row({ confidence: '0.5' })]).detect(ctx()))[0]?.estimate).toBe('MEDIUM');
      expect((await make([row({ confidence: 0.2 })]).detect(ctx()))[0]?.estimate).toBe('LOW');
      expect((await make([row({ confidence: null })]).detect(ctx()))[0]?.estimate).toBe('LOW');
    });
    it('marks a fertile window as sensitive, and ignores an ovulation or fertile-window end', async () => {
      expect((await make([row({ type: 'FERTILE_WINDOW_START' })]).detect(ctx()))[0]?.sensitivity).toEqual(['FERTILITY']);
      expect(await make([row({ type: 'OVULATION' }), row({ type: 'FERTILE_WINDOW_END' })]).detect(ctx())).toEqual([]);
    });
    it('is silent for a date too far ahead or past, a stale estimate, a withdrawn permission, or fewer than two finished cycles', async () => {
      expect(await make([row({ predictedDate: ahead(4) }), row({ predictedDate: ago(1) }), row({ current: false }), row({ permissionWithdrawn: true })]).detect(ctx())).toEqual([]);
      expect(await make([row()], 1).detect(ctx())).toEqual([]);
    });
    it('takes back an estimate that went stale or was removed', async () => {
      const states = await make([row({ id: 'a' }), row({ id: 'b', current: false })]).states('u', ['a', 'b', 'c'].map((id) => ({ type: 'PREDICTION' as const, id })));
      expect([states.get('PREDICTION:a')?.status, states.get('PREDICTION:b')?.status, states.get('PREDICTION:c')?.status]).toEqual(['CURRENT', 'EDITED', 'DELETED']);
    });
  });
});

describe('goals and the regular summary (H4 stage C)', () => {
  const goal = (id: string, n: number | null, revision = 1) => ({ goalId: id, goalKey: 'STAY_ACTIVE', setOn: ago(40), revision, records: n === null ? null : { about: 'activity', recordedInPeriod: n } });
  const goals = (list: unknown[], states: Map<string, { revision: number; open: boolean }> = new Map()) => new GoalsProvider({ progress: async () => ({ goals: list }), goalStates: async () => states } as never);

  it('goals: raises one per goal with records, only their count and the day it was set, never her own goal or an empty one', async () => {
    const found = await goals([goal('g1', 4), goal('g2', 0), goal('g3', null)]).detect(ctx());
    expect(found.map((c) => [c.kind, c.support, c.params])).toEqual([['GOAL_PROGRESS', [{ type: 'GOAL', id: 'g1', revision: 1 }], { date: ago(40), n: 4 }]]);
    expect(found[0]!.supportClass).toBe('CONFIRMED_RECORD');
    expect(JSON.stringify(found)).not.toMatch(/STAY_ACTIVE|target|behind|well/i);
  });

  it('goals: never more than three in one pass, and a new count is new input', async () => {
    expect(await goals(['a', 'b', 'c', 'd', 'e'].map((id) => goal(id, 2))).detect(ctx())).toHaveLength(3);
    const a = (await goals([goal('g1', 4)]).detect(ctx()))[0]!;
    const b = (await goals([goal('g1', 5)]).detect(ctx()))[0]!;
    expect(a.dedupeKey).not.toBe(b.dedupeKey);
  });

  it('goals: ends the item when the goal is changed, archived or gone', async () => {
    const support = [{ type: 'GOAL' as const, id: 'g1', revision: 1 }];
    const check = async (states: Map<string, { revision: number; open: boolean }>) => checkSupport(support, 'CONFIRMED_RECORD', await goals([], states).states('u', support));
    expect(await check(new Map([['g1', { revision: 1, open: true }]]))).toEqual({ valid: true });
    expect(await check(new Map([['g1', { revision: 2, open: true }]]))).toMatchObject({ valid: false, reason: 'RECORD_CHANGED' });
    expect(await check(new Map([['g1', { revision: 1, open: false }]]))).toMatchObject({ valid: false, reason: 'RECORD_CHANGED' });
    expect(await check(new Map())).toMatchObject({ valid: false, reason: 'RECORD_DELETED' });
  });

  const summary = (chosen: Record<string, string | string[]>) => new SummaryScheduleProvider({ read: async () => ({ chosen }) } as never);

  it('summary: says nothing unless she chose 30, 60 or 90 days', async () => {
    for (const value of [undefined, 'OFF', '7', '45', 'x']) expect(await summary(value === undefined ? {} : { 'summary.everyDays': value }).detect(ctx())).toEqual([]);
  });

  it('summary: one item per period of her length, resting on her choice and on no health record', async () => {
    const [item] = await summary({ 'summary.everyDays': '30' }).detect(ctx());
    expect(item).toMatchObject({ kind: 'PERIODIC_SUMMARY', supportClass: 'USER_REQUEST', params: { days: 30 }, support: [{ type: 'SCHEDULE', id: 'every-30' }] });
    const same = (await summary({ 'summary.everyDays': '30' }).detect({ ...ctx(), now: new Date(NOW.getTime() + 60_000) }))[0]!;
    expect(same.dedupeKey).toBe(item!.dedupeKey);
    const later = (await summary({ 'summary.everyDays': '30' }).detect({ ...ctx(), now: new Date(NOW.getTime() + 31 * DAY) }))[0]!;
    expect(later.dedupeKey).not.toBe(item!.dedupeKey);
  });

  it('summary: ends the item when she changes or turns off her choice, and ignores another schedule\'s reference', async () => {
    const support = [{ type: 'SCHEDULE' as const, id: 'every-30' }];
    const check = async (chosen: Record<string, string>) => checkSupport(support, 'USER_REQUEST', await summary(chosen).states('u', support));
    expect(await check({ 'summary.everyDays': '30' })).toEqual({ valid: true });
    expect(await check({ 'summary.everyDays': '60' })).toMatchObject({ valid: false });
    expect(await check({ 'summary.everyDays': 'OFF' })).toMatchObject({ valid: false });
    expect(await check({})).toMatchObject({ valid: false });
    expect((await summary({}).states('u', [{ type: 'SCHEDULE', id: 'check-in-1' }])).size).toBe(0);
  });
});

describe('the registered providers keep the contract (M14.4 D16)', () => {
  const all = [new FindingsProvider(null as never, null as never), new ReadinessProvider(null as never, null as never), new RoutineProvider(null as never), new RecordsProvider(null as never, null as never), new DocumentsProvider(null as never), new MedicationsProvider(null as never), new LifeStageProvider(null as never), new AppointmentsProvider(null as never, null as never), new PredictionsProvider(null as never, null as never), new GoalsProvider(null as never), new SummaryScheduleProvider(null as never)];
  it('has no problem, and no two claim one kind', () => expect(validateProviders(all)).toEqual([]));
  it('covers every kind', () => {
    const covered = new Set<string>(all.flatMap((p) => [...p.kinds]));
    expect(KIND_KEYS.filter((k) => !covered.has(k)).sort()).toEqual([]);
  });
});
