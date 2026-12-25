import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { PERMISSION_SCOPES } from '../src/modules/access-control/constants/permission-scopes.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';

/**
 * M1.5 stage B: typed profile sections (plan §3.3–3.8; IDN-004, IDN-008,
 * IDN-009, IDN-085, IDN-090, HDF-015, FND-047, HDF-028). API and database
 * enforce the same rules; partial dates never become more precise.
 */
describe('Typed profile sections (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const me = (path: string) => `/health/profile/me/${path}`;
  const month = (value: string) => ({ value, precision: 'MONTH' });
  const day = (value: string) => ({ value, precision: 'DAY' });
  const unknown = { value: null, precision: 'UNKNOWN' };

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    return { id: account.userId, token: (await login(app, account)).accessToken };
  }

  async function share(scopes: string[]) {
    await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
    await prisma.sharePermission.create({
      data: {
        ownerId: owner.id, recipientId: other.id, scopes, purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'E2E section scope check', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(),
      },
    });
  }

  const revisionsOf = (recordId: string) =>
    prisma.recordRevision.findMany({ where: { recordId }, orderBy: { revision: 'asc' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    for (const table of ['reproductiveHistory', 'pregnancy', 'contraceptionPeriod', 'allergy', 'familyHistoryEntry', 'lifestyleProfile', 'healthGoal'] as const) {
      await (prisma[table] as unknown as { deleteMany(args: unknown): Promise<unknown> }).deleteMany({ where: { userId: { in: userIds } } });
    }
    // Assertions are append-only; account-scoped cleanup goes through the cascade-only path.
    await prisma.$executeRawUnsafe(`ALTER TABLE "ProfileSectionAssertion" DISABLE TRIGGER "ProfileSectionAssertion_guard"`);
    await prisma.profileSectionAssertion.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.$executeRawUnsafe(`ALTER TABLE "ProfileSectionAssertion" ENABLE TRIGGER "ProfileSectionAssertion_guard"`);
    await prisma.medicalCondition.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.healthEvent.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.medication.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: { in: userIds } } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('partial dates and provenance', () => {
    it('stores calendar precision exactly and never returns the stored first-of-period date', async () => {
      const created = await http()
        .post(me('pregnancies'))
        .set(bearer(owner.token))
        .send({ status: 'ENDED', startedOn: month('2019-03'), endedOn: { value: '2019', precision: 'YEAR' }, outcome: 'LIVE_BIRTH' })
        .expect(201);

      expect(created.body).toMatchObject({
        startedOn: { value: '2019-03', precision: 'MONTH' },
        endedOn: { value: '2019', precision: 'YEAR' },
        outcome: 'LIVE_BIRTH',
        outcomeBasis: 'STATED',
        revision: 1,
        provenance: { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', inputChannel: 'FORM' },
      });
      expect(JSON.stringify(created.body)).not.toContain('2019-03-01');
      expect(created.body).not.toHaveProperty('startedPrecision');

      for (const body of [
        { status: 'ENDED', startedOn: { value: '2019-03-01', precision: 'MONTH' } },
        { status: 'ENDED', startedOn: day('2999-01-01') },
        { status: 'ENDED', startedOn: { value: '2019-03-14T10:00:00Z', precision: 'DATETIME' } },
        { status: 'ENDED', startedOn: day('2020-05-01'), endedOn: day('2020-04-01') },
      ]) {
        await http().post(me('pregnancies')).set(bearer(owner.token)).send(body).expect(400);
      }
    });

    it('refuses misaligned or datetime partial dates at the database too', async () => {
      await expectDbError(
        prisma.familyHistoryEntry.create({ data: { userId: owner.id, relative: 'MOTHER', conditionText: 'x', ...patient } }).then(() =>
          prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', startedOn: new Date('2019-03-14'), startedPrecision: 'MONTH', ...patient } }),
        ),
        /violates check constraint "Pregnancy_started_date"/,
      );
      await expectDbError(
        prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', startedOn: new Date('2019-03-14'), startedPrecision: 'DATETIME', ...patient } }),
        /violates check constraint "Pregnancy_started_date"/,
      );
    });
  });

  describe('allergies (§3.4)', () => {
    it('represents all five cases and keeps a refuted allergy labelled, never resolved', async () => {
      const suspected = (await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Penicillin', category: 'DRUG', assertion: 'SUSPECTED' }).expect(201)).body;
      expect(suspected).toMatchObject({ assertion: 'SUSPECTED', assessment: null, clinicalStatus: 'ACTIVE', provenance: { verification: 'UNVERIFIED' } });

      const reaction = (await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Peanut', category: 'FOOD', assertion: 'REACTION_REPORTED', reaction: 'Hives' }).expect(201)).body;

      // Confirmed (as reported by her): verification stays UNVERIFIED, reason ASSESSMENT_RECORDED.
      const confirmed = await http()
        .post(me(`allergies/${reaction.id}/assessment`))
        .set(bearer(owner.token))
        .send({ assessment: 'CONFIRMED', assessedOn: month('2024-02') })
        .expect(201);
      expect(confirmed.body).toMatchObject({ assessment: 'CONFIRMED', assessmentReportedBy: 'PATIENT', clinicalStatus: 'ACTIVE', provenance: { verification: 'UNVERIFIED' } });
      expect((await revisionsOf(reaction.id)).map((r) => r.reasonCode)).toEqual(['ASSESSMENT_RECORDED']);

      // Refuted: kept, no clinical status, excluded unless include=all.
      const refuted = await http()
        .post(me(`allergies/${suspected.id}/assessment`))
        .set(bearer(owner.token))
        .send({ assessment: 'REFUTED', assessedOn: day('2024-03-10'), note: 'Skin test negative' })
        .expect(201);
      expect(refuted.body).toMatchObject({ assessment: 'REFUTED', clinicalStatus: null, assertion: 'SUSPECTED' });
      const visible = (await http().get(me('allergies')).set(bearer(owner.token)).expect(200)).body.items.map((a: { id: string }) => a.id);
      expect(visible).toEqual([reaction.id]);
      const all = (await http().get(`${me('allergies')}?include=all`).set(bearer(owner.token)).expect(200)).body.items.map((a: { id: string }) => a.id);
      expect(all.sort((a: string, b: string) => a.localeCompare(b))).toEqual([reaction.id, suspected.id].sort((a, b) => a.localeCompare(b)));

      // Re-assessment needs its own date; a refuted allergy has no status to set.
      await http().post(me(`allergies/${suspected.id}/assessment`)).set(bearer(owner.token)).send({ assessment: 'CONFIRMED', assessedOn: day('2024-03-10') }).expect(409);
      // An assessment is never removed, even by a direct write under the assessment reason.
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'ASSESSMENT_RECORDED', note: null });
          await tx.allergy.update({ where: { id: reaction.id }, data: { assessment: null, assessedOn: null, assessedPrecision: null, assessmentReportedBy: null } });
        }),
        /An allergy assessment cannot be removed/,
      );
      await http().patch(me(`allergies/${suspected.id}`)).set(bearer(owner.token)).send({ clinicalStatus: 'ACTIVE' }).expect(409);
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'STATUS_CHANGE', note: null });
          await tx.allergy.update({ where: { id: suspected.id }, data: { clinicalStatus: 'ACTIVE' } });
        }),
        /Allergy_refuted_has_no_status/,
      );

      // No longer active: a status change, never a correction.
      const resolved = await http().patch(me(`allergies/${reaction.id}`)).set(bearer(owner.token)).send({ clinicalStatus: 'RESOLVED' }).expect(200);
      expect(resolved.body).toMatchObject({ clinicalStatus: 'RESOLVED', corrected: false });
      expect((await revisionsOf(reaction.id)).map((r) => r.reasonCode)).toEqual(['ASSESSMENT_RECORDED', 'STATUS_CHANGE']);
    });

    it('keeps the assertion immutable and refuses clinician assessments by a patient at the database', async () => {
      const allergy = (await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Latex', category: 'LATEX', assertion: 'SUSPECTED' }).expect(201)).body;
      await http().patch(me(`allergies/${allergy.id}`)).set(bearer(owner.token)).send({ assertion: 'REACTION_REPORTED' }).expect(400);

      const patientEdit = (data: Record<string, unknown>, reasonCode = 'USER_EDIT') =>
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: reasonCode as 'USER_EDIT', note: null });
          await tx.allergy.update({ where: { id: allergy.id }, data });
        });
      await expectDbError(patientEdit({ assertion: 'REACTION_REPORTED' }), /original allergy assertion is immutable/);
      await expectDbError(patientEdit({ assessment: 'CONFIRMED', assessedPrecision: 'UNKNOWN', assessmentReportedBy: 'PATIENT' }), /only by an assessment action/);
      await expectDbError(
        patientEdit({ assessment: 'CONFIRMED', assessedPrecision: 'UNKNOWN', assessmentReportedBy: 'CLINICIAN' }, 'ASSESSMENT_RECORDED'),
        /cannot record a clinician assessment/,
      );
      await expectDbError(
        prisma.allergy.create({ data: { userId: owner.id, substance: 'x', category: 'FOOD', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', assessment: 'CONFIRMED', assessedPrecision: 'UNKNOWN', assessmentReportedBy: 'PATIENT', ...patient } }),
        /only by an assessment action/,
      );
    });

    it('allows one active allergy per substance, ignoring case and spacing', async () => {
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Shellfish', category: 'FOOD', assertion: 'SUSPECTED' }).expect(201);
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: '  shellFISH ', category: 'FOOD', assertion: 'SUSPECTED' }).expect(409);
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Shellfish', category: 'FOOD', assertion: 'SUSPECTED', clinicalStatus: 'RESOLVED' }).expect(201);
    });
  });

  describe('pregnancy identity (§3.5)', () => {
    it('allows at most one ongoing pregnancy, even under a race', async () => {
      const responses = await Promise.all([0, 1].map(() => http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ONGOING', startedOn: month('2026-08') })));
      expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ONGOING', outcome: 'LIVE_BIRTH' }).expect(400);
    });

    it('never infers an outcome, and changes a recorded outcome or reopens only as a correction', async () => {
      const ended = (await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', endedOn: unknown }).expect(201)).body;
      expect(ended).toMatchObject({ outcome: null, outcomeBasis: null, endedOn: { value: null, precision: 'UNKNOWN' } });

      await http().patch(me(`pregnancies/${ended.id}`)).set(bearer(owner.token)).send({ outcome: 'UNDISCLOSED' }).expect(200);
      await http().patch(me(`pregnancies/${ended.id}`)).set(bearer(owner.token)).send({ outcome: 'MISCARRIAGE' }).expect(409);
      const corrected = await http().patch(me(`pregnancies/${ended.id}`)).set(bearer(owner.token)).send({ outcome: 'MISCARRIAGE', revisionReason: 'USER_CORRECTION' }).expect(200);
      expect(corrected.body).toMatchObject({ outcome: 'MISCARRIAGE', outcomeBasis: 'STATED', corrected: true });

      await http().patch(me(`pregnancies/${ended.id}`)).set(bearer(owner.token)).send({ status: 'ONGOING', outcome: null, endedOn: null }).expect(409);
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.pregnancy.update({ where: { id: ended.id }, data: { status: 'ONGOING', outcome: null, outcomeBasis: null, endedOn: null, endedPrecision: null } });
        }),
        /An ended pregnancy can be reopened only as a correction/,
      );

      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.pregnancy.update({ where: { id: ended.id }, data: { outcome: 'STILLBIRTH' } });
        }),
        /changed only as a correction/,
      );
      await expectDbError(
        prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', outcome: 'LIVE_BIRTH', outcomeBasis: 'DERIVED', ...patient } }),
        /Pregnancy_basis_stated_in_m15/,
      );
      await expectDbError(
        prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', outcome: null, outcomeBasis: 'STATED', ...patient } }),
        /Pregnancy_outcome_basis/,
      );
      await expectDbError(
        prisma.pregnancy.create({ data: { userId: owner.id, status: 'ONGOING', outcome: 'LIVE_BIRTH', outcomeBasis: 'STATED', ...patient } }),
        /Pregnancy_ongoing_has_no_end/,
      );
    });

    it('accepts any stated number of babies from one upwards, with no clinical upper limit (plan §3.5)', async () => {
      const many = (await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', plurality: 9, endedOn: unknown }).expect(201)).body;
      expect(many.plurality).toBe(9);
      await http().patch(me(`pregnancies/${many.id}`)).set(bearer(owner.token)).send({ plurality: 12 }).expect(200);
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', plurality: 0 }).expect(400);
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', plurality: 2_147_483_648 }).expect(400);

      const direct = await prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', plurality: 10, ...patient } });
      expect(direct.plurality).toBe(10);
      await expectDbError(prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', plurality: 0, ...patient } }), /Pregnancy_plurality/);
    });

    it('refuses section dates in the future (plan §3.6, §4.4)', async () => {
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'IMPLANT', startedOn: { value: '2999-01', precision: 'MONTH' }, isCurrent: true }).expect(400);
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', endedOn: { value: '2999', precision: 'YEAR' } }).expect(400);
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Pollen', category: 'ENVIRONMENTAL', assertion: 'SUSPECTED', onsetOn: day('2999-01-01') }).expect(400);
    });

    it('refuses to reduce the baby count under a stated MIXED and offers one explicit correction', async () => {
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', outcome: 'MIXED', plurality: 1 }).expect(400);
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', outcome: 'OTHER' }).expect(400);
      const twins = (await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', outcome: 'MIXED', plurality: 2 }).expect(201)).body;

      const auditBefore = await prisma.auditEvent.count({ where: { resourceId: twins.id } });
      const conflict = await http().patch(me(`pregnancies/${twins.id}`)).set(bearer(owner.token)).send({ plurality: 1 }).expect(409);
      expect(conflict.body).toMatchObject({ error: 'PREGNANCY_OUTCOME_CONFLICT' });
      expect(await revisionsOf(twins.id)).toHaveLength(0);
      expect(await prisma.auditEvent.count({ where: { resourceId: twins.id } })).toBe(auditBefore);

      const fixed = await http()
        .patch(me(`pregnancies/${twins.id}`))
        .set(bearer(owner.token))
        .send({ plurality: 1, outcome: 'LIVE_BIRTH', revisionReason: 'USER_CORRECTION' })
        .expect(200);
      expect(fixed.body).toMatchObject({ plurality: 1, outcome: 'LIVE_BIRTH', revision: 2 });
      const revisions = await revisionsOf(twins.id);
      expect(revisions).toHaveLength(1);
      expect(revisions[0]).toMatchObject({ reasonCode: 'USER_CORRECTION' });
      expect(revisions[0].changedFields).toEqual(expect.arrayContaining(['plurality', 'outcome']));
      expect(await prisma.auditEvent.count({ where: { resourceId: twins.id, action: 'UPDATE' } })).toBe(1);

      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
          await tx.pregnancy.update({ where: { id: twins.id }, data: { outcome: 'MIXED' } });
        }),
        /Pregnancy_mixed_plurality/,
      );
    });
  });

  describe('contraception (§3.6)', () => {
    it('enforces current/ended consistency, unknown ends and new periods on resumption', async () => {
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'IMPLANT', startedOn: month('2020-01'), isCurrent: true, endedOn: month('2021-01') }).expect(400);
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'IMPLANT', startedOn: month('2020-01'), isCurrent: false }).expect(400);
      const ended = (await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'COMBINED_PILL', startedOn: { value: '2015', precision: 'YEAR' }, isCurrent: false, endedOn: unknown }).expect(201)).body;
      expect(ended.endedOn).toEqual({ value: null, precision: 'UNKNOWN' });
      await http().patch(me(`contraception/${ended.id}`)).set(bearer(owner.token)).send({ isCurrent: true, endedOn: null }).expect(409);
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.contraceptionPeriod.update({ where: { id: ended.id }, data: { isCurrent: true, endedOn: null, endedPrecision: null } });
        }),
        /An ended contraception period can be reopened only as a correction/,
      );
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'COMBINED_PILL', startedOn: month('2023-05'), isCurrent: true }).expect(201);
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'COMBINED_PILL', startedOn: month('2024-05'), isCurrent: true }).expect(409);
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'CONDOM', startedOn: unknown, isCurrent: true }).expect(201);
    });

    it('links only her own medication, at the database, and records a removed link as a system revision', async () => {
      const mine = await prisma.medication.create({ data: { userId: owner.id, name: 'Desogestrel', ...patient } });
      const theirs = await prisma.medication.create({ data: { userId: other.id, name: 'Other', ...patient } });

      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'PROGESTOGEN_ONLY_PILL', startedOn: month('2024-01'), isCurrent: true, medicationId: theirs.id }).expect(400);
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Other', category: 'DRUG', assertion: 'SUSPECTED', medicationId: theirs.id }).expect(400);
      const linked = (await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'PROGESTOGEN_ONLY_PILL', startedOn: month('2024-01'), isCurrent: true, medicationId: mine.id }).expect(201)).body;

      await http().delete(`/health/medications/${mine.id}`).set(bearer(owner.token)).expect(200);
      const after = await prisma.contraceptionPeriod.findUniqueOrThrow({ where: { id: linked.id } });
      expect(after).toMatchObject({ medicationId: null, userId: owner.id });
      expect((await revisionsOf(linked.id))[0]).toMatchObject({ actorKind: 'SYSTEM', reasonCode: 'LINKED_RECORD_REMOVED' });
    });
  });

  describe('goals (§3.7)', () => {
    it('keeps catalogue keys unique among active goals, allows several custom goals, and follows the lifecycle', async () => {
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'CURE_EVERYTHING' }).expect(400);
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'OTHER' }).expect(400);
      const cycle = (await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'UNDERSTAND_MY_CYCLE' }).expect(201)).body;
      expect(cycle).toMatchObject({ status: 'ACTIVE', label: 'Understand my menstrual cycle' });
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'UNDERSTAND_MY_CYCLE' }).expect(409);

      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'OTHER', customText: 'Walk more' }).expect(201);
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'OTHER', customText: 'Drink water' }).expect(201);
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'OTHER', customText: '  walk   MORE ' }).expect(409);

      const achieved = (await http().patch(me(`goals/${cycle.id}`)).set(bearer(owner.token)).send({ status: 'ACHIEVED' }).expect(200)).body;
      expect(achieved.achievedAt).toEqual(expect.any(String));
      const archived = (await http().patch(me(`goals/${cycle.id}`)).set(bearer(owner.token)).send({ status: 'ARCHIVED' }).expect(200)).body;
      expect(archived).toMatchObject({ status: 'ARCHIVED', achievedAt: achieved.achievedAt });
      await http().patch(me(`goals/${cycle.id}`)).set(bearer(owner.token)).send({ status: 'ACHIEVED' }).expect(409);
      const reactivated = (await http().patch(me(`goals/${cycle.id}`)).set(bearer(owner.token)).send({ status: 'ACTIVE' }).expect(200)).body;
      expect(reactivated).toMatchObject({ status: 'ACTIVE', achievedAt: null, archivedAt: null });
      expect((await revisionsOf(cycle.id)).map((r) => r.reasonCode)).toEqual(['STATUS_CHANGE', 'STATUS_CHANGE', 'STATUS_CHANGE']);

      await http().patch(me(`goals/${cycle.id}`)).set(bearer(owner.token)).send({ goalKey: 'STAY_ACTIVE' }).expect(400);
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.healthGoal.update({ where: { id: cycle.id }, data: { goalKey: 'STAY_ACTIVE' } });
        }),
        /goal key is immutable/,
      );
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.healthGoal.update({ where: { id: cycle.id }, data: { achievedAt: new Date('2020-01-01T00:00:00Z') } });
        }),
        /Goal transition times are set by the database/,
      );
      await expectDbError(
        prisma.healthGoal.create({ data: { userId: owner.id, goalKey: 'NOTICE_SLEEP', status: 'ACHIEVED', ...patient } }),
        /A goal starts active/,
      );

      const audit = await prisma.auditEvent.findMany({ where: { resourceType: 'HEALTH_GOAL', resourceId: cycle.id } });
      expect(JSON.stringify(audit.map((row) => row.metadata))).not.toMatch(/UNDERSTAND_MY_CYCLE|Walk/);
    });

    it('is owner-only: no shared read even with a PROFILE share', async () => {
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'PLAN_PREGNANCY' }).expect(201);
      await share(['PROFILE']);
      await http().get(`/health/profile/shared/${owner.id}/goals`).set(bearer(other.token)).expect(404);
    });
  });

  describe('scopes (§5.1)', () => {
    it('shares each section only under its own scope', async () => {
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Ibuprofen', category: 'DRUG', assertion: 'REACTION_REPORTED' }).expect(201);
      await http().post(me('family-history')).set(bearer(owner.token)).send({ relative: 'MOTHER', conditionText: 'Hypothyroidism', onsetAgeYears: 40 }).expect(201);
      await http().put(me('lifestyle')).set(bearer(owner.token)).send({ smokingStatus: 'NEVER', typicalSleepHours: 7.5 }).expect(200);

      await share(['PROFILE']);
      for (const section of ['allergies', 'family-history', 'lifestyle']) {
        await http().get(`/health/profile/shared/${owner.id}/${section}`).set(bearer(other.token)).expect(404);
      }

      await share(['ALLERGIES']);
      const allergies = await http().get(`/health/profile/shared/${owner.id}/allergies`).set(bearer(other.token)).expect(200);
      expect(allergies.body.items).toHaveLength(1);
      await http().get(`/health/profile/shared/${owner.id}/family-history`).set(bearer(other.token)).expect(404);

      await share(['LIFESTYLE']);
      const lifestyle = await http().get(`/health/profile/shared/${owner.id}/lifestyle`).set(bearer(other.token)).expect(200);
      expect(lifestyle.body.item).toMatchObject({ smokingStatus: 'NEVER', typicalSleepHours: 7.5 });
      // Shares are read-only.
      await http().put(me('lifestyle')).set(bearer(other.token)).send({ smokingStatus: 'CURRENT' }).expect(200);
      expect((await prisma.lifestyleProfile.findUniqueOrThrow({ where: { userId: owner.id } })).smokingStatus).toBe('NEVER');
    });

    it('requires exactly its own scope for every shared section, and never shares goals', async () => {
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', endedOn: unknown }).expect(201);
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'CONDOM', startedOn: unknown, isCurrent: true }).expect(201);
      await http().put(me('reproductive-history')).set(bearer(owner.token)).send({ menarcheAgeYears: 12 }).expect(200);
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Penicillin', category: 'DRUG', assertion: 'SUSPECTED' }).expect(201);
      await http().post(me('family-history')).set(bearer(owner.token)).send({ relative: 'FATHER', conditionText: 'Hypertension' }).expect(201);
      await http().put(me('lifestyle')).set(bearer(owner.token)).send({ smokingStatus: 'NEVER' }).expect(200);
      const goal = (await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'STAY_ACTIVE' }).expect(201)).body;
      await http().put(me('sections/medical-history/assertion')).set(bearer(owner.token)).send({ kind: 'PREFER_NOT_TO_SAY' }).expect(200);

      const allScopes = Object.keys(PERMISSION_SCOPES);
      // Every scope a section needs; each one missing alone is refused (plan §5.1, amendment 3).
      const cases: [path: string, scopes: string[]][] = [
        ['pregnancies', ['PREGNANCY']],
        ['contraception', ['REPRODUCTIVE_HEALTH']],
        ['reproductive-history', ['REPRODUCTIVE_HEALTH']],
        ['allergies', ['ALLERGIES']],
        ['family-history', ['FAMILY_HISTORY']],
        ['lifestyle', ['LIFESTYLE']],
        ['sections/medical-history/assertion', ['CONDITIONS', 'HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']],
      ];
      for (const [path, scopes] of cases) {
        for (const missing of scopes) {
          await share(allScopes.filter((s) => s !== missing));
          await http().get(`/health/profile/shared/${owner.id}/${path}`).set(bearer(other.token)).expect(404);
        }
        await share(scopes);
        await http().get(`/health/profile/shared/${owner.id}/${path}`).set(bearer(other.token)).expect(200);
      }

      await share(allScopes);
      await http().get(`/health/profile/shared/${owner.id}/goals`).set(bearer(other.token)).expect(404);
      await http().get(`/health/profile/shared/${owner.id}/goals/${goal.id}`).set(bearer(other.token)).expect(404);
    });

    it('exposes information class, source and channel on every section response (FND-047)', async () => {
      const expected = { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', inputChannel: 'FORM' };
      await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', endedOn: unknown }).expect(201);
      await http().post(me('contraception')).set(bearer(owner.token)).send({ method: 'CONDOM', startedOn: unknown, isCurrent: true }).expect(201);
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Latex', category: 'LATEX', assertion: 'SUSPECTED' }).expect(201);
      await http().post(me('family-history')).set(bearer(owner.token)).send({ relative: 'SISTER', conditionText: 'Endometriosis' }).expect(201);
      await http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'TRACK_SYMPTOMS' }).expect(201);
      await http().put(me('reproductive-history')).set(bearer(owner.token)).send({ menarcheAgeYears: 13 }).expect(200);
      await http().put(me('lifestyle')).set(bearer(owner.token)).send({ activityLevel: 'MODERATE' }).expect(200);
      await http().put(me('sections/medical-history/assertion')).set(bearer(owner.token)).send({ kind: 'PREFER_NOT_TO_SAY' }).expect(200);

      for (const section of ['pregnancies', 'contraception', 'allergies', 'family-history', 'goals']) {
        const list = (await http().get(me(section)).set(bearer(owner.token)).expect(200)).body;
        expect(list.items).toHaveLength(1);
        expect(list.items[0].provenance).toMatchObject(expected);
        const one = (await http().get(me(`${section}/${list.items[0].id}`)).set(bearer(owner.token)).expect(200)).body;
        expect(one.provenance).toMatchObject(expected);
      }
      for (const section of ['reproductive-history', 'lifestyle']) {
        expect((await http().get(me(section)).set(bearer(owner.token)).expect(200)).body.item.provenance).toMatchObject(expected);
      }
      const assertion = (await http().get(me('sections/medical-history/assertion')).set(bearer(owner.token)).expect(200)).body.assertion;
      expect(assertion.provenance).toMatchObject(expected);
    });

    it('keeps one active goal per catalogue key and per custom text under a race', async () => {
      const keyed = await Promise.all([0, 1].map(() => http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'MEDICATION_ROUTINE' })));
      expect(keyed.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      const custom = await Promise.all(['Swim weekly', '  swim WEEKLY'].map((customText) => http().post(me('goals')).set(bearer(owner.token)).send({ goalKey: 'OTHER', customText })));
      expect(custom.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      expect(await prisma.healthGoal.count({ where: { userId: owner.id, status: 'ACTIVE' } })).toBe(2);
    });

    it('validates optional sections without requiring anything', async () => {
      await http().put(me('lifestyle')).set(bearer(owner.token)).send({ typicalSleepHours: 7.25 }).expect(400);
      await http().put(me('reproductive-history')).set(bearer(owner.token)).send({ menarcheAgeYears: 12, menarcheOn: { value: '2006', precision: 'YEAR' } }).expect(400);
      await http().put(me('reproductive-history')).set(bearer(owner.token)).send({ menarcheAgeYears: 12 }).expect(200);
      await http().post(me('family-history')).set(bearer(owner.token)).send({ relative: 'OTHER', conditionText: 'Diabetes' }).expect(400);
    });
  });

  describe('validation limits (plan amendment 4)', () => {
    const INT4_MAX = 2_147_483_647;
    const asPatient = (reasonCode: 'USER_EDIT' | 'ASSESSMENT_RECORDED' = 'USER_EDIT') => ({ actorKind: 'PATIENT' as const, actorId: owner.id, workflow: 'PATIENT_API' as const, reasonCode, note: null });

    it('bounds gestation weeks and onset age only technically, with no clinical upper limit', async () => {
      for (const weeks of [1, 46, 60]) {
        const body = (await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', gestationWeeksAtEnd: weeks }).expect(201)).body;
        expect(body.gestationWeeksAtEnd).toBe(weeks);
      }
      for (const weeks of [0, -1, 1.5, INT4_MAX + 1]) {
        await http().post(me('pregnancies')).set(bearer(owner.token)).send({ status: 'ENDED', gestationWeeksAtEnd: weeks }).expect(400);
      }
      expect((await prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', gestationWeeksAtEnd: 100, ...patient } })).gestationWeeksAtEnd).toBe(100);
      await expectDbError(prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', gestationWeeksAtEnd: 0, ...patient } }), /Pregnancy_weeks/);

      for (const age of [0, 121, 150]) {
        const body = (await http().post(me('family-history')).set(bearer(owner.token)).send({ relative: 'MOTHER', conditionText: `Condition ${age}`, onsetAgeYears: age }).expect(201)).body;
        expect(body.onsetAgeYears).toBe(age);
      }
      for (const age of [-1, 2.5, INT4_MAX + 1]) {
        await http().post(me('family-history')).set(bearer(owner.token)).send({ relative: 'MOTHER', conditionText: 'x', onsetAgeYears: age }).expect(400);
      }
      expect((await prisma.familyHistoryEntry.create({ data: { userId: owner.id, relative: 'FATHER', conditionText: 'x', onsetAgeYears: 130, ...patient } })).onsetAgeYears).toBe(130);
      await expectDbError(
        prisma.familyHistoryEntry.create({ data: { userId: owner.id, relative: 'FATHER', conditionText: 'x', onsetAgeYears: -1, ...patient } }),
        /FamilyHistoryEntry_onset_age/,
      );
    });

    it('keeps sleep a duration within one day: 0–24 hours in half-hour steps', async () => {
      for (const hours of [0, 7.5, 24]) {
        expect((await http().put(me('lifestyle')).set(bearer(owner.token)).send({ typicalSleepHours: hours }).expect(200)).body.typicalSleepHours).toBe(hours);
      }
      for (const hours of [24.5, 25, -0.5, 7.25]) {
        await http().put(me('lifestyle')).set(bearer(owner.token)).send({ typicalSleepHours: hours }).expect(400);
      }
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, asPatient());
          await tx.lifestyleProfile.update({ where: { userId: owner.id }, data: { typicalSleepHours: 24.5 } });
        }),
        /LifestyleProfile_sleep/,
      );
    });

    it('accepts every text field at its exact limit and refuses one character more without truncating', async () => {
      const allergy = (await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Assessed', category: 'FOOD', assertion: 'SUSPECTED' }).expect(201)).body;
      type Field = { label: string; max: number; send: (value: string) => request.Test; read: (body: Record<string, unknown>) => unknown; stored: () => Promise<number> };
      const post = (path: string, body: Record<string, unknown>) => http().post(me(path)).set(bearer(owner.token)).send(body);
      const put = (path: string, body: Record<string, unknown>) => http().put(me(path)).set(bearer(owner.token)).send(body);
      const startsWithY = { startsWith: 'y' };
      const fields: Field[] = [
        { label: 'pregnancy outcomeDetail', max: 200, send: (v) => post('pregnancies', { status: 'ENDED', outcome: 'OTHER', outcomeDetail: v }), read: (b) => b.outcomeDetail, stored: () => prisma.pregnancy.count({ where: { userId: owner.id, outcomeDetail: startsWithY } }) },
        { label: 'contraception methodDetail', max: 200, send: (v) => post('contraception', { method: 'OTHER', methodDetail: v, startedOn: unknown, isCurrent: true }), read: (b) => b.methodDetail, stored: () => prisma.contraceptionPeriod.count({ where: { userId: owner.id, methodDetail: startsWithY } }) },
        { label: 'allergy substance', max: 200, send: (v) => post('allergies', { substance: v, category: 'FOOD', assertion: 'SUSPECTED' }), read: (b) => b.substance, stored: () => prisma.allergy.count({ where: { userId: owner.id, substance: startsWithY } }) },
        { label: 'allergy reaction', max: 500, send: (v) => post('allergies', { substance: `Reaction ${v.length}`, category: 'FOOD', assertion: 'REACTION_REPORTED', reaction: v }), read: (b) => b.reaction, stored: () => prisma.allergy.count({ where: { userId: owner.id, reaction: startsWithY } }) },
        { label: 'allergy assessment note', max: 500, send: (v) => post(`allergies/${allergy.id}/assessment`, { assessment: 'CONFIRMED', assessedOn: day(v.startsWith('y') ? '2024-02-02' : '2024-01-01'), note: v }), read: (b) => b.assessmentNote, stored: () => prisma.allergy.count({ where: { userId: owner.id, assessmentNote: startsWithY } }) },
        { label: 'family-history conditionText', max: 200, send: (v) => post('family-history', { relative: 'MOTHER', conditionText: v }), read: (b) => b.conditionText, stored: () => prisma.familyHistoryEntry.count({ where: { userId: owner.id, conditionText: startsWithY } }) },
        { label: 'family-history relativeDetail', max: 100, send: (v) => post('family-history', { relative: 'OTHER', relativeDetail: v, conditionText: 'x' }), read: (b) => b.relativeDetail, stored: () => prisma.familyHistoryEntry.count({ where: { userId: owner.id, relativeDetail: startsWithY } }) },
        { label: 'family-history notes', max: 500, send: (v) => post('family-history', { relative: 'MOTHER', conditionText: 'x', notes: v }), read: (b) => b.notes, stored: () => prisma.familyHistoryEntry.count({ where: { userId: owner.id, notes: startsWithY } }) },
        { label: 'lifestyle dietDetail', max: 200, send: (v) => put('lifestyle', { dietDetail: v }), read: (b) => b.dietDetail, stored: () => prisma.lifestyleProfile.count({ where: { userId: owner.id, dietDetail: startsWithY } }) },
        { label: 'lifestyle occupationNote', max: 300, send: (v) => put('lifestyle', { occupationNote: v }), read: (b) => b.occupationNote, stored: () => prisma.lifestyleProfile.count({ where: { userId: owner.id, occupationNote: startsWithY } }) },
        { label: 'goal customText', max: 200, send: (v) => post('goals', { goalKey: 'OTHER', customText: v }), read: (b) => b.customText, stored: () => prisma.healthGoal.count({ where: { userId: owner.id, customText: startsWithY } }) },
      ];
      for (const field of fields) {
        const atLimit = await field.send('x'.repeat(field.max));
        expect([200, 201], field.label).toContain(atLimit.status);
        expect(field.read(atLimit.body), field.label).toBe('x'.repeat(field.max));

        const over = await field.send('y'.repeat(field.max + 1));
        expect(over.status, field.label).toBe(400);
        expect(await field.stored(), `${field.label} stored nothing`).toBe(0);
      }
    });

    it('refuses over-length text at the database as well, including fields the API does not write', async () => {
      const long = (n: number) => 'z'.repeat(n);
      await expectDbError(prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', outcome: 'OTHER', outcomeBasis: 'STATED', outcomeDetail: long(201), ...patient } }), /Pregnancy_other_detail_length/);
      await expectDbError(prisma.contraceptionPeriod.create({ data: { userId: owner.id, method: 'OTHER', methodDetail: long(201), startedPrecision: 'UNKNOWN', isCurrent: true, ...patient } }), /ContraceptionPeriod_detail_length/);
      await expectDbError(prisma.allergy.create({ data: { userId: owner.id, substance: long(201), category: 'FOOD', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', ...patient } }), /Allergy_substance/);
      await expectDbError(prisma.allergy.create({ data: { userId: owner.id, substance: 'a', category: 'FOOD', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', reaction: long(501), ...patient } }), /Allergy_text_lengths/);
      await expectDbError(prisma.allergy.create({ data: { userId: owner.id, substance: 'b', category: 'FOOD', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', code: long(65), ...patient } }), /Allergy_text_lengths/);
      const allergy = await prisma.allergy.create({ data: { userId: owner.id, substance: 'c', category: 'FOOD', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', ...patient } });
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, asPatient('ASSESSMENT_RECORDED'));
          await tx.allergy.update({ where: { id: allergy.id }, data: { assessment: 'CONFIRMED', assessedPrecision: 'UNKNOWN', assessmentReportedBy: 'PATIENT', assessmentNote: long(501) } });
        }),
        /Allergy_text_lengths/,
      );
      await expectDbError(prisma.familyHistoryEntry.create({ data: { userId: owner.id, relative: 'MOTHER', conditionText: long(201), ...patient } }), /FamilyHistoryEntry_condition/);
      for (const data of [{ relative: 'OTHER' as const, relativeDetail: long(101) }, { relative: 'OTHER' as const, relativeDetail: '' }, { relative: 'MOTHER' as const, notes: long(501) }, { relative: 'MOTHER' as const, conditionCode: long(65) }]) {
        await expectDbError(prisma.familyHistoryEntry.create({ data: { userId: owner.id, conditionText: 'x', ...data, ...patient } }), /FamilyHistoryEntry_text_lengths/);
      }
      for (const data of [{ dietDetail: long(201) }, { occupationNote: long(301) }]) {
        await expectDbError(prisma.lifestyleProfile.create({ data: { userId: owner.id, ...data, ...patient } }), /LifestyleProfile_text_lengths/);
      }
      await expectDbError(prisma.healthGoal.create({ data: { userId: owner.id, goalKey: 'OTHER', customText: long(201), status: 'ACTIVE', ...patient } }), /HealthGoal_custom_text_length/);
    });
  });

  describe('section assertions (§3.8)', () => {
    it('follows the applicability matrix, supersedes on contradicting entries and never infers a negative', async () => {
      await http().put(me('sections/lifestyle/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(400);
      await http().put(me('sections/lifestyle/assertion')).set(bearer(owner.token)).send({ kind: 'PREFER_NOT_TO_SAY' }).expect(200);

      const noneKnown = await http().put(me('sections/allergies/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);
      expect(noneKnown.body.assertion).toMatchObject({ kind: 'NONE_KNOWN', reportedBy: 'PATIENT' });

      // A refuted or resolved allergy doesn't contradict "no known current allergies".
      await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Aspirin', category: 'DRUG', assertion: 'SUSPECTED', clinicalStatus: 'RESOLVED' }).expect(201);
      expect((await http().get(me('sections/allergies/assertion')).set(bearer(owner.token)).expect(200)).body.assertion).toMatchObject({ kind: 'NONE_KNOWN' });

      // An active allergy does, in the same transaction.
      const active = (await http().post(me('allergies')).set(bearer(owner.token)).send({ substance: 'Sulfa', category: 'DRUG', assertion: 'REACTION_REPORTED' }).expect(201)).body;
      expect((await http().get(me('sections/allergies/assertion')).set(bearer(owner.token)).expect(200)).body.assertion).toBeNull();
      const superseded = await prisma.profileSectionAssertion.findFirstOrThrow({ where: { userId: owner.id, section: 'ALLERGIES' } });
      expect(superseded).toMatchObject({ supersededReason: 'ENTRY_ADDED' });

      // Contradiction refused; removing entries never recreates "none known".
      await http().put(me('sections/allergies/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(409);
      await http().delete(me(`allergies/${active.id}`)).set(bearer(owner.token)).expect(200);
      expect((await http().get(me('sections/allergies/assertion')).set(bearer(owner.token)).expect(200)).body.assertion).toBeNull();

      // Replacement and withdrawal keep the history.
      await http().put(me('sections/family-history/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);
      await http().put(me('sections/family-history/assertion')).set(bearer(owner.token)).send({ kind: 'PREFER_NOT_TO_SAY' }).expect(200);
      await http().delete(me('sections/family-history/assertion')).set(bearer(owner.token)).expect(200);
      const history = await prisma.profileSectionAssertion.findMany({ where: { userId: owner.id, section: 'FAMILY_HISTORY' }, orderBy: { assertedAt: 'asc' } });
      expect(history.map((row) => row.supersededReason)).toEqual(['REPLACED', 'WITHDRAWN']);
    });

    it('lets medical-history entries from the shared modules supersede, and keeps assertions append-only', async () => {
      await http().put(me('sections/medical-history/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);
      await http().post('/health/conditions').set(bearer(owner.token)).send({ name: 'Asthma', status: 'INACTIVE' }).expect(201);
      expect((await http().get(me('sections/medical-history/assertion')).set(bearer(owner.token)).expect(200)).body.assertion).toBeNull();

      const [row] = await prisma.profileSectionAssertion.findMany({ where: { userId: owner.id, section: 'MEDICAL_HISTORY' } });
      await expectDbError(prisma.profileSectionAssertion.update({ where: { id: row.id }, data: { kind: 'PREFER_NOT_TO_SAY' } }), /append-only/);
      await expectDbError(prisma.profileSectionAssertion.delete({ where: { id: row.id } }), /append-only/);
      await expectDbError(
        prisma.profileSectionAssertion.create({ data: { userId: owner.id, section: 'LIFESTYLE', kind: 'NONE_KNOWN', ...patient } }),
        /ProfileSectionAssertion_applicability/,
      );

      // Defence in depth: with the guard bypassed, the index still allows one active assertion per section.
      await prisma.$executeRawUnsafe(`ALTER TABLE "ProfileSectionAssertion" DISABLE TRIGGER "ProfileSectionAssertion_guard"`);
      try {
        await prisma.profileSectionAssertion.create({ data: { userId: owner.id, section: 'FAMILY_HISTORY', kind: 'NONE_KNOWN', ...patient } });
        await expectDbError(
          prisma.profileSectionAssertion.create({ data: { userId: owner.id, section: 'FAMILY_HISTORY', kind: 'PREFER_NOT_TO_SAY', ...patient } }),
          /ProfileSectionAssertion_one_active/,
        );
      } finally {
        await prisma.$executeRawUnsafe(`ALTER TABLE "ProfileSectionAssertion" ENABLE TRIGGER "ProfileSectionAssertion_guard"`);
      }
    });

    it('never restores an assertion when a single section is deleted, and deletes only her own row', async () => {
      for (const [section, body] of [['lifestyle', { smokingStatus: 'NEVER' }], ['reproductive-history', { menarcheAgeYears: 13 }]] as const) {
        await http().put(me(`sections/${section}/assertion`)).set(bearer(owner.token)).send({ kind: 'PREFER_NOT_TO_SAY' }).expect(200);
        await http().put(me(section)).set(bearer(owner.token)).send(body).expect(200);
        expect((await http().get(me(`sections/${section}/assertion`)).set(bearer(owner.token)).expect(200)).body.assertion).toBeNull();

        await http().put(me(section)).set(bearer(other.token)).send(body).expect(200);
        await http().delete(me(section)).set(bearer(owner.token)).expect(200);
        const after = (await http().get(me(section)).set(bearer(owner.token)).expect(200)).body;
        expect(after).toMatchObject({ item: null, assertion: null });
        expect((await http().get(me(section)).set(bearer(other.token)).expect(200)).body.item).not.toBeNull();
      }
    });

    it('shows the medical-history assertion only to a reader who can also read every entry that supersedes it (amendment 3)', async () => {
      await http().put(me('sections/medical-history/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);
      const assertionPath = `/health/profile/shared/${owner.id}/sections/medical-history/assertion`;

      // CONDITIONS alone (the stage B scope) no longer sees the assertion, so nothing can be inferred from it.
      await share(['CONDITIONS']);
      await http().get(assertionPath).set(bearer(other.token)).expect(404);

      await share(['CONDITIONS', 'HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
      expect((await http().get(assertionPath).set(bearer(other.token)).expect(200)).body.assertion).toMatchObject({ kind: 'NONE_KNOWN' });
      const event = (await http().post('/health/events').set(bearer(owner.token)).send({ type: 'PROCEDURE', title: 'Procedure', occurredAt: '2020-01-01T00:00:00.000Z' }).expect(201)).body;
      expect((await http().get(assertionPath).set(bearer(other.token)).expect(200)).body.assertion).toBeNull();
      // The entry that superseded it is readable by the same reader: no hidden entry is revealed.
      await http().get(`/health/events/${event.id}`).set(bearer(other.token)).expect(200);
    });

    it('returns the persisted assertion with its full provenance on PUT, identical to GET', async () => {
      const expected = (row: { kind: string; assertedAt: Date }) => ({
        section: 'ALLERGIES',
        assertion: {
          kind: row.kind,
          assertedAt: row.assertedAt.toISOString(),
          reportedBy: 'PATIENT',
          source: 'USER_ENTERED',
          verification: 'UNVERIFIED',
          inputChannel: 'FORM',
          provenance: { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
        },
      });
      const active = () => prisma.profileSectionAssertion.findFirstOrThrow({ where: { userId: owner.id, section: 'ALLERGIES', supersededAt: null } });

      const put = (await http().put(me('sections/allergies/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200)).body;
      const row = await active();
      expect(row).toMatchObject({ kind: 'NONE_KNOWN', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });
      expect(put).toEqual(expected(row));
      expect((await http().get(me('sections/allergies/assertion')).set(bearer(owner.token)).expect(200)).body).toEqual(put);

      const replaced = (await http().put(me('sections/allergies/assertion')).set(bearer(owner.token)).send({ kind: 'PREFER_NOT_TO_SAY' }).expect(200)).body;
      const replacement = await active();
      expect(replacement.id).not.toBe(row.id);
      expect(replaced).toEqual(expected(replacement));
      expect((await http().get(me('sections/allergies/assertion')).set(bearer(owner.token)).expect(200)).body).toEqual(replaced);
    });

    it('is read under the section scope by a clinician', async () => {
      await http().put(me('sections/allergies/assertion')).set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);
      await share(['PROFILE']);
      await http().get(`/health/profile/shared/${owner.id}/sections/allergies/assertion`).set(bearer(other.token)).expect(404);
      await share(['ALLERGIES']);
      const read = await http().get(`/health/profile/shared/${owner.id}/sections/allergies/assertion`).set(bearer(other.token)).expect(200);
      expect(read.body.assertion).toMatchObject({ kind: 'NONE_KNOWN' });
    });
  });
});
