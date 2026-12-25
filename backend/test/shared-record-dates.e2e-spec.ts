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
 * M1.5 stage C: partial dates on the shared condition and event records
 * (HDF-028, plan §3.1, §4), hospital admissions, gynaecological/obstetric
 * categories with AND scopes (D4, §5.1), the timeline (§4.4), the profile
 * overview, medical history and completeness (IDN-001, IDN-003, IDN-004,
 * IDN-005, IDN-006, IDN-008, IDN-018, HDF-015).
 */
describe('Shared record dates, overview and completeness (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const asOwner = () => bearer(owner.token);
  const month = (value: string) => ({ value, precision: 'MONTH' });
  const year = (value: string) => ({ value, precision: 'YEAR' });
  const day = (value: string) => ({ value, precision: 'DAY' });
  const unknown = { value: null, precision: 'UNKNOWN' };
  const event = (body: Record<string, unknown>) => http().post('/health/events').set(asOwner()).send({ type: 'PROCEDURE', title: 'Procedure', ...body });
  const condition = (body: Record<string, unknown>) => http().post('/health/conditions').set(asOwner()).send({ name: 'Condition', ...body });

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
        purposeDescription: 'E2E stage C scope check', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(),
      },
    });
  }

  async function setPreferenceZone(userId: string, timeZone: string) {
    await prisma.userPreferences.upsert({ where: { userId }, update: { timeZone }, create: { userId, timeZone, language: 'en' } });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.sharePermission.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.healthEvent.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.medicalCondition.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.medication.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.allergy.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.lifestyleProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.familyHistoryEntry.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.$executeRawUnsafe(`ALTER TABLE "ProfileSectionAssertion" DISABLE TRIGGER "ProfileSectionAssertion_guard"`);
    await prisma.profileSectionAssertion.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.$executeRawUnsafe(`ALTER TABLE "ProfileSectionAssertion" ENABLE TRIGGER "ProfileSectionAssertion_guard"`);
    await prisma.userPreferences.deleteMany({ where: { userId: { in: userIds } } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('partial dates on events and conditions (HDF-028, §4)', () => {
    it('stores each precision in its own columns and never serialises more precisely than supplied', async () => {
      const byMonth = (await event({ occurredOn: month('2015-03') }).expect(201)).body;
      expect(byMonth).toMatchObject({ occurredAt: null, occurredOn: { value: '2015-03', precision: 'MONTH' } });
      expect(JSON.stringify(byMonth)).not.toMatch(/2015-03-01|occurredPrecision|occurredTimeZone/);
      const stored = await prisma.healthEvent.findUniqueOrThrow({ where: { id: byMonth.id } });
      expect(stored).toMatchObject({ occurredAt: null, occurredPrecision: 'MONTH', occurredTimeZone: null, occurredTimeZoneSource: null });
      expect(stored.occurredOn!.toISOString()).toBe('2015-03-01T00:00:00.000Z');

      expect((await event({ occurredOn: year('2010') }).expect(201)).body.occurredOn).toEqual({ value: '2010', precision: 'YEAR' });
      expect((await event({ occurredOn: day('2016-07-04') }).expect(201)).body.occurredOn).toEqual({ value: '2016-07-04', precision: 'DAY' });
      expect((await event({ occurredOn: unknown }).expect(201)).body).toMatchObject({ occurredAt: null, occurredOn: { value: null, precision: 'UNKNOWN' } });

      const diagnosed = (await condition({ diagnosedOn: year('2012'), resolvedOn: month('2014-06') }).expect(201)).body;
      expect(diagnosed).toMatchObject({ diagnosedAt: null, diagnosedOn: { value: '2012', precision: 'YEAR' }, resolvedOn: { value: '2014-06', precision: 'MONTH' } });
      expect((await condition({}).expect(201)).body).toMatchObject({ diagnosedOn: null, resolvedOn: null });
    });

    it('captures instants with the request zone, else her preference at capture time, else NOT_CAPTURED, and never reinterprets them', async () => {
      const none = (await event({ occurredAt: '2026-03-14T03:30:00.000Z' }).expect(201)).body;
      expect(none.occurredOn).toEqual({ value: '2026-03-14T03:30:00.000Z', precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' });

      await setPreferenceZone(owner.id, 'Asia/Kolkata');
      const preference = (await event({ occurredAt: '2026-03-14T03:30:00.000Z' }).expect(201)).body;
      expect(preference.occurredOn).toMatchObject({ timeZone: 'Asia/Kolkata', timeZoneSource: 'PREFERENCE' });

      const requested = (await event({ occurredOn: { value: '2026-03-14T09:00:00+05:30', precision: 'DATETIME', timeZone: 'Asia/Kolkata' } }).expect(201)).body;
      expect(requested.occurredOn).toEqual({ value: '2026-03-14T03:30:00.000Z', precision: 'DATETIME', timeZone: 'Asia/Kolkata', timeZoneSource: 'REQUEST' });
      expect(requested.occurredAt).toBe('2026-03-14T03:30:00.000Z');

      // The legacy instant fields take the request zone at the top level.
      const legacyRequest = (await event({ occurredAt: '2026-03-14T09:00:00+05:30', timeZone: 'Asia/Kolkata' }).expect(201)).body;
      expect(legacyRequest.occurredOn).toEqual({ value: '2026-03-14T03:30:00.000Z', precision: 'DATETIME', timeZone: 'Asia/Kolkata', timeZoneSource: 'REQUEST' });
      const legacyCondition = (await condition({ diagnosedAt: '2020-01-01T09:00:00+01:00', timeZone: 'Europe/Paris' }).expect(201)).body;
      expect(legacyCondition.diagnosedOn).toEqual({ value: '2020-01-01T08:00:00.000Z', precision: 'DATETIME', timeZone: 'Europe/Paris', timeZoneSource: 'REQUEST' });
      await event({ occurredAt: '2026-03-14T09:00:00Z', timeZone: 'Asia/Kolkata' }).expect(400);

      // DST: the skipped and repeated hours in New York keep their exact instants.
      const skipped = (await event({ occurredOn: { value: '2026-03-08T03:30:00-04:00', precision: 'DATETIME', timeZone: 'America/New_York' } }).expect(201)).body;
      expect(skipped.occurredOn.value).toBe('2026-03-08T07:30:00.000Z');
      const firstPass = (await event({ occurredOn: { value: '2026-11-01T01:30:00-04:00', precision: 'DATETIME', timeZone: 'America/New_York' } }).expect(201)).body;
      const secondPass = (await event({ occurredOn: { value: '2026-11-01T01:30:00-05:00', precision: 'DATETIME', timeZone: 'America/New_York' } }).expect(201)).body;
      expect([firstPass.occurredOn.value, secondPass.occurredOn.value]).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z']);

      // Changing her preference later changes nothing already recorded.
      await setPreferenceZone(owner.id, 'Europe/London');
      for (const recorded of [none, preference, requested]) {
        const again = (await http().get(`/health/events/${recorded.id}`).set(asOwner()).expect(200)).body;
        expect(again.occurredOn).toEqual(recorded.occurredOn);
      }
    });

    it('refuses invalid capture context with 400 and writes nothing', async () => {
      const before = await prisma.healthEvent.count({ where: { userId: owner.id } });
      for (const body of [
        { occurredAt: '2026-03-14T09:00:00' },
        { occurredAt: '2026-03-14' },
        { occurredOn: { value: '2026-03-14T09:00:00Z', precision: 'DATETIME', timeZone: 'Mars/Olympus' } },
        { occurredOn: { value: '2026-03-14T09:00:00Z', precision: 'DATETIME', timeZone: 'Asia/Kolkata' } },
        { occurredOn: { value: '2015-03-01', precision: 'MONTH' } },
        { occurredOn: month('2015-03'), occurredAt: '2015-03-01T00:00:00Z' },
        {},
      ]) {
        await event(body).expect(400);
      }
      await condition({ diagnosedAt: '2026-03-14T09:00:00' }).expect(400);
      expect(await prisma.healthEvent.count({ where: { userId: owner.id } })).toBe(before);
    });

    it('keeps the capture zone immutable for the same instant; a corrected instant is a new capture', async () => {
      await setPreferenceZone(owner.id, 'Asia/Kolkata');
      const recorded = (await event({ occurredAt: '2026-03-14T03:30:00.000Z' }).expect(201)).body;
      await http().patch(`/health/events/${recorded.id}`).set(asOwner())
        .send({ occurredOn: { value: '2026-03-14T03:30:00Z', precision: 'DATETIME', timeZone: 'UTC' } }).expect(409);

      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.healthEvent.update({ where: { id: recorded.id }, data: { occurredTimeZone: 'Europe/London' } });
        }),
        /The capture time zone of a recorded instant is immutable/,
      );

      // A writer that changes only the instant gets NOT_CAPTURED, never the old zone.
      await prisma.$transaction(async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
        await tx.healthEvent.update({ where: { id: recorded.id }, data: { occurredAt: new Date('2026-03-15T03:30:00.000Z') } });
      });
      expect(await prisma.healthEvent.findUniqueOrThrow({ where: { id: recorded.id } })).toMatchObject({ occurredTimeZone: null, occurredTimeZoneSource: 'NOT_CAPTURED' });

      // A direct write of only the legacy column is a DATETIME with NOT_CAPTURED, as legacy rows are.
      const legacy = await prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'Legacy', occurredAt: new Date('2020-01-01T00:00:00Z'), ...patient } });
      expect(legacy).toMatchObject({ occurredPrecision: 'DATETIME', occurredTimeZone: null, occurredTimeZoneSource: 'NOT_CAPTURED' });
    });

    it('refuses a calendar value not aligned to its precision at the database (MONTH and YEAR, plan §4.1)', async () => {
      const base = { userId: owner.id, name: 'Direct', ...patient };
      await expectDbError(
        prisma.medicalCondition.create({ data: { ...base, diagnosedOn: new Date('2020-03-01'), diagnosedPrecision: 'YEAR' } }),
        /MedicalCondition_diagnosed_date/,
      );
      await expectDbError(
        prisma.medicalCondition.create({ data: { ...base, resolvedOn: new Date('2020-01-02'), resolvedPrecision: 'YEAR' } }),
        /MedicalCondition_resolved_date/,
      );
      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', occurredOn: new Date('2020-02-01'), occurredPrecision: 'YEAR', ...patient } }),
        /HealthEvent_occurred_date/,
      );
      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', occurredOn: new Date('2020-02-15'), occurredPrecision: 'MONTH', ...patient } }),
        /HealthEvent_occurred_date/,
      );
      await expectDbError(
        prisma.pregnancy.create({ data: { userId: owner.id, status: 'ENDED', startedOn: new Date('2019-06-01'), startedPrecision: 'YEAR', ...patient } }),
        /Pregnancy_started_date/,
      );
      // Aligned values are accepted.
      await prisma.medicalCondition.create({ data: { ...base, diagnosedOn: new Date('2020-01-01'), diagnosedPrecision: 'YEAR' } });
      await prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', occurredOn: new Date('2020-02-01'), occurredPrecision: 'MONTH', ...patient } });
    });

    it('refuses only a certain reversal, in the API and at the database', async () => {
      await condition({ diagnosedOn: month('2020-05'), resolvedOn: month('2020-04') }).expect(400);
      await condition({ diagnosedOn: year('2020'), resolvedOn: month('2020-03') }).expect(201);
      await condition({ diagnosedOn: unknown, resolvedOn: month('2020-03') }).expect(201);

      const base = { userId: owner.id, name: 'Direct', ...patient };
      await expectDbError(
        prisma.medicalCondition.create({ data: { ...base, diagnosedOn: new Date('2020-05-01'), diagnosedPrecision: 'MONTH', resolvedOn: new Date('2020-04-01'), resolvedPrecision: 'MONTH' } }),
        /MedicalCondition_order/,
      );
      await expectDbError(
        prisma.medicalCondition.create({ data: { ...base, diagnosedOn: new Date('2020-05-02'), diagnosedPrecision: 'MONTH' } }),
        /MedicalCondition_diagnosed_date/,
      );
      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', occurredOn: new Date('2020-01-01'), occurredPrecision: 'DAY', occurredAt: new Date('2020-01-01T00:00:00Z'), ...patient } }),
        /HealthEvent_occurred_date/,
      );
      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', occurredPrecision: 'DATETIME', occurredAt: new Date('2020-01-01T00:00:00Z'), occurredTimeZone: 'Asia/Kolkata', occurredTimeZoneSource: 'NOT_CAPTURED', ...patient } }),
        /HealthEvent_occurred_date/,
      );
      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', occurredPrecision: 'UNKNOWN', ...patient, occurredOn: null } }).then(() => prisma.healthEvent.create({ data: { userId: owner.id, type: 'OTHER', title: 'x', ...patient } })),
        /HealthEvent_occurred_required/,
      );
    });
  });

  describe('hospital admissions, ends and categories (IDN-004, §3.1)', () => {
    it('allows an end only for admissions and treatments, never certainly before the start', async () => {
      const admission = (await event({ type: 'HOSPITAL_ADMISSION', title: 'Admission', occurredOn: day('2021-02-10'), endedOn: day('2021-02-14') }).expect(201)).body;
      expect(admission).toMatchObject({ type: 'HOSPITAL_ADMISSION', endedAt: null, endedOn: { value: '2021-02-14', precision: 'DAY' } });
      await event({ type: 'TREATMENT', occurredOn: month('2021-03'), endedOn: unknown }).expect(201);
      await event({ type: 'APPOINTMENT', occurredOn: day('2021-02-10'), endedOn: day('2021-02-11') }).expect(400);
      await event({ type: 'HOSPITAL_ADMISSION', occurredOn: day('2021-02-10'), endedOn: day('2021-02-09') }).expect(400);
      await http().patch(`/health/events/${admission.id}`).set(asOwner()).send({ type: 'APPOINTMENT' }).expect(400);

      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'APPOINTMENT', title: 'x', occurredOn: new Date('2021-02-10'), occurredPrecision: 'DAY', endedOn: new Date('2021-02-11'), endedPrecision: 'DAY', ...patient } }),
        /HealthEvent_end_types/,
      );
      await expectDbError(
        prisma.healthEvent.create({ data: { userId: owner.id, type: 'HOSPITAL_ADMISSION', title: 'x', occurredOn: new Date('2021-02-10'), occurredPrecision: 'DAY', endedOn: new Date('2021-02-08'), endedPrecision: 'DAY', ...patient } }),
        /HealthEvent_order/,
      );
    });

    it('requires HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH, from the stored category, for every read of a categorised event', async () => {
      const gynae = (await event({ title: 'Gynaecological procedure', category: 'GYNAECOLOGICAL', occurredOn: year('2019') }).expect(201)).body;
      const plain = (await event({ title: 'Other procedure', occurredOn: year('2019') }).expect(201)).body;
      await http().patch(`/health/events/${gynae.id}`).set(asOwner()).send({ title: 'Gynaecological procedure (edited)' }).expect(200);

      const read = (id: string) => http().get(`/health/events/${id}`).set(bearer(other.token));
      const history = (id: string) => http().get(`/health/records/events/${id}/revisions`).set(bearer(other.token));

      await share(['HEALTH_TIMELINE']);
      await read(plain.id).expect(200);
      const hidden = await read(gynae.id).expect(404);
      expect(hidden.body.message).toBe((await read('missing-event').expect(404)).body.message);
      await history(gynae.id).expect(404);

      await share(['REPRODUCTIVE_HEALTH']);
      await read(gynae.id).expect(404);
      await history(gynae.id).expect(404);

      await share(Object.keys(PERMISSION_SCOPES).filter((scope) => scope !== 'HEALTH_TIMELINE'));
      await read(gynae.id).expect(404);

      await share(['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
      expect((await read(gynae.id).expect(200)).body).toMatchObject({ category: 'GYNAECOLOGICAL' });
      expect((await history(gynae.id).expect(200)).body.revisions).toHaveLength(1);

      // Shares stay read-only.
      await http().patch(`/health/events/${gynae.id}`).set(bearer(other.token)).send({ category: null }).expect(404);
    });

    it('keeps the history of a once-categorised event behind both scopes after the category is removed (amendment 5)', async () => {
      const once = (await event({ title: 'Obstetric procedure', category: 'OBSTETRIC', occurredOn: year('2017') }).expect(201)).body;
      await http().patch(`/health/events/${once.id}`).set(asOwner()).send({ category: null, title: 'Procedure' }).expect(200);
      const never = (await event({ title: 'Other procedure', occurredOn: year('2017') }).expect(201)).body;
      await http().patch(`/health/events/${never.id}`).set(asOwner()).send({ title: 'Other procedure (edited)' }).expect(200);

      const history = (id: string, token = other.token) => http().get(`/health/records/events/${id}/revisions`).set(bearer(token));

      await share(['HEALTH_TIMELINE']);
      // The event itself follows its current category...
      expect((await http().get(`/health/events/${once.id}`).set(bearer(other.token)).expect(200)).body.category).toBeNull();
      // ...but its history held an obstetric state, so it stays hidden, indistinguishable from a missing record.
      const hidden = await history(once.id).expect(404);
      expect(hidden.body.message).toBe((await history('missing-event').expect(404)).body.message);
      expect(JSON.stringify(hidden.body)).not.toContain('Obstetric');
      await history(never.id).expect(200);

      await share(['REPRODUCTIVE_HEALTH']);
      await history(once.id).expect(404);

      await share(['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
      const revealed = (await history(once.id).expect(200)).body;
      expect(revealed.revisions).toHaveLength(1);
      expect(revealed.revisions[0].snapshot).toMatchObject({ category: 'OBSTETRIC', title: 'Obstetric procedure' });

      // Her own access is unchanged.
      await history(once.id, owner.token).expect(200);
    });

    it('counts a hospital admission as medical history: it supersedes NONE_KNOWN, which is then refused', async () => {
      await http().put('/health/profile/me/sections/medical-history/assertion').set(asOwner()).send({ kind: 'NONE_KNOWN' }).expect(200);
      await event({ type: 'HOSPITAL_ADMISSION', title: 'Admission', occurredOn: year('2018') }).expect(201);
      expect((await http().get('/health/profile/me/sections/medical-history/assertion').set(asOwner()).expect(200)).body.assertion).toBeNull();
      await http().put('/health/profile/me/sections/medical-history/assertion').set(asOwner()).send({ kind: 'NONE_KNOWN' }).expect(409);
    });
  });

  describe('timeline (§4.4)', () => {
    it('serves dated items by sort key with finer precision first, and UNKNOWN items only on the undated list', async () => {
      const monthItem = (await event({ title: 'Month', occurredOn: month('2020-03') }).expect(201)).body;
      const dayItem = (await event({ title: 'Day', occurredOn: day('2020-03-01') }).expect(201)).body;
      const undated = (await event({ title: 'Undated', occurredOn: unknown }).expect(201)).body;

      const page = (await http().get('/health/timeline').query({ types: 'HEALTH_EVENT' }).set(asOwner()).expect(200)).body;
      const ids = page.data.map((item: { provenance: { sourceId: string } }) => item.provenance.sourceId);
      expect(ids).toEqual([dayItem.id, monthItem.id]);
      expect(page.undatedCount).toBe(1);
      expect(page.data[1]).toMatchObject({ occurredAt: null, date: { value: '2020-03', precision: 'MONTH' }, datePrecision: 'MONTH', dateMatch: 'CERTAIN' });
      expect(JSON.stringify(page)).not.toContain('2020-03-01T00:00:00');

      const undatedList = (await http().get('/health/timeline/undated').set(asOwner()).expect(200)).body;
      expect(undatedList.data.map((item: { provenance: { sourceId: string } }) => item.provenance.sourceId)).toEqual([undated.id]);
      expect(undatedList.data[0]).toMatchObject({ occurredAt: null, date: { value: null, precision: 'UNKNOWN' }, datePrecision: 'UNKNOWN' });
    });

    it('matches a period through its widest range and marks precision-only matches POSSIBLE', async () => {
      const march = (await event({ title: 'March', occurredOn: month('2020-03') }).expect(201)).body;
      const instant = (await event({ title: 'Instant', occurredAt: '2020-03-15T12:00:00Z' }).expect(201)).body;
      const query = (from: string, to: string) =>
        http().get('/health/timeline').query({ types: 'HEALTH_EVENT', from, to }).set(asOwner()).expect(200).then((res) => res.body.data as Array<{ provenance: { sourceId: string }; dateMatch: string }>);

      const wide = await query('2020-02-15T00:00:00Z', '2020-04-15T00:00:00Z');
      expect(wide.find((item) => item.provenance.sourceId === march.id)?.dateMatch).toBe('CERTAIN');

      const partial = await query('2020-03-10T00:00:00Z', '2020-03-20T00:00:00Z');
      expect(partial.find((item) => item.provenance.sourceId === march.id)?.dateMatch).toBe('POSSIBLE');
      expect(partial.find((item) => item.provenance.sourceId === instant.id)?.dateMatch).toBe('CERTAIN');

      // Within the zone spread of 1 April: a POSSIBLE match; the instant is certainly outside.
      const edge = await query('2020-04-01T05:00:00Z', '2020-04-02T00:00:00Z');
      expect(edge.map((item) => item.provenance.sourceId)).toEqual([march.id]);
      expect(edge[0].dateMatch).toBe('POSSIBLE');
      expect(await query('2020-04-02T00:00:00Z', '2020-04-03T00:00:00Z')).toEqual([]);
    });

    it('does not change order, filters or serialisation when her preference zone changes', async () => {
      await setPreferenceZone(owner.id, 'Pacific/Kiritimati');
      await event({ title: 'A', occurredAt: '2020-03-31T23:30:00Z' }).expect(201);
      await event({ title: 'B', occurredOn: day('2020-03-31') }).expect(201);
      await event({ title: 'C', occurredOn: month('2020-03') }).expect(201);
      const read = () => http().get('/health/timeline').query({ types: 'HEALTH_EVENT', from: '2020-03-31T00:00:00Z', to: '2020-04-01T00:00:00Z' }).set(asOwner()).expect(200).then((res) => res.body.data);
      const before = await read();
      await setPreferenceZone(owner.id, 'America/New_York');
      expect(await read()).toEqual(before);
    });
  });

  describe('profile overview, medical history and completeness (IDN-001, 003, 005, 006, 008, 018; HDF-015)', () => {
    it('lists her canonical conditions with their literal status and filters by exact status only', async () => {
      const inactive = (await condition({ name: 'Migraine', status: 'INACTIVE' }).expect(201)).body;
      const resolved = (await condition({ name: 'Anaemia', status: 'RESOLVED', diagnosedOn: year('2015') }).expect(201)).body;
      const active = (await condition({ name: 'Asthma', status: 'ACTIVE', diagnosedOn: year('2018') }).expect(201)).body;

      const overview = (await http().get('/health/profile/me/overview').set(asOwner()).expect(200)).body;
      expect(overview.conditions.map((c: { id: string; status: string }) => [c.id, c.status])).toEqual([
        [active.id, 'ACTIVE'], [resolved.id, 'RESOLVED'], [inactive.id, 'INACTIVE'],
      ]);
      expect(JSON.stringify(overview)).not.toMatch(/"(current|past|history|group)"/i);
      expect(overview.conditions[0]).toMatchObject({ verification: 'UNVERIFIED', provenance: { informationClass: 'USER_REPORTED' } });

      const onlyInactive = (await http().get('/health/profile/me/overview').query({ status: 'INACTIVE' }).set(asOwner()).expect(200)).body;
      expect(onlyInactive.conditions.map((c: { id: string }) => c.id)).toEqual([inactive.id]);
      const onlyResolved = (await http().get('/health/profile/me/overview').query({ status: 'RESOLVED' }).set(asOwner()).expect(200)).body;
      expect(onlyResolved.conditions.map((c: { id: string }) => c.id)).toEqual([resolved.id]);
      await http().get('/health/profile/me/overview').query({ status: 'PAST' }).set(asOwner()).expect(400);

      // The same records the conditions API serves: no copy.
      const canonical = (await http().get('/health/conditions').set(asOwner()).expect(200)).body;
      expect(canonical.map((c: { id: string }) => c.id).sort()).toEqual(overview.conditions.map((c: { id: string }) => c.id).sort());
    });

    it('lists current and past medications with their literal status, and never exposes legacy profile data', async () => {
      const current = await prisma.medication.create({ data: { userId: owner.id, name: 'Levothyroxine', status: 'ACTIVE', ...patient } });
      const past = await prisma.medication.create({ data: { userId: owner.id, name: 'Iron', status: 'COMPLETED', ...patient } });
      const overview = (await http().get('/health/profile/me/overview').set(asOwner()).expect(200)).body;
      expect(overview.medications.map((m: { id: string; status: string }) => [m.id, m.status]).sort()).toEqual([[current.id, 'ACTIVE'], [past.id, 'COMPLETED']].sort());
      expect(JSON.stringify(overview)).not.toMatch(/"(reproductiveHistory|familyHistory|profileMetadata|dateOfBirthLegacy|timezone|preferredLanguage)"/);
    });

    it('shows medical history from conditions and procedure, treatment and admission events only', async () => {
      const asthma = (await condition({ name: 'Asthma', diagnosedOn: year('2018') }).expect(201)).body;
      const admission = (await event({ type: 'HOSPITAL_ADMISSION', title: 'Admission', occurredOn: month('2019-05'), endedOn: month('2019-05') }).expect(201)).body;
      const procedure = (await event({ type: 'PROCEDURE', title: 'Procedure', occurredOn: unknown }).expect(201)).body;
      await event({ type: 'APPOINTMENT', title: 'Check-up', occurredOn: day('2019-06-01') }).expect(201);
      await event({ type: 'DIAGNOSIS', title: 'Diagnosis', occurredOn: day('2019-06-01') }).expect(201);

      const history = (await http().get('/health/profile/me/medical-history').set(asOwner()).expect(200)).body;
      expect(history.conditions.map((c: { id: string }) => c.id)).toEqual([asthma.id]);
      expect(history.events.map((e: { id: string }) => e.id)).toEqual([admission.id, procedure.id]);
      expect(history.events[0]).toMatchObject({ occurredOn: { value: '2019-05', precision: 'MONTH' }, endedOn: { value: '2019-05', precision: 'MONTH' }, provenance: { informationClass: 'USER_REPORTED' }, edited: false });
      expect(history.assertion).toBeNull();
    });

    it('lists medical-history conditions with their literal status and filters by exact status only (plan §8.2)', async () => {
      const inactive = (await condition({ name: 'Migraine', status: 'INACTIVE', diagnosedOn: year('2012') }).expect(201)).body;
      const resolved = (await condition({ name: 'Anaemia', status: 'RESOLVED', diagnosedOn: year('2015') }).expect(201)).body;
      const managed = (await condition({ name: 'Hypothyroidism', status: 'MANAGED', diagnosedOn: year('2018') }).expect(201)).body;
      const admission = (await event({ type: 'HOSPITAL_ADMISSION', title: 'Admission', occurredOn: year('2016') }).expect(201)).body;
      const history = (status?: string) =>
        http().get('/health/profile/me/medical-history').query(status ? { status } : {}).set(asOwner());

      const all = (await history().expect(200)).body;
      expect(all.conditions.map((c: { id: string; status: string }) => [c.id, c.status])).toEqual([
        [managed.id, 'MANAGED'], [resolved.id, 'RESOLVED'], [inactive.id, 'INACTIVE'],
      ]);
      expect(all.appliedFilters).toEqual({ status: null });
      expect(JSON.stringify(all)).not.toMatch(/"(current|past|history|group)"/i);

      const onlyInactive = (await history('INACTIVE').expect(200)).body;
      expect(onlyInactive.conditions.map((c: { id: string }) => c.id)).toEqual([inactive.id]);
      expect(onlyInactive.appliedFilters).toEqual({ status: 'INACTIVE' });
      const onlyResolved = (await history('RESOLVED').expect(200)).body;
      expect(onlyResolved.conditions.map((c: { id: string }) => c.id)).toEqual([resolved.id]);
      // The status filter applies to conditions only; history events are unaffected.
      expect(onlyResolved.events.map((e: { id: string }) => e.id)).toEqual([admission.id]);
      await history('PAST').expect(400);
      await history('resolved').expect(400);
    });

    it('reports per-section state; optional sections are never missing; nothing is gated', async () => {
      const empty = (await http().get('/health/profile/me/completeness').set(asOwner()).expect(200)).body;
      expect(empty).toMatchObject({ completedFields: expect.any(Array), missingFields: expect.any(Array), guidanceOnly: true, summary: { complete: 0, total: 5 } });
      const state = (body: { sections: Array<{ section: string }> }, section: string) => body.sections.find((entry) => entry.section === section);
      expect(state(empty, 'FAMILY_HISTORY')).toMatchObject({ state: 'NOT_PROVIDED', optional: true, countsTowardCompleteness: false, complete: false });
      expect(state(empty, 'LIFESTYLE')).toMatchObject({ state: 'NOT_PROVIDED', optional: true, countsTowardCompleteness: false });
      expect(state(empty, 'ALLERGIES')).toMatchObject({ state: 'NOT_PROVIDED', optional: false, countsTowardCompleteness: true });

      // Low completeness never blocks a feature.
      await event({ occurredOn: unknown }).expect(201);

      await http().post('/health/profile/me/allergies').set(asOwner()).send({ substance: 'Latex', category: 'LATEX', assertion: 'SUSPECTED' }).expect(201);
      await http().put('/health/profile/me/sections/pregnancies/assertion').set(asOwner()).send({ kind: 'NONE_KNOWN' }).expect(200);
      await http().put('/health/profile/me/lifestyle').set(asOwner()).send({ smokingStatus: 'NEVER' }).expect(200);
      const later = (await http().get('/health/profile/me/completeness').set(asOwner()).expect(200)).body;
      expect(state(later, 'ALLERGIES')).toMatchObject({ state: 'ENTRIES', complete: true });
      expect(state(later, 'MEDICAL_HISTORY')).toMatchObject({ state: 'ENTRIES', complete: true });
      expect(state(later, 'PREGNANCIES')).toMatchObject({ state: 'ASSERTED', assertionKind: 'NONE_KNOWN', complete: true });
      expect(state(later, 'LIFESTYLE')).toMatchObject({ state: 'ENTRIES', countsTowardCompleteness: false });
      expect(later.summary).toEqual({ complete: 3, total: 5 });

      const overview = (await http().get('/health/profile/me/overview').set(asOwner()).expect(200)).body;
      expect(overview.completeness.summary).toEqual(later.summary);
    });

    it('serves overview, medical history and completeness only for her own account', async () => {
      await condition({ name: 'Private' }).expect(201);
      await share(Object.keys(PERMISSION_SCOPES));
      const theirs = (await http().get('/health/profile/me/overview').set(bearer(other.token)).expect(200)).body;
      expect(theirs.conditions).toEqual([]);
      expect((await http().get('/health/profile/me/medical-history').set(bearer(other.token)).expect(200)).body.conditions).toEqual([]);
    });
  });
});
