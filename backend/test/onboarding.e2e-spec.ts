import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M1.6 adaptive onboarding (plan §4, §8): IDN-020, IDN-092, IDN-094,
 * IDN-096, PAH-051, PAH-053. One test per journey (tracker), cold start,
 * planned journeys as interests only, experience-only modules, consent never
 * granted, owner-only and content-free audit.
 */
describe('Adaptive onboarding (M1.6, e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  type Person = { id: string; token: string; email: string; password: string };

  async function person(): Promise<Person> {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    return { id: account.userId, email: account.email, password: account.password, token: (await login(app, account)).accessToken };
  }
  const me = async (p: Person) => (await http().get('/onboarding/me').set(bearer(p.token)).expect(200)).body;
  const modules = async (p: Person) => (await http().get('/health/profile/me/modules').set(bearer(p.token)).expect(200)).body as Array<Record<string, unknown>>;
  const moduleOf = async (p: Person, key: string) => (await modules(p)).find((m) => m.key === key) as Record<string, unknown>;
  const setJourneys = (p: Person, journeys: Array<{ key: string; state: string }>, expectedVersion: number) =>
    http().put('/onboarding/me/journeys').set(bearer(p.token)).send({ journeys, expectedVersion });
  const healthRows = async (userId: string) =>
    Promise.all([
      prisma.cycleRecord.count({ where: { userId } }),
      prisma.pregnancy.count({ where: { userId } }),
      prisma.medicalCondition.count({ where: { userId } }),
      prisma.medication.count({ where: { userId } }),
      prisma.medicalDocument.count({ where: { userId } }),
      prisma.healthConsent.count({ where: { userId } }),
    ]);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterEach(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m16_fail" ON "AuditEvent"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m16_fail"()`);
  });

  afterAll(async () => {
    try {
      if (prisma) await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await app?.close();
    }
  });

  describe('cold start (IDN-020, PAH-053, D3)', () => {
    it('a new account has nothing mandatory, the default modules, and no condition or menstruation assumed', async () => {
      const owner = await person();

      expect(await me(owner)).toMatchObject({ status: 'NOT_STARTED', version: 0, journeys: [], steps: [], prompts: [] });
      const state = await modules(owner);
      expect(state.filter((m) => m.enabled).map((m) => m.key)).toEqual(['profile', 'health-records', 'documents']);
      expect(state.every((m) => m.origin === 'DEFAULT')).toBe(true);
      expect(state.find((m) => m.key === 'cycle-tracking')).toMatchObject({ enabled: false, availability: 'AVAILABLE' });
      for (const key of ['pcos', 'migraine', 'fertility', 'menopause', 'pregnancy-journey']) {
        expect(state.find((m) => m.key === key)).toMatchObject({ enabled: false, availability: 'PLANNED' });
      }
      // Reading creates nothing.
      expect(await prisma.onboardingState.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('every existing feature works with onboarding NOT_STARTED, and it can be skipped at any point', async () => {
      const owner = await person();
      await http().post('/health/conditions').set(bearer(owner.token)).send({ name: 'Asthma', status: 'ACTIVE' }).expect(201);
      await http().post('/health/cycles').set(bearer(owner.token)).send({ periodStart: '2026-01-01' }).expect(201);
      await http().get('/health/profile/me/overview').set(bearer(owner.token)).expect(200);
      expect((await me(owner)).status).toBe('NOT_STARTED');

      expect((await http().post('/onboarding/me/skip').set(bearer(owner.token)).expect(200)).body.status).toBe('SKIPPED');
      await http().post('/health/medications').set(bearer(owner.token)).send({ name: 'After skip' }).expect(201);
    });

    it('the catalogue lists journeys and steps without any user data', async () => {
      const owner = await person();
      const catalogue = (await http().get('/onboarding/catalogue').set(bearer(owner.token)).expect(200)).body;
      expect(catalogue.catalogueVersion).toBe('v1');
      expect(catalogue.journeys.map((j: { key: string }) => j.key)).toEqual(['cycle-tracking', 'pregnancy', 'records-only', 'fertility', 'pcos', 'migraine', 'menopause']);
      expect(JSON.stringify(catalogue)).not.toContain(owner.id);
    });
  });

  describe('available journeys (IDN-096, one test each)', () => {
    it('cycle tracking: enable, intake through the record API, derived progress, resume after signing in again', async () => {
      const owner = await person();
      const after = (await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(200)).body;
      expect(after).toMatchObject({ status: 'IN_PROGRESS', version: 1, journeys: [{ key: 'cycle-tracking', state: 'ENABLED' }] });
      expect(after.steps).toEqual([expect.objectContaining({ key: 'cycle-tracking.period', state: 'PENDING', fields: ['periodStart'] })]);
      expect(after.prompts).toEqual([{ stepKey: 'cycle-tracking.period', title: 'Add a period' }]);
      expect(await moduleOf(owner, 'cycle-tracking')).toMatchObject({ enabled: true, origin: 'JOURNEY' });

      await http().post('/health/cycles').set(bearer(owner.token)).send({ periodStart: '2026-02-01' }).expect(201);

      const resumed = { ...owner, token: (await login(app, owner)).accessToken };
      const state = await me(resumed);
      expect(state.steps[0].state).toBe('DONE');
      expect(state.prompts).toEqual([]);
    });

    it('pregnancy: enables only the existing pregnancy record, with the status she chooses', async () => {
      const owner = await person();
      const after = (await setJourneys(owner, [{ key: 'pregnancy', state: 'ENABLED' }], 0).expect(200)).body;
      expect(after.steps).toEqual([expect.objectContaining({ key: 'pregnancy.record', state: 'PENDING', fields: ['status'] })]);
      expect(await moduleOf(owner, 'pregnancy-journey')).toMatchObject({ enabled: false, availability: 'PLANNED' });

      await http().post('/health/profile/me/pregnancies').set(bearer(owner.token)).send({ status: 'ENDED', endedOn: { value: null, precision: 'UNKNOWN' } }).expect(201);
      expect((await me(owner)).steps[0].state).toBe('DONE');
    });

    it('records-only: enables records and documents; the condition step requires her explicit status (D7, D12)', async () => {
      const owner = await person();
      await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }], 0).expect(200);
      expect((await me(owner)).steps.map((s: { key: string }) => s.key)).toEqual(['records-only.condition', 'records-only.medication', 'records-only.document']);

      const missing = await http().post('/onboarding/me/steps/condition').set(bearer(owner.token)).send({ name: 'Migraine' }).expect(400);
      expect(JSON.stringify(missing.body)).toMatch(/status/);
      expect(await prisma.medicalCondition.count({ where: { userId: owner.id } })).toBe(0);

      const key = `onboarding-${randomUUID()}`;
      const created = (await http().post('/onboarding/me/steps/condition').set(bearer(owner.token)).set('Idempotency-Key', key).send({ name: 'Migraine', status: 'MANAGED' }).expect(201)).body;
      expect(created).toMatchObject({ name: 'Migraine', status: 'MANAGED', provenance: { informationClass: 'USER_REPORTED' }, edited: false });
      const replay = await http().post('/onboarding/me/steps/condition').set(bearer(owner.token)).set('Idempotency-Key', key).send({ name: 'Migraine', status: 'MANAGED' }).expect(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(await prisma.medicalCondition.findMany({ where: { userId: owner.id }, select: { status: true } })).toEqual([{ status: 'MANAGED' }]);
      expect((await me(owner)).steps[0].state).toBe('DONE');
    });
  });

  describe('planned journeys are interests only (D1)', () => {
    for (const key of ['fertility', 'pcos', 'migraine', 'menopause']) {
      it(`${key}: saved as an interest, never enabled, no module, no step, no record`, async () => {
        const owner = await person();
        const refused = await setJourneys(owner, [{ key, state: 'ENABLED' }], 0).expect(400);
        expect(refused.body.error).toBe('JOURNEY_NOT_AVAILABLE');

        const saved = (await setJourneys(owner, [{ key, state: 'INTERESTED' }], 0).expect(200)).body;
        expect(saved.journeys).toEqual([expect.objectContaining({ key, state: 'INTERESTED', availability: 'PLANNED' })]);
        expect(saved.steps).toEqual([]);
        expect((await modules(owner)).filter((m) => m.enabled).map((m) => m.key)).toEqual(['profile', 'health-records', 'documents']);
        expect(await healthRows(owner.id)).toEqual([0, 0, 0, 0, 0, 0]);
        const experience = (await http().get('/health/profile/me/experience').set(bearer(owner.token)).expect(200)).body;
        expect(experience).toMatchObject({ journeys: [], interestedJourneys: [{ key }] });
      });
    }

    it('the condition step is closed unless the records-only journey is enabled', async () => {
      const owner = await person();
      await setJourneys(owner, [{ key: 'pcos', state: 'INTERESTED' }], 0).expect(200);
      const closed = await http().post('/onboarding/me/steps/condition').set(bearer(owner.token)).send({ name: 'PCOS', status: 'ACTIVE' }).expect(409);
      expect(closed.body.error).toBe('JOURNEY_NOT_ENABLED');
      expect(await prisma.medicalCondition.count({ where: { userId: owner.id } })).toBe(0);
    });
  });

  describe('the condition step (D7, D12)', () => {
    const step = (p: Person, body: unknown, key?: string) => {
      const call = http().post('/onboarding/me/steps/condition').set(bearer(p.token));
      return (key ? call.set('Idempotency-Key', key) : call).send(body as object);
    };
    const enabled = async () => {
      const owner = await person();
      await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }], 0).expect(200);
      return owner;
    };

    it('refuses a missing, null, invalid or blank status and a blank name, creating nothing', async () => {
      const owner = await enabled();
      for (const body of [
        { name: 'Asthma' },
        { name: 'Asthma', status: null },
        { name: 'Asthma', status: 'PAST' },
        { name: 'Asthma', status: '' },
        { name: 'Asthma', status: 3 },
        { name: '   ', status: 'ACTIVE' },
        { status: 'ACTIVE' },
      ]) {
        await step(owner, body).expect(400);
      }
      expect(await prisma.medicalCondition.count({ where: { userId: owner.id } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('refuses an unauthenticated request', async () => {
      await http().post('/onboarding/me/steps/condition').send({ name: 'Asthma', status: 'ACTIVE' }).expect(401);
      await http().post('/onboarding/me/steps/condition').set({ Authorization: 'Bearer not-a-token' }).send({ name: 'Asthma', status: 'ACTIVE' }).expect(401);
    });

    it('is open only while the records-only journey is enabled: closed before, open during, closed after withdrawal', async () => {
      const owner = await person();
      const body = { name: 'Asthma', status: 'ACTIVE' };
      expect((await step(owner, body).expect(409)).body.error).toBe('JOURNEY_NOT_ENABLED');

      await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }], 0).expect(200);
      await step(owner, body).expect(201);

      await setJourneys(owner, [{ key: 'records-only', state: 'INTERESTED' }], 1).expect(200);
      expect((await step(owner, { name: 'Second', status: 'ACTIVE' }).expect(409)).body.error).toBe('JOURNEY_NOT_ENABLED');
      await setJourneys(owner, [], 2).expect(200);
      await step(owner, { name: 'Third', status: 'ACTIVE' }).expect(409);
      expect(await prisma.medicalCondition.count({ where: { userId: owner.id } })).toBe(1);
    });

    it('replays the same key and request, and refuses the same key with a different request (422)', async () => {
      const owner = await enabled();
      const key = `step-${randomUUID()}`;
      const first = (await step(owner, { name: 'Asthma', status: 'ACTIVE' }, key).expect(201)).body;

      const replay = await step(owner, { name: 'Asthma', status: 'ACTIVE' }, key).expect(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body.id).toBe(first.id);

      const reused = await step(owner, { name: 'Asthma', status: 'MANAGED' }, key).expect(422);
      expect(reused.body.error).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await prisma.medicalCondition.findMany({ where: { userId: owner.id }, select: { status: true } })).toEqual([{ status: 'ACTIVE' }]);
      await step(owner, { name: 'Asthma', status: 'ACTIVE' }, 'short').expect(400);
    });

    it('a failure leaves no partial write: no condition, no audit event, no claim, the step still pending', async () => {
      const owner = await enabled();
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m16_fail"() RETURNS trigger AS $$ BEGIN
        IF NEW."metadata" ->> 'operation' = 'medical_condition_created' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "m16_fail" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m16_fail"()`);

      await step(owner, { name: 'Asthma', status: 'ACTIVE' }, `step-${randomUUID()}`).expect(500);

      expect(await prisma.medicalCondition.count({ where: { userId: owner.id } })).toBe(0);
      expect(await prisma.auditEvent.count({ where: { actorId: owner.id, resourceType: 'MEDICAL_CONDITION' } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { userId: owner.id } })).toBe(0);
      expect((await me(owner)).steps.find((s: { key: string }) => s.key === 'records-only.condition').state).toBe('PENDING');
    });
  });

  it('journey changes persist no module state: only her own explicit choices are stored', async () => {
    const owner = await person();
    await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }, { key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(200);
    await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 1).expect(200);
    await setJourneys(owner, [], 2).expect(200);
    expect(await prisma.moduleSelection.count({ where: { userId: owner.id } })).toBe(0);

    await http().put('/health/profile/me/modules/cycle-tracking').set(bearer(owner.token)).send({ enabled: true }).expect(200);
    await http().put('/health/profile/me/modules/cycle-tracking').set(bearer(owner.token)).send({ enabled: true }).expect(200);
    await http().put('/health/profile/me/modules/cycle-tracking').set(bearer(owner.token)).send({ enabled: false }).expect(200);
    await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 3).expect(200);
    expect(await prisma.moduleSelection.findMany({ where: { userId: owner.id }, select: { moduleKey: true, state: true } })).toEqual([{ moduleKey: 'cycle-tracking', state: 'DISABLED' }]);
    expect(await moduleOf(owner, 'cycle-tracking')).toMatchObject({ enabled: false, origin: 'HER_CHOICE' });
  });

  it('several journeys at once; the experience follows catalogue order from explicit choices (PAH-051)', async () => {
    const owner = await person();
    await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }, { key: 'pcos', state: 'INTERESTED' }, { key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(200);

    const experience = (await http().get('/health/profile/me/experience').set(bearer(owner.token)).expect(200)).body;
    expect(experience.journeys.map((j: { key: string }) => j.key)).toEqual(['cycle-tracking', 'records-only']);
    expect(experience.modules.map((m: { key: string }) => m.key)).toEqual(['profile', 'health-records', 'documents', 'cycle-tracking']);
    expect(experience.interestedJourneys.map((j: { key: string }) => j.key)).toEqual(['pcos']);
  });

  describe('modules (IDN-094, D5)', () => {
    it('disabling is experience-only: records, record APIs, shares and consent are untouched', async () => {
      const owner = await person();
      const clinician = await person();
      const condition = (await http().post('/health/conditions').set(bearer(owner.token)).send({ name: 'Kept', status: 'ACTIVE' }).expect(201)).body;
      await prisma.sharePermission.create({
        data: { ownerId: owner.id, recipientId: clinician.id, scopes: ['CONDITIONS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'E2E', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() },
      });
      const before = await Promise.all([prisma.sharePermission.findMany({ where: { ownerId: owner.id } }), healthRows(owner.id)]);

      const disabled = (await http().put('/health/profile/me/modules/health-records').set(bearer(owner.token)).send({ enabled: false }).expect(200)).body;
      expect(disabled).toMatchObject({ key: 'health-records', enabled: false, origin: 'HER_CHOICE' });

      await http().get(`/health/conditions/${condition.id}`).set(bearer(owner.token)).expect(200);
      await http().post('/health/conditions').set(bearer(owner.token)).send({ name: 'Still works', status: 'ACTIVE' }).expect(201);
      await http().get(`/health/conditions/${condition.id}`).set(bearer(clinician.token)).expect(200);
      expect(await prisma.sharePermission.findMany({ where: { ownerId: owner.id } })).toEqual(before[0]);
      expect((await healthRows(owner.id))[5]).toBe(before[1][5]);
    });

    it('a journey never overrides her choice; withdrawing a journey returns its modules to their default', async () => {
      const owner = await person();
      await http().put('/health/profile/me/modules/documents').set(bearer(owner.token)).send({ enabled: false }).expect(200);
      await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }, { key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(200);
      expect(await moduleOf(owner, 'documents')).toMatchObject({ enabled: false, origin: 'HER_CHOICE' });
      expect(await moduleOf(owner, 'cycle-tracking')).toMatchObject({ enabled: true, origin: 'JOURNEY' });

      await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }], 1).expect(200);
      expect(await moduleOf(owner, 'cycle-tracking')).toMatchObject({ enabled: false, origin: 'DEFAULT' });
      const history = await prisma.journeySelection.findMany({ where: { userId: owner.id, journeyKey: 'cycle-tracking' } });
      expect(history).toHaveLength(1);
      expect(history[0].withdrawnAt).not.toBeNull();
    });

    it('activation reports the consent its features need and never grants it', async () => {
      const owner = await person();
      const consentsBefore = await prisma.healthConsent.count({ where: { userId: owner.id } });

      const cycle = (await http().put('/health/profile/me/modules/cycle-tracking').set(bearer(owner.token)).send({ enabled: true }).expect(200)).body;
      expect(cycle.consentRequirements).toEqual([expect.objectContaining({ purposeKey: 'CYCLE_PREDICTION', granted: false })]);
      expect(await moduleOf(owner, 'documents')).toMatchObject({ consentRequirements: [expect.objectContaining({ purposeKey: 'DOCUMENT_REVIEW', granted: false })] });
      expect(await prisma.healthConsent.count({ where: { userId: owner.id } })).toBe(consentsBefore);
    });

    it('refuses planned and unknown modules', async () => {
      const owner = await person();
      expect((await http().put('/health/profile/me/modules/pcos').set(bearer(owner.token)).send({ enabled: true }).expect(400)).body.error).toBe('MODULE_NOT_AVAILABLE');
      expect((await http().put('/health/profile/me/modules/telepathy').set(bearer(owner.token)).send({ enabled: true }).expect(400)).body.error).toBe('MODULE_UNKNOWN');
      expect(await prisma.moduleSelection.count({ where: { userId: owner.id } })).toBe(0);
    });
  });

  describe('prompts and steps (IDN-092, D9)', () => {
    it('dismiss, postpone and stop are kept; skipping a step stores no fact', async () => {
      const owner = await person();
      await setJourneys(owner, [{ key: 'records-only', state: 'ENABLED' }], 0).expect(200);
      expect((await me(owner)).prompts.map((p: { stepKey: string }) => p.stepKey)).toEqual(['records-only.condition', 'records-only.medication', 'records-only.document']);

      await http().post('/onboarding/me/prompts/records-only.condition/dismiss').set(bearer(owner.token)).expect(200);
      const postponed = (await http().post('/onboarding/me/prompts/records-only.medication/postpone').set(bearer(owner.token)).expect(200)).body;
      expect(postponed.prompts.map((p: { stepKey: string }) => p.stepKey)).toEqual(['records-only.document']);
      const until = (await prisma.onboardingStepControl.findFirstOrThrow({ where: { userId: owner.id, control: 'PROMPT_POSTPONED' } })).until as Date;
      expect(Math.abs(until.getTime() - Date.now() - 24 * 3_600_000)).toBeLessThan(60_000);

      const skipped = (await http().post('/onboarding/me/steps/records-only.document/skip').set(bearer(owner.token)).expect(200)).body;
      expect(skipped.steps.find((s: { key: string }) => s.key === 'records-only.document').state).toBe('SKIPPED');
      expect(skipped.prompts).toEqual([]);
      expect(await healthRows(owner.id)).toEqual([0, 0, 0, 0, 0, 0]);

      await prisma.onboardingStepControl.deleteMany({ where: { userId: owner.id } });
      const stopped = (await http().post('/onboarding/me/prompts/stop').set(bearer(owner.token)).expect(200)).body;
      expect(stopped).toMatchObject({ promptsStopped: true, prompts: [] });
      await http().post('/onboarding/me/steps/nothing.here/skip').set(bearer(owner.token)).expect(400);
    });

    it('completing onboarding gates nothing and keeps her journeys', async () => {
      const owner = await person();
      await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(200);
      const done = (await http().post('/onboarding/me/complete').set(bearer(owner.token)).expect(200)).body;
      expect(done).toMatchObject({ status: 'COMPLETED', journeys: [{ key: 'cycle-tracking', state: 'ENABLED' }] });
      await setJourneys(owner, [], done.version).expect(200);
      expect((await me(owner)).status).toBe('COMPLETED');
    });
  });

  describe('integrity and privacy', () => {
    it('lost updates are refused: a stale version and concurrent first writes get 409', async () => {
      const owner = await person();
      const responses = await Promise.all([0, 1].map(() => setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 0)));
      expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
      expect((await setJourneys(owner, [], 0).expect(409)).body.error).toBe('ONBOARDING_VERSION_CONFLICT');

      // A first write must start from version 0.
      const fresh = await person();
      expect((await setJourneys(fresh, [{ key: 'cycle-tracking', state: 'ENABLED' }], 3).expect(409)).body.error).toBe('ONBOARDING_VERSION_CONFLICT');
      expect(await prisma.onboardingState.count({ where: { userId: fresh.id } })).toBe(0);
      expect(await prisma.journeySelection.count({ where: { userId: owner.id } })).toBe(1);
    });

    it('a failed journey update leaves nothing behind (one transaction)', async () => {
      const owner = await person();
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m16_fail"() RETURNS trigger AS $$ BEGIN
        IF NEW."metadata" ->> 'operation' = 'onboarding_journeys_updated' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "m16_fail" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m16_fail"()`);

      await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(500);

      expect(await prisma.onboardingState.count({ where: { userId: owner.id } })).toBe(0);
      expect(await prisma.journeySelection.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('owner-only and never shared; audit metadata names no journey, module or step', async () => {
      const owner = await person();
      const clinician = await person();
      await prisma.sharePermission.create({
        data: {
          ownerId: owner.id, recipientId: clinician.id, scopes: ['PROFILE', 'CONDITIONS', 'REPRODUCTIVE_HEALTH', 'PREGNANCY'], purposeKey: 'CLINICAL_CARE',
          purposeDescription: 'E2E', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(),
        },
      });
      await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }, { key: 'pcos', state: 'INTERESTED' }], 0).expect(200);
      await http().put('/health/profile/me/modules/documents').set(bearer(owner.token)).send({ enabled: false }).expect(200);
      await http().post('/onboarding/me/prompts/cycle-tracking.period/dismiss').set(bearer(owner.token)).expect(200);

      // Nothing the clinician can address reaches her choices; her own `me` routes show the clinician's.
      await http().get(`/health/profile/shared/${owner.id}/modules`).set(bearer(clinician.token)).expect(404);
      expect((await me(clinician)).journeys).toEqual([]);

      const audit = await prisma.auditEvent.findMany({ where: { actorId: owner.id, resourceType: { in: ['ONBOARDING', 'MODULE_SELECTION'] } } });
      expect(audit.length).toBeGreaterThanOrEqual(3);
      const text = JSON.stringify(audit.map((event) => event.metadata));
      for (const key of ['cycle-tracking', 'pcos', 'documents', 'period']) expect(text).not.toContain(key);
    });

    it('her choices are deleted with her account', async () => {
      const owner = await person();
      await setJourneys(owner, [{ key: 'cycle-tracking', state: 'ENABLED' }], 0).expect(200);
      await http().put('/health/profile/me/modules/documents').set(bearer(owner.token)).send({ enabled: false }).expect(200);
      await prisma.user.delete({ where: { id: owner.id } });
      expect(await Promise.all([
        prisma.onboardingState.count({ where: { userId: owner.id } }),
        prisma.journeySelection.count({ where: { userId: owner.id } }),
        prisma.moduleSelection.count({ where: { userId: owner.id } }),
      ])).toEqual([0, 0, 0]);
    });
  });
});
