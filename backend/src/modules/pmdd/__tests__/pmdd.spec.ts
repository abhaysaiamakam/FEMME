import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ConditionCatalogue, SHIPPED_CONDITION_DEFINITIONS } from '../../condition-modules/condition-catalogue.js';
import { isCurrent, latestExpiry, parseHelpResource } from '../../safety/help-resource.js';
import { wordingProblems } from '../../governance/content-wording.js';
import { byCycle, cyclePlace } from '../pmdd-day-view.js';
import { PMDD_MONTHLY_LIMITATIONS, summarisePmddMonths } from '../pmdd-monthly.js';
import { parseConditionPack } from '../../condition-modules/condition-pack.js';

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const place = (on: string, starts: string[]) => cyclePlace(day(on), starts.map(day));

describe('PMDD cycle day (M10.8, C1 to C7)', () => {
  it('counts the first day of the latest recorded period on or before the entry as day 1', () => {
    expect(place('2026-03-01', ['2026-02-02', '2026-03-01'])).toEqual({ periodStartedOn: '2026-03-01', cycleDay: 1, daysBeforeNextPeriod: null });
    expect(place('2026-02-28', ['2026-03-01', '2026-02-02'])).toEqual({ periodStartedOn: '2026-02-02', cycleDay: 27, daysBeforeNextPeriod: 1 });
  });
  it('is unknown with no period on or before the day, and counts a long gap as it is', () => {
    expect(place('2026-03-01', [])).toEqual({ periodStartedOn: null, cycleDay: null, daysBeforeNextPeriod: null });
    expect(place('2026-03-01', ['2026-03-02'])).toEqual({ periodStartedOn: null, cycleDay: null, daysBeforeNextPeriod: null });
    expect(place('2026-06-01', ['2026-01-01'])).toMatchObject({ cycleDay: 152, daysBeforeNextPeriod: null });
  });
  it('crosses a leap day, a year, and two records with one start', () => {
    expect(place('2028-03-01', ['2028-02-28', '2028-02-28'])).toMatchObject({ cycleDay: 3 });
    expect(place('2027-01-02', ['2026-12-30'])).toMatchObject({ cycleDay: 4 });
  });
});

describe('PMDD monthly summary (M10.8, R4, R5)', () => {
  const row = (value: string, anxiety: string | null, lowMood: string | null = null) => ({ day: day(value), irritability: null, anxiety, lowMood, dayAffected: null, lifeAffected: null });

  it('counts days at each level for one item at a time, keeping not said apart from none', () => {
    const [march, april] = summarisePmddMonths([row('2026-04-01', 'SEVERE'), row('2026-03-01', 'NONE', 'SEVERE'), row('2026-03-31', null)]);
    expect([march.month, march.daysRecorded, april.month, april.daysRecorded]).toEqual(['2026-03', 2, '2026-04', 1]);
    expect(march.items.anxiety).toEqual({ NONE: 1, A_LITTLE: 0, QUITE_A_LOT: 0, SEVERE: 0, NOT_SAID: 1 });
    expect(march.items.lowMood).toEqual({ NONE: 0, A_LITTLE: 0, QUITE_A_LOT: 0, SEVERE: 1, NOT_SAID: 1 });
    expect(Object.keys(march)).toEqual(['month', 'daysRecorded', 'items']);
    expect(summarisePmddMonths([])).toEqual([]);
  });

  it('groups entries by the recorded period they were counted from', () => {
    const entry = (value: string) => ({ day: value, cycle: place(value, ['2026-03-01', '2026-03-29']) });
    expect(byCycle(['2026-03-30', '2026-03-28', '2026-03-02', '2026-02-27'].map(entry))).toEqual([
      { periodStartedOn: '2026-03-29', daysRecorded: 1, firstDay: '2026-03-30', lastDay: '2026-03-30' },
      { periodStartedOn: '2026-03-01', daysRecorded: 2, firstDay: '2026-03-02', lastDay: '2026-03-28' },
      { periodStartedOn: null, daysRecorded: 1, firstDay: '2026-02-27', lastDay: '2026-02-27' },
    ]);
  });
});

