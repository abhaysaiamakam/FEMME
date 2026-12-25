import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiRetrievalService } from '../src/modules/ai-orchestrator/ai-retrieval.service.js';
import { AiContextAssembler } from '../src/modules/ai-orchestrator/ai-context.service.js';
import { AiSettingsService } from '../src/modules/ai-platform/ai-settings.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { FindingsReadService, type FindingView } from '../src/modules/findings/findings-read.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';

/**
 * M13.2 stage B2, against amendment 1 (D18, D19, AC11, AC12): descriptive series over her records and her position in her cycle,
 * as FEMME AI would be given them. Consent decisions are stood in for. No model is called. Synthetic data only.
 */
describe('Series and cycle position in the context (e2e, M13.2 stage B2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assembler: AiContextAssembler;
  let settings: AiSettingsService;
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const views = new Map<string, FindingView[]>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const JUDGING = /\b(high|low|normal|abnormal|rising|falling|improv\w*|worsen\w*|increas\w*|decreas\w*|elevated|trend\w*|better|worse)\b/i;

  /** A woman with two years of results and cycles, and no pregnancy unless asked for. */
  const woman = async (tag: string, options: { pregnant?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    for (const [offset, value] of [[800, '9.9'], [600, '2.1'], [300, '3.4'], [30, '4.2']] as const) await make('laboratoryResult', { testName: `Hormone ${tag}`, value, unit: 'mIU/L', collectedOn: day(ago(offset)), collectedPrecision: 'DAY' });
    for (const [offset, value] of [[200, '61.0'], [100, '62.5'], [10, '60.5']] as const) await make('measurement', { type: 'WEIGHT', value, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredAt: new Date(`${ago(offset)}T08:00:00Z`), measuredPrecision: 'DATETIME', measuredTimeZoneSource: 'NOT_CAPTURED' });
    for (const offset of [100, 72, 44, 17]) await make('cycleRecord', { periodStart: day(ago(offset)), periodEnd: day(ago(offset - 4)) });
    if (options.pregnant) await make('pregnancy', { status: 'ONGOING', startedOn: day(ago(60)), startedPrecision: 'DAY' });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS', 'CYCLE_PREDICTION', 'CYCLE_INSIGHTS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId, tag };
  };
  const ask = (userId: string, question: string) => assembler.assemble(userId, { question });
  const text = (context: Awaited<ReturnType<typeof ask>>, origin?: string) => context.facts.filter((fact) => !origin || fact.origin === origin).map((fact) => fact.text).join('\n');
  const owner = async (table: string, id: string) => (await prisma.$queryRawUnsafe<Array<{ userId: string }>>(`SELECT "userId" FROM "${table}" WHERE "id" = $1`, id))[0]?.userId;
  const view = (analysisKey: string, result: unknown): FindingView => ({
    id: `f-${randomUUID().slice(0, 8)}`, analysisKey, analysisVersion: 1, findingType: 'estimate', subjectKey: '', contentClass: 'VALIDATED_CALCULATION', outcome: 'RESULT', insufficientReasons: [], result, dataQuality: {}, missingInformation: [], limitations: [], uncertainty: {},
    provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' }, inputHash: 'h', consentPurpose: 'CYCLE_PREDICTION', computedAt: new Date().toISOString(), status: 'CURRENT', current: true, staleSince: null, supersededAt: null, supersededById: null,
    inputs: [{ recordTable: 'CycleRecord', recordId: 'c', wholeTable: true, recordRevision: null }], rules: [{ key: 'r', kind: 'THRESHOLD', version: 1 }],
  });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    assembler = app.get(AiContextAssembler);
    settings = app.get(AiSettingsService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
    vi.spyOn(app.get(FindingsReadService), 'list').mockImplementation(async (userId: string) => views.get(userId) ?? []);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('gives a series for a laboratory test over two years, leaving out what is older than the window', async () => {
    const her = await woman(`A${randomUUID().slice(0, 6)}`);
    const context = await ask(her.userId, 'How has my hormone level changed?');
    const series = context.facts.filter((fact) => fact.origin === 'SERIES' && fact.category === 'LABS_AND_DOCUMENTS');
    expect(series).toHaveLength(1);
    expect(series[0].text).toBe(`Series: 'Hormone ${her.tag}' (mIU/L), 3 values from ${ago(600)} to ${ago(30)}: first 2.1, latest 4.2, previous 3.4, difference +0.8, lowest 2.1, highest 4.2 (descriptive: not an interpretation)`);
    expect(series[0].text).not.toContain('9.9');
  });

  it('gives a series for a measurement and for her cycle length', async () => {
    const her = await woman(`B${randomUUID().slice(0, 6)}`);
    const context = await ask(her.userId, 'How has my weight and my cycle length changed?');
    const weight = context.facts.find((fact) => fact.domain === 'measurements' && fact.origin === 'SERIES')!;
    // weights are stated in the canonical unit of mass, which the unit registry converts to exactly
    expect(weight.text).toBe(`Series: 'Weight' (g), 3 values from ${ago(200)} to ${ago(10)}: first 61000, latest 60500, previous 62500, difference -2000, lowest 60500, highest 62500 (descriptive: not an interpretation)`);
    const lengths = context.facts.find((fact) => fact.kind === 'cycle-length')!;
    expect(lengths.text).toBe('Series: \'Cycle length\' (days), 3 values from ' + ago(72) + ' to ' + ago(17) + ': first 28, latest 27, previous 28, difference -1, lowest 27, highest 28 (descriptive: not an interpretation)');
  });

  it('says nothing judging in any series, and every record a series rests on is hers', async () => {
    const her = await woman(`C${randomUUID().slice(0, 6)}`);
    const other = await woman(`D${randomUUID().slice(0, 6)}`);
    const context = await ask(her.userId, 'How have my results, my weight and my cycle changed?');
    const series = context.facts.filter((fact) => fact.origin === 'SERIES');
    expect(series.length).toBeGreaterThanOrEqual(3);
    for (const fact of series) {
      expect(fact.text, fact.text).not.toMatch(JUDGING);
      for (const ref of [fact.ref, ...(fact.alsoRefs ?? [])]) expect(await owner(ref.table, ref.id), `${fact.token} ${ref.table}`).toBe(her.userId);
    }
    expect(JSON.stringify(context)).not.toContain(other.tag);
  });

  it('makes no series for a kind she did not allow, and drops it from the very next request when she withdraws it', async () => {
    const her = await woman(`E${randomUUID().slice(0, 6)}`);
    expect(text(await ask(her.userId, 'How have my results, my weight and my cycle changed?'), 'SERIES')).toContain("Series: 'Weight'");
    await settings.update(her.userId, { categories: ['LABS_AND_DOCUMENTS', 'REPRODUCTIVE'] });
    const after = await ask(her.userId, 'How have my results, my weight and my cycle changed?');
    expect(text(after, 'SERIES')).not.toContain("Series: 'Weight'");
    expect(text(after, 'SERIES')).toContain(`Hormone ${her.tag}`);
    await settings.update(her.userId, { categories: [] });
    expect((await ask(her.userId, 'How have my results, my weight and my cycle changed?')).facts.filter((fact) => fact.origin === 'SERIES')).toEqual([]);
  });

  it('puts the series a question names first when there are more than the limit', async () => {
    const her = await woman(`F${randomUUID().slice(0, 6)}`);
    for (let i = 0; i < 10; i += 1) for (const [offset, value] of [[90, '1'], [30, '2'], [5, '3']] as const) await db().laboratoryResult.create({ data: { userId: her.userId, ...p, testName: `Extra${String.fromCharCode(97 + i).repeat(4)}`, value, unit: 'x', collectedOn: day(ago(offset)), collectedPrecision: 'DAY' } });
    const context = await ask(her.userId, 'Tell me about my extraj results');
    const series = context.facts.filter((fact) => fact.origin === 'SERIES');
    expect(series).toHaveLength(8);
    // the named series is chosen though, by title alone, it would have been left out; the final order of facts is by date
    expect(series.some((fact) => fact.text.startsWith("Series: 'Extrajjjj"))).toBe(true);
    const unasked = await ask(her.userId, 'Tell me about my results');
    expect(unasked.facts.some((fact) => fact.text.startsWith("Series: 'Extrajjjj"))).toBe(false);
  });

  it("states where she is in her cycle by the calendar's own rules: the cycle day, and no phase it cannot support", async () => {
    const her = await woman(`G${randomUUID().slice(0, 6)}`);
    const context = await ask(her.userId, 'When is my next period?');
    const position = context.facts.find((fact) => fact.kind === 'CYCLE_POSITION')!;
    expect(position.text).toMatch(new RegExp(`^Cycle position today: cycle day 18 of the cycle that began ${ago(17)}; phase not known: `));
    expect(position).toMatchObject({ origin: 'DERIVED', category: 'REPRODUCTIVE', rules: ['cycle-phase-mapping-1.0.0'] });
    expect(await owner(position.ref.table, position.ref.id)).toBe(her.userId);
    // a pregnancy she did not mention is still asked for beside her cycle, so it can be ruled out
    expect(context.categories.used).toContain('PREGNANCY');
  });

  it('gives an estimated phase only when current estimates of hers exist, and drops it when her consent for them goes', async () => {
    const her = await woman(`H${randomUUID().slice(0, 6)}`);
    views.set(her.userId, [
      view('cycle-prediction', { predictedDate: ago(-11), intervals: [], engineVersion: 'v1' }),
      view('fertility-estimate', { ovulation: { date: ago(3) }, fertileWindow: { start: { date: ago(8) }, end: { date: ago(2) } }, engineVersion: 'v1' }),
    ]);
    const position = (context: Awaited<ReturnType<typeof ask>>) => context.facts.find((fact) => fact.kind === 'CYCLE_POSITION')!.text;
    expect(position(await ask(her.userId, 'Where am I in my cycle?'))).toContain('estimated phase: luteal, resting on a current ovulation estimate and a current next-period estimate');
    decisions.set(`${her.userId}|CYCLE_PREDICTION`, false);
    expect(position(await ask(her.userId, 'Where am I in my cycle?'))).toContain('phase not known');
  });

  it('gives no cycle position during an ongoing pregnancy', async () => {
    const her = await woman(`I${randomUUID().slice(0, 6)}`, { pregnant: true });
    const context = await ask(her.userId, 'Where am I in my cycle?');
    expect(context.facts.find((fact) => fact.kind === 'CYCLE_POSITION')!.text).toBe('Cycle position today: not given while a pregnancy is recorded as ongoing');
    expect(text(context)).not.toMatch(/cycle day \d/);
  });

  it('says it cannot tell when she has not allowed pregnancy records, and gives no position when she has not allowed her cycle', async () => {
    const her = await woman(`J${randomUUID().slice(0, 6)}`, { pregnant: true });
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    const withheld = await ask(her.userId, 'Where am I in my cycle?');
    expect(withheld.facts.find((fact) => fact.kind === 'CYCLE_POSITION')!.text).toMatch(/not given, because pregnancy records are not available/);
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    expect((await ask(her.userId, 'Where am I in my cycle?')).facts.some((fact) => fact.kind === 'CYCLE_POSITION')).toBe(false);
  });

  it('makes no series and no cycle position from records of a kind that was not used, even if the longer window were to hand them over', async () => {
    const her = await woman(`L${randomUUID().slice(0, 6)}`);
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const retrieval = app.get(AiRetrievalService);
    const full = await (async () => {
      await settings.update(her.userId, { categories: ['LABS_AND_DOCUMENTS', 'MEASUREMENTS', 'REPRODUCTIVE', 'PREGNANCY'] });
      const raw = await retrieval.retrieveRaw(her.userId);
      return retrieval.longitudinal(raw)!;
    })();
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const spy = vi.spyOn(retrieval, 'longitudinal').mockReturnValue(full);
    try {
      const context = await ask(her.userId, 'How have my results, my weight and my cycle changed?');
      expect(context.facts.filter((fact) => fact.origin === 'SERIES')).toEqual([]);
      expect(context.facts.some((fact) => fact.kind === 'CYCLE_POSITION')).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('makes no cycle position for a woman with no recorded period', async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${created.userId}|${purpose}`, true);
    expect((await ask(created.userId, 'Where am I in my cycle?')).facts.some((fact) => fact.kind === 'CYCLE_POSITION')).toBe(false);
  });
});
