import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { PREGNANCY_TYPES } from '../src/modules/notifications/notification-kinds.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { PLANNERS } from './helpers/quiet-background.js';
import { addSymptoms } from './helpers/symptom-diary.js';

/**
 * M12.1 stage D, the connected scenario (FND-004, FND-011, FND-016, FND-025, LSX-001 to LSX-004): a woman with PCOS who
 * tracks her cycle, plans a pregnancy, is pregnant, ends the pregnancy, and later reaches perimenopause and menopause. She never
 * rebuilds her identity, nothing she recorded is hidden or changed by any stage, and the pregnancy-ended path stops pregnancy
 * notifications without a stage, a baby record or a message. It runs as far as the records exist: postpartum has no records
 * yet (M12.5), only its stage. Synthetic data only.
 */
const TYPE = 'test.pregnancy-notice';
const NOON = new Date('2031-01-07T10:00:00Z');

describe('one history across the stages of her life (e2e, M12.1 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const me = (path: string) => `/health/profile/me/${path}`;
  const day = (value: string) => ({ value, precision: 'DAY' });
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;

  beforeAll(async () => {
    PREGNANCY_TYPES.add(TYPE);
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const planner of PLANNERS) await app.get(planner).worker.pause();
  }, 120_000);

  afterAll(async () => {
    PREGNANCY_TYPES.delete(TYPE);
    for (const planner of PLANNERS) await app.get(planner).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('keeps her history, her identity and her other contexts through every stage, and stops pregnancy notices when the pregnancy ends (LSX-001 to LSX-004)', async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    const confirm = (body: object) => http().post('/life-stage/transitions').set(her.auth).send(body);
    const stage = async () => (await http().get('/life-stage').set(her.auth).expect(200)).body.current.stage as string;
    const ids = async (path: string) => {
      const found: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await http().get(path).query({ limit: 100, ...(cursor ? { cursor } : {}) }).set(her.auth).expect(200);
        found.push(...res.body.data.map((item: { id: string }) => item.id));
        cursor = res.body.pageInfo?.nextCursor ?? null;
      } while (cursor);
      return found;
    };
    const timeline = async () => [...(await ids('/health/timeline')), ...(await ids('/health/timeline/undated'))];

    // who she is and what she lives with: entered once, before any stage
    await prisma.healthProfile.upsert({ where: { userId: her.id }, create: { userId: her.id, ...patient }, update: {} });
    const pcos = await prisma.medicalCondition.create({ data: { userId: her.id, name: 'PCOS', diagnosedOn: new Date('2020-05-01T00:00:00Z'), diagnosedPrecision: 'MONTH', ...patient } });
    await prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date('2026-01-03T00:00:00Z'), ...patient } });
    await prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date('2026-02-05T00:00:00Z'), ...patient } });
    await prisma.medication.create({ data: { userId: her.id, name: 'Metformin', ...patient } });
    await prisma.measurement.create({ data: { userId: her.id, type: 'WEIGHT', value: '61.5000', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredAt: new Date('2026-02-10T08:00:00Z'), measuredPrecision: 'DATETIME', measuredTimeZoneSource: 'NOT_CAPTURED', ...patient } });
    await addSymptoms(prisma, her.id, [{ name: 'Fatigue', day: '2026-02-11' }, { name: 'Headache', day: '2026-02-12' }]);
    await prisma.moduleSelection.create({ data: { userId: her.id, moduleKey: 'pcos', state: 'ENABLED' } });
    expect(await stage()).toBe('UNSET');

    const everything = async () => {
      const rows: Record<string, unknown> = {};
      for (const [name, load] of Object.entries({
        profile: () => prisma.healthProfile.findMany({ where: { userId: her.id } }),
        condition: () => prisma.medicalCondition.findMany({ where: { userId: her.id } }),
        cycles: () => prisma.cycleRecord.findMany({ where: { userId: her.id }, orderBy: { periodStart: 'asc' } }),
        medicines: () => prisma.medication.findMany({ where: { userId: her.id } }),
        measurements: () => prisma.measurement.findMany({ where: { userId: her.id } }),
        symptoms: () => prisma.symptomEntry.findMany({ where: { userId: her.id }, orderBy: { startedOn: 'asc' } }),
        modules: () => prisma.moduleSelection.findMany({ where: { userId: her.id } }),
        journeys: () => prisma.journeySelection.findMany({ where: { userId: her.id } }),
      })) rows[name] = await load();
      return JSON.stringify(rows);
    };
    const before = await everything();
    const timelineBefore = await timeline();

    // the stages, one confirmed move at a time; her earlier information stays exactly as it was and stays on her timeline
    const walk: Array<[string, object]> = [
      ['TRACKING', { stage: 'TRACKING', day: '2026-01-01' }],
      ['CONCEIVING', { stage: 'CONCEIVING', day: '2026-03-01' }],
    ];
    for (const [expected, body] of walk) {
      await confirm(body).expect(201);
      expect(await stage()).toBe(expected);
      expect(await everything()).toBe(before);
      const now = await timeline();
      for (const id of timelineBefore) expect(now, id).toContain(id);
    }

    // conceiving: a period of trying, which she points to; then a pregnancy she records
    const trying = await prisma.tryingPeriod.create({ data: { userId: her.id, startedOn: new Date('2026-03-01T00:00:00Z'), ...patient } });
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.suggestions.map((item: { code: string }) => item.code)).toEqual([]);
    const pregnancy = (await http().post(me('pregnancies')).set(her.auth).send({ status: 'ONGOING', startedOn: day('2026-04-01') }).expect(201)).body as { id: string; revision: number };
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.suggestions.map((item: { code: string }) => item.code)).toEqual(['ONGOING_PREGNANCY_RECORD']);
    expect(await stage()).toBe('CONCEIVING');
    await confirm({ stage: 'PREGNANT', day: '2026-04-01', supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(201);
    expect(await stage()).toBe('PREGNANT');

    // a notice that belongs to a pregnancy exists while the pregnancy does
    const planned = await app.get(NotificationsService).plan({ userId: her.id, type: TYPE, category: 'REMINDERS', templateVersion: 1, subjectRef: 'visit', window: 'w' }, NOON);
    expect(planned).toMatchObject({ planned: true });
    const stagesBefore = await prisma.lifeStageEntry.findMany({ where: { userId: her.id }, orderBy: { position: 'asc' } });
    const snapshotOfHers = await everything();

    // she ends the pregnancy record: what waits for it is closed, nothing else is created, her stage is not touched
    await http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ status: 'ENDED', endedOn: day('2026-06-01'), expectedRevision: pregnancy.revision }).expect(200);
    const deliveries = await prisma.notificationDelivery.findMany({ where: { userId: her.id, notification: { type: TYPE } } });
    expect(deliveries.length).toBeGreaterThan(0);
    for (const row of deliveries) expect(row).toMatchObject({ status: 'SUPPRESSED', failureCode: 'PREGNANCY_NOT_ONGOING' });
    expect(await prisma.lifeStageEntry.findMany({ where: { userId: her.id }, orderBy: { position: 'asc' } })).toEqual(stagesBefore);
    expect(await stage()).toBe('PREGNANT');
    expect(await everything()).toBe(snapshotOfHers);
    // the ended record is pointed out, with the period of trying that was never closed; neither is turned into a stage
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.suggestions.map((item: { code: string }) => item.code).sort((a: string, b: string) => a.localeCompare(b))).toEqual(['OPEN_TRYING_PERIOD', 'PREGNANCY_RECORD_ENDED']);

    // her stage changes only when she says so; the slot for support is empty because no content is approved
    const ended = await confirm({ stage: 'PREGNANCY_ENDED', day: '2026-06-01', supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(201);
    expect(ended.body.stage).toBe('PREGNANCY_ENDED');
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.supportResources).toEqual({ status: 'NONE_APPROVED', items: [] });

    // later in life: the same history, the same identity, and a statement that her periods stopped is offered as a suggestion, never as a stage
    await confirm({ stage: 'TRACKING', day: '2026-08-01' }).expect(201);
    await confirm({ stage: 'POSTPARTUM' }).expect(201);
    await prisma.periodsStoppedStatement.create({ data: { userId: her.id, lastPeriodOn: new Date('2026-09-01T00:00:00Z'), ...patient } });
    const offered = (await http().get('/life-stage').set(her.auth).expect(200)).body.suggestions.find((item: { code: string }) => item.code === 'PERIODS_STOPPED_STATEMENT');
    expect(offered.candidateStages).toEqual(['PERIMENOPAUSE', 'MENOPAUSE']);
    await confirm({ stage: 'PERIMENOPAUSE' }).expect(201);
    await confirm({ stage: 'MENOPAUSE' }).expect(201);
    expect(await stage()).toBe('MENOPAUSE');

    // the whole story is still there: everything she recorded first, her identity once, her conditions and modules, and every stage she confirmed
    const afterAll_ = JSON.parse(await everything());
    const first = JSON.parse(before);
    for (const key of ['profile', 'condition', 'cycles', 'medicines', 'measurements', 'modules', 'journeys']) expect(afterAll_[key], key).toEqual(first[key]);
    expect(afterAll_.symptoms).toEqual(first.symptoms);
    expect(await prisma.medicalCondition.count({ where: { id: pcos.id, userId: her.id } })).toBe(1);
    expect(await prisma.tryingPeriod.count({ where: { id: trying.id } })).toBe(1);
    const now = await timeline();
    for (const id of timelineBefore) expect(now, id).toContain(id);
    const history = (await http().get('/life-stage').set(her.auth).expect(200)).body.history as Array<{ stage: string }>;
    expect(history.map((entry) => entry.stage)).toEqual(['TRACKING', 'CONCEIVING', 'PREGNANT', 'PREGNANCY_ENDED', 'TRACKING', 'POSTPARTUM', 'PERIMENOPAUSE', 'MENOPAUSE']);
    // no baby, postpartum or feeding record came from any of it (none exists yet), and no pregnancy notice was sent
    expect(await prisma.notificationDelivery.count({ where: { userId: her.id, status: 'SENT', notification: { type: TYPE } } })).toBe(0);
  }, 180_000);
});