describe('PMDD wording and reach (M10.8, S3, P2, P3)', () => {
  const sources = (root: string) => (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'))
    .map((file) => ({ file, code: readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '') }));

  it('says no one is safe, well or improving, and no cause, in any string it sends', () => {
    const strings = sources(join(process.cwd(), 'src/modules/pmdd')).flatMap(({ code }) => [...code.matchAll(/'([^'\n]*)'/g)].map((match) => match[1]));
    const said = [...strings, ...PMDD_MONTHLY_LIMITATIONS].map((text) => text.replaceAll('_', ' ').toLowerCase());
    expect(wordingProblems('PMDD', said.join('. '))).toEqual([]);
    expect(said.join(' ')).not.toMatch(/you are (safe|well|fine)|improving|getting better|nothing to worry|caused by/);
  });

  it('is read only by its module, the condition pages and her own data rights, and logs nothing', () => {
    const readers = sources(join(process.cwd(), 'src'))
      .filter(({ file, code }) => !file.startsWith('generated') && /\.pmddDay\.|"PmddDay"/.test(code))
      .map(({ file }) => file)
      .sort();
    expect(readers).toEqual(['modules/idempotency/idempotency.service.ts', 'modules/pmdd/pmdd-day-view.ts', 'modules/pmdd/pmdd-days.service.ts']);
    for (const { file, code } of sources(join(process.cwd(), 'src/modules/pmdd'))) expect(code, file).not.toMatch(/Logger|console\.|NotificationService|EmailService|Queue/);
  });

  it('keeps its pack a draft', () => {
    const file = join(process.cwd(), '../docs/clinical-governance/M10.8-pmdd-pack.draft.json');
    expect(parseConditionPack(JSON.parse(readFileSync(file, 'utf8')))).toMatchObject({ ok: true, pack: { moduleKey: 'pmdd', status: 'DRAFT', signOff: null } });
  });
});

describe('help-resource/1 (M10.8, H1 to H11)', () => {
  const KEY = 'safety-help-zz-synthetic';
  const good = { format: 'help-resource/1', region: 'zz', language: 'en', service: 'Synthetic line', contact: 'Synthetic contact 000', officialPage: 'https://example.invalid/help', checkedBy: 'A synthetic person', checkedOn: '2026-12-01', expiresOn: '2027-06-01' };
  const parse = (change: object, today = '2026-12-13', key = KEY) => parseHelpResource(key, JSON.stringify({ ...good, ...change }), today);
  const problems = (change: object) => { const result = parse(change); return result.ok ? [] : result.problems; };

  it('accepts a complete check of at most six months', () => {
    expect(parse({}).ok).toBe(true);
    expect(latestExpiry('2026-12-01')).toBe('2027-06-01');
    expect(latestExpiry('2026-08-31')).toBe('2027-02-28');
    expect(problems({ expiresOn: '2027-06-02' })).toEqual(['a check lasts at most six months']);
  });
  it('refuses every missing field, a future or impossible check, and a number in the service name', () => {
    for (const field of ['format', 'region', 'language', 'service', 'contact', 'officialPage', 'checkedBy', 'checkedOn', 'expiresOn']) {
      expect(parse({ [field]: undefined }).ok, field).toBe(false);
    }
    expect(parse({ checkedOn: '2026-12-14', expiresOn: '2027-01-01' }).ok).toBe(false);
    expect(parse({ checkedOn: '2026-02-30' }).ok).toBe(false);
    expect(parse({ officialPage: 'http://example.invalid' }).ok).toBe(false);
    expect(parse({ service: 'Line 14 416' }).ok).toBe(false);
    expect(parse({ extra: 1 }).ok).toBe(false);
    expect(parse({}, '2026-12-13', 'safety-help-yy-synthetic').ok).toBe(false);
    for (const body of ['{', '[]', 'null', '"text"']) expect(parseHelpResource(KEY, body, '2026-12-13').ok, body).toBe(false);
  });
  it('counts through its expiry day and not after', () => {
    const result = parse({});
    if (!result.ok) throw new Error('expected a resource');
    expect(isCurrent(result.resource, '2027-06-01')).toBe(true);
    expect(isCurrent(result.resource, '2027-06-02')).toBe(false);
  });
});

describe('PMDD release and boundaries (M10.8)', () => {
  it('is not available, once released, while no help resource is verified (H10)', () => {
    const catalogue = new ConditionCatalogue(SHIPPED_CONDITION_DEFINITIONS, { get: () => undefined } as never);
    catalogue.release = () => 'APPROVED';
    const availability = (verified: boolean) => catalogue.modules(verified).find((item) => item.key === 'pmdd')!.availability;
    expect(catalogue.needsHelpResource('pmdd')).toBe(true);
    expect(catalogue.needsHelpResource('migraine')).toBe(false);
    expect(availability(false)).not.toBe('AVAILABLE');
    expect(availability(true)).toBe('AVAILABLE');
  });

  it('asks nothing about self-harm, reads no text and computes no score (S5, R3)', () => {
    const root = join(process.cwd(), 'src/modules/pmdd');
    const code = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'))
      .map((file) => readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''))
      .join('\n');
    expect(code).not.toMatch(/self.?harm|suicid|journal|\.note\b|score|threshold|average|diagnos/i);
    const model = /^model PmddDay \{[\s\S]*?^\}/m.exec(readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8'))![0];
    expect(model).not.toMatch(/String\?\s|self.?harm|suicid|note|text/i);
  });
});
