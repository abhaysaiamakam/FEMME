import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';

/**
 * M1.5 stage A (plan §3.2, §5, §6; IDN-002, IDN-087, HDF-015, FND-047):
 * identity through AccessControlService with provenance and revisions,
 * preferences (owner-only, validated, versioned), and unreviewed legacy data
 * (owner-only, immutable, never in history or shared views).
 */
describe('Health profile, preferences and legacy data (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    return { id: account.userId, token: (await login(app, account)).accessToken };
  }

  /** Simulates rows only the M1.5 migration can create (its guard refuses application inserts). */
  async function seedLegacyRow(userId: string, sourceColumn: string, json: string) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE "ProfileLegacyData" DISABLE TRIGGER "ProfileLegacyData_guard"`);
      await tx.$executeRawUnsafe(
        `INSERT INTO "ProfileLegacyData" ("id","userId","sourceColumn","originalJson","valueKind","contentSha256","hashScheme")
         VALUES ('pld_' || replace(gen_random_uuid()::text,'-',''), $1, $2::"ProfileLegacySource", $3::jsonb, jsonb_typeof($3::jsonb),
                 encode(sha256(convert_to($3::jsonb::text,'UTF8')),'hex'), 'sha256:pg-jsonb-text:v1')`,
        userId,
        sourceColumn,
        json,
      );
      await tx.$executeRawUnsafe(`ALTER TABLE "ProfileLegacyData" ENABLE TRIGGER "ProfileLegacyData_guard"`);
    });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.healthProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userPreferences.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.profileLegacyData.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: { in: userIds } } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('identity', () => {
    it('creates and reads her profile with server-set provenance and no legacy fields', async () => {
      const created = await http()
        .put('/health/profile/me')
        .set(bearer(owner.token))
        .send({ displayName: 'Ananya', dateOfBirth: '1994-07-21', countryCode: 'IN' })
        .expect(200);

      expect(created.body).toMatchObject({
        userId: owner.id,
        dateOfBirth: '1994-07-21',
        dateOfBirthReviewRequired: false,
        revision: 1,
        edited: false,
        provenance: { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', inputChannel: 'FORM' },
      });
      for (const legacy of ['timezone', 'preferredLanguage', 'reproductiveHistory', 'familyHistory', 'profileMetadata']) {
        expect(created.body).not.toHaveProperty(legacy);
      }

      const read = await http().get('/health/profile/me').set(bearer(owner.token)).expect(200);
      expect(read.body).toMatchObject({ id: created.body.id, displayName: 'Ananya' });

      const audit = await prisma.auditEvent.findMany({ where: { resourceId: created.body.id, action: { in: ['CREATE', 'UPDATE'] } } });
      expect(JSON.stringify(audit.map((row) => row.metadata))).not.toMatch(/Ananya|1994|IN"/);
    });

    it.each([
      ['a future date', { dateOfBirth: '2999-01-01' }],
      ['a datetime', { dateOfBirth: '1994-07-21T00:00:00.000Z' }],
      ['an impossible date', { dateOfBirth: '1994-02-30' }],
      ['timezone (moved to preferences)', { timezone: 'Asia/Kolkata' }],
      ['preferredLanguage (moved to preferences)', { preferredLanguage: 'en' }],
      ['provenance', { source: 'CLINICIAN_ENTERED' }],
      ['a legacy column', { reproductiveHistory: { x: 1 } }],
    ])('refuses %s', async (_label, body) => {
      await http().put('/health/profile/me').set(bearer(owner.token)).send(body).expect(400);
      expect(await prisma.healthProfile.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('records each edit as a revision, refuses stale writes, and shares history only under PROFILE', async () => {
      const created = (await http().put('/health/profile/me').set(bearer(owner.token)).send({ displayName: 'A' }).expect(200)).body;

      const edited = await http()
        .put('/health/profile/me')
        .set(bearer(owner.token))
        .send({ dateOfBirth: '1994-07-22', expectedRevision: 1, revisionReason: 'USER_CORRECTION' })
        .expect(200);
      expect(edited.body).toMatchObject({ revision: 2, edited: true, corrected: true, dateOfBirth: '1994-07-22' });

      await http().put('/health/profile/me').set(bearer(owner.token)).send({ displayName: 'B', expectedRevision: 1 }).expect(409);

      const history = await http().get(`/health/records/profile/${created.id}/revisions`).set(bearer(owner.token)).expect(200);
      expect(history.body.revisions).toHaveLength(1);
      // Frozen legacy columns never enter history.
      for (const legacy of ['dateOfBirth', 'timezone', 'preferredLanguage', 'reproductiveHistory', 'familyHistory', 'profileMetadata']) {
        expect(history.body.revisions[0].snapshot).not.toHaveProperty(legacy);
      }

      // Cross-user: no access without a share, and only with the PROFILE scope.
      await http().get(`/health/records/profile/${created.id}/revisions`).set(bearer(other.token)).expect(404);
      const share = await prisma.sharePermission.create({
        data: {
          ownerId: owner.id, recipientId: other.id, scopes: ['LIFESTYLE'], purposeKey: 'CLINICAL_CARE',
          purposeDescription: 'E2E profile scope check', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(),
        },
      });
      await http().get(`/health/records/profile/${created.id}/revisions`).set(bearer(other.token)).expect(404);
      await prisma.sharePermission.update({ where: { id: share.id }, data: { scopes: ['PROFILE'] } });
      await http().get(`/health/records/profile/${created.id}/revisions`).set(bearer(other.token)).expect(200);

      // Her own route never returns another user's profile.
      await http().get('/health/profile/me').set(bearer(other.token)).expect(404);
    });

    it('creates exactly one profile when two first writes race', async () => {
      const responses = await Promise.all(
        ['One', 'Two'].map((displayName) => http().put('/health/profile/me').set(bearer(owner.token)).send({ displayName })),
      );
      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      expect(await prisma.healthProfile.count({ where: { userId: owner.id } })).toBe(1);
    });

    it('keeps legacy columns frozen at the database', async () => {
      const created = (await http().put('/health/profile/me').set(bearer(owner.token)).send({ displayName: 'A' }).expect(200)).body;

      await expectDbError(
        prisma.healthProfile.create({
          data: { userId: other.id, timezone: 'UTC', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
        }),
      /frozen/);
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.healthProfile.update({ where: { id: created.id }, data: { familyHistory: { injected: true } } });
        }),
      /frozen/);
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.healthProfile.update({ where: { id: created.id }, data: { birthDateReviewRequired: true } });
        }),
      /can only be cleared/);
    });
  });

  describe('preferences', () => {
    it('returns defaults until she saves, then validates, versions and stores her choices', async () => {
      const defaults = await http().get('/health/profile/me/preferences').set(bearer(owner.token)).expect(200);
      expect(defaults.body).toMatchObject({ timeZone: 'Asia/Kolkata', language: 'en', version: 0, stored: false });
      expect(defaults.body.notifications).toContainEqual({ category: 'SECURITY', channel: 'EMAIL', enabled: true, explicit: false, locked: true });
      expect(defaults.body.notifications).toContainEqual({ category: 'PRODUCT_UPDATES', channel: 'EMAIL', enabled: false, explicit: false, locked: false });
      // owner decision 2026-12-08 (M8.1): email only where she selects it; security always
      for (const category of ['REMINDERS', 'HEALTH_INSIGHTS']) {
        expect(defaults.body.notifications).toContainEqual({ category, channel: 'EMAIL', enabled: false, explicit: false, locked: false });
        expect(defaults.body.notifications).toContainEqual({ category, channel: 'IN_APP', enabled: true, explicit: false, locked: false });
      }
      expect(defaults.body.notifications).toContainEqual({ category: 'SECURITY', channel: 'EMAIL', enabled: true, explicit: false, locked: true });

      const saved = await http()
        .patch('/health/profile/me/preferences')
        .set(bearer(owner.token))
        .send({ timeZone: 'asia/kolkata', weightUnit: 'KG', expectedVersion: 0 })
        .expect(200);
      expect(saved.body).toMatchObject({ timeZone: 'Asia/Kolkata', weightUnit: 'KG', version: 1, stored: true });

      // Aliases are stored as given (plan amendment 1).
      const alias = await http().patch('/health/profile/me/preferences').set(bearer(owner.token)).send({ timeZone: 'Asia/Calcutta' }).expect(200);
      expect(alias.body).toMatchObject({ timeZone: 'Asia/Calcutta', version: 2 });

      for (const body of [{ timeZone: 'Mars/Olympus' }, { timeZone: '+05:30' }, { language: 'xx' }, { weightUnit: 'STONE' }, {}]) {
        await http().patch('/health/profile/me/preferences').set(bearer(owner.token)).send(body).expect(400);
      }

      const stale = await http().patch('/health/profile/me/preferences').set(bearer(owner.token)).send({ heightUnit: 'CM', expectedVersion: 1 }).expect(409);
      expect(stale.body.error).toBe('PREFERENCES_CONFLICT');

      const audit = await prisma.auditEvent.findMany({ where: { resourceType: 'USER_PREFERENCES', resourceId: owner.id } });
      expect(JSON.stringify(audit.map((row) => row.metadata))).not.toMatch(/Kolkata|Calcutta|KG/);
    });

    it('lets exactly one of two writers with the same expected version succeed', async () => {
      await http().patch('/health/profile/me/preferences').set(bearer(owner.token)).send({ language: 'en' }).expect(200);
      const responses = await Promise.all(
        ['CM', 'FT_IN'].map((heightUnit) =>
          http().patch('/health/profile/me/preferences').set(bearer(owner.token)).send({ heightUnit, expectedVersion: 1 }),
        ),
      );
      expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409]);
    });

    it('never turns security notifications off', async () => {
      await http()
        .put('/health/profile/me/preferences/notifications')
        .set(bearer(owner.token))
        .send({ settings: [{ category: 'SECURITY', channel: 'EMAIL', enabled: false }] })
        .expect(400);

      const updated = await http()
        .put('/health/profile/me/preferences/notifications')
        .set(bearer(owner.token))
        .send({ settings: [{ category: 'PRODUCT_UPDATES', channel: 'EMAIL', enabled: true }] })
        .expect(200);
      expect(updated.body.notifications).toContainEqual({ category: 'PRODUCT_UPDATES', channel: 'EMAIL', enabled: true, explicit: true, locked: false });

      await expectDbError(
        prisma.notificationPreference.create({ data: { userId: owner.id, category: 'SECURITY', channel: 'PUSH', enabled: false } }),
      /security_enabled/);
    });
  });

  describe('unreviewed legacy data', () => {
    // Defence in depth (M1.5 review, 2026-12-05): even with the guard trigger switched off, the
    // hash CHECK alone refuses any change to the preserved content.
    it('refuses a content change through the hash constraint alone, independently of the guard trigger', async () => {
      await seedLegacyRow(owner.id, 'REPRODUCTIVE_HISTORY', '{"menarche":12}');
      const [row] = await prisma.profileLegacyData.findMany({ where: { userId: owner.id } });

      await expectDbError(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`ALTER TABLE "ProfileLegacyData" DISABLE TRIGGER "ProfileLegacyData_guard"`);
          await tx.profileLegacyData.update({ where: { id: row.id }, data: { originalJson: { menarche: 13 } } });
        }),
        /violates check constraint "ProfileLegacyData_hash"/,
      );

      // A forged hash for the new content is refused as well.
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`ALTER TABLE "ProfileLegacyData" DISABLE TRIGGER "ProfileLegacyData_guard"`);
          await tx.profileLegacyData.update({ where: { id: row.id }, data: { originalJson: { menarche: 13 }, contentSha256: '0'.repeat(64) } });
        }),
        /violates check constraint "ProfileLegacyData_hash"/,
      );

      // The guard is back (the failed transactions rolled back) and the content is unchanged.
      const [trigger] = await prisma.$queryRaw<Array<{ enabled: string }>>`
        SELECT "tgenabled"::text AS enabled FROM pg_trigger WHERE "tgname" = 'ProfileLegacyData_guard'`;
      expect(trigger.enabled).toBe('O');
      expect((await prisma.profileLegacyData.findUniqueOrThrow({ where: { id: row.id } })).originalJson).toEqual({ menarche: 12 });
    });

    it('is owner-only, labelled unreviewed, reviewable once, deletable, and never audited with content', async () => {
      await seedLegacyRow(owner.id, 'FAMILY_HISTORY', '{"mother":"thyroid"}');

      const list = await http().get('/health/profile/me/legacy-data').set(bearer(owner.token)).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).toMatchObject({
        kind: 'LEGACY_UNREVIEWED',
        informationClass: null,
        sourceColumn: 'FAMILY_HISTORY',
        originalJson: { mother: 'thyroid' },
        valueKind: 'object',
        reviewState: 'UNREVIEWED',
      });
      expect(list.body[0]).not.toHaveProperty('provenance');
      const id = list.body[0].id as string;

      // Another account (even with a PROFILE share) sees nothing and can't act on it.
      await prisma.sharePermission.create({
        data: {
          ownerId: owner.id, recipientId: other.id, scopes: ['PROFILE', 'FAMILY_HISTORY'], purposeKey: 'CLINICAL_CARE',
          purposeDescription: 'E2E legacy check', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(),
        },
      });
      expect((await http().get('/health/profile/me/legacy-data').set(bearer(other.token)).expect(200)).body).toEqual([]);
      await http().post(`/health/profile/me/legacy-data/${id}/review`).set(bearer(other.token)).send({ reviewState: 'DISMISSED' }).expect(404);
      await http().delete(`/health/profile/me/legacy-data/${id}`).set(bearer(other.token)).expect(404);

      await http().post(`/health/profile/me/legacy-data/${id}/review`).set(bearer(owner.token)).send({ reviewState: 'REVIEWED' }).expect(201);
      await http().post(`/health/profile/me/legacy-data/${id}/review`).set(bearer(owner.token)).send({ reviewState: 'DISMISSED' }).expect(409);

      // Content and hash are immutable; the application can't create legacy rows.
      await expectDbError(prisma.profileLegacyData.update({ where: { id }, data: { originalJson: { mother: 'edited' } } }), /Legacy profile data is immutable/);
      await expectDbError(
        prisma.profileLegacyData.create({
          data: { userId: owner.id, sourceColumn: 'PROFILE_METADATA', originalJson: {}, valueKind: 'object', contentSha256: 'x', hashScheme: 'sha256:pg-jsonb-text:v1' },
        }),
        /written only by its migration/,
      );

      await http().delete(`/health/profile/me/legacy-data/${id}`).set(bearer(owner.token)).expect(200, { id, deleted: true });
      expect(await prisma.profileLegacyData.count({ where: { userId: owner.id } })).toBe(0);

      const audit = await prisma.auditEvent.findMany({ where: { resourceType: 'PROFILE_LEGACY_DATA', resourceId: id } });
      expect(audit.map((row) => row.action).sort()).toEqual(['DELETE', 'UPDATE']);
      expect(JSON.stringify(audit.map((row) => row.metadata))).not.toMatch(/thyroid|mother/);
    });
  });
});
