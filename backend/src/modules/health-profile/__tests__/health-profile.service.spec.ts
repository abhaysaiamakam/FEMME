import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HealthProfileService } from '../health-profile.service.js';

/**
 * M1.5 stage A contract (plan §3.2): reads and writes go through
 * AccessControlService (PROFILE scope); writes carry server-set provenance,
 * a revision context and an AuditService event; the birth date is a past
 * civil date; legacy columns are never returned.
 */
describe('HealthProfileService', () => {
  const userId = 'user-1';
  const profile = {
    id: 'profile-1',
    userId,
    displayName: 'Ananya',
    birthDate: new Date('2002-05-14T00:00:00.000Z'),
    birthDateReviewRequired: false,
    countryCode: 'IN',
    source: 'USER_ENTERED',
    verification: 'UNVERIFIED',
    inputChannel: 'FORM',
    revision: 1,
    lastCorrectedAt: null,
    revisionBaselineLegacy: false,
    dateOfBirth: null,
    timezone: null,
    preferredLanguage: null,
    reproductiveHistory: { legacy: 'must never be returned' },
    familyHistory: null,
    profileMetadata: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  let tx: {
    healthProfile: { findUnique: ReturnType<typeof vi.fn>; findUniqueOrThrow: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    $queryRaw: ReturnType<typeof vi.fn>;
  };
  let prisma: { $transaction: ReturnType<typeof vi.fn> };
  let accessControl: { authorize: ReturnType<typeof vi.fn> };
  let audit: { record: ReturnType<typeof vi.fn> };
  let service: HealthProfileService;

  beforeEach(() => {
    tx = {
      healthProfile: {
        findUnique: vi.fn().mockResolvedValue(profile),
        findUniqueOrThrow: vi.fn().mockResolvedValue(profile),
        create: vi.fn().mockResolvedValue(profile),
        update: vi.fn().mockResolvedValue({ ...profile, revision: 2 }),
      },
      $queryRaw: vi.fn().mockResolvedValue([{ id: profile.id }]),
    };
    prisma = { $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)) };
    accessControl = { authorize: vi.fn().mockResolvedValue({ authorized: true, reason: 'RESOURCE_OWNER' }) };
    audit = { record: vi.fn().mockResolvedValue({ id: 'audit-1' }) };
    service = new HealthProfileService(prisma as never, accessControl as never, audit as never);
  });

  describe('getMyProfile', () => {
    it('authorises a PROFILE read and returns the civil birth date without legacy columns', async () => {
      const result = await service.getMyProfile(userId);

      expect(accessControl.authorize).toHaveBeenCalledWith(tx, expect.objectContaining({
        actorId: userId, ownerId: userId, resourceType: 'HEALTH_PROFILE', action: 'READ', requiredScope: 'PROFILE', purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      }));
      expect(result).toMatchObject({ dateOfBirth: '2002-05-14', dateOfBirthReviewRequired: false, revision: 1 });
      for (const legacy of ['timezone', 'preferredLanguage', 'reproductiveHistory', 'familyHistory', 'profileMetadata', 'birthDate']) {
        expect(result).not.toHaveProperty(legacy);
      }
    });

    it('throws when the profile does not exist', async () => {
      tx.healthProfile.findUnique.mockResolvedValue(null);
      await expect(service.getMyProfile(userId)).rejects.toThrow(NotFoundException);
    });

    it('answers 404 when authorisation is refused', async () => {
      accessControl.authorize.mockResolvedValue({ authorized: false, reason: 'CONSENT_NOT_GRANTED' });
      await expect(service.getMyProfile(userId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('upsertMyProfile', () => {
    it('creates a profile with server-set provenance and an audit event through AuditService', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await service.upsertMyProfile(userId, { displayName: 'Ananya', dateOfBirth: '2002-05-14' });

      const data = tx.healthProfile.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ userId, displayName: 'Ananya', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });
      expect(data.birthDate.toISOString()).toBe('2002-05-14T00:00:00.000Z');
      expect(accessControl.authorize).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'CREATE', requiredScope: 'PROFILE' }));
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREATE', resourceType: 'HEALTH_PROFILE', metadata: { operation: 'profile_created', changedFields: ['dateOfBirth', 'displayName'] } }),
        tx,
      );
    });

    it('updates under a row lock with the patient revision context and clears the birth-date review flag', async () => {
      await service.upsertMyProfile(userId, { dateOfBirth: '2002-05-15', revisionReason: 'USER_CORRECTION' });

      expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
      const [contextSql, contextJson] = tx.$queryRaw.mock.calls[1] as [string[], string];
      expect(contextSql.join('?')).toContain("set_config('femme.revision_context', ?, true)");
      expect(JSON.parse(contextJson)).toMatchObject({ actorKind: 'PATIENT', actorId: userId, reasonCode: 'USER_CORRECTION' });

      const update = tx.healthProfile.update.mock.calls[0][0];
      expect(update.data.birthDateReviewRequired).toBe(false);
      expect(update.data).not.toHaveProperty('source');
    });

    it.each([
      ['a future date', '2999-01-01', /future/],
      ['a datetime', '2002-05-14T00:00:00.000Z', /YYYY-MM-DD/],
      ['an impossible date', '2002-02-30', /Invalid calendar date/],
      ['a date before 1900', '1899-12-31', /before 1900/],
    ])('refuses %s as the birth date', async (_label, dateOfBirth, message) => {
      await expect(service.upsertMyProfile(userId, { dateOfBirth })).rejects.toThrow(message);
      expect(tx.healthProfile.update).not.toHaveBeenCalled();
      expect(tx.healthProfile.create).not.toHaveBeenCalled();
    });

    it('refuses an empty update', async () => {
      await expect(service.upsertMyProfile(userId, {})).rejects.toThrow(BadRequestException);
    });
  });

  describe('getCompleteness (interim, guidance only)', () => {
    it('reports identity fields as completed or missing', async () => {
      tx.healthProfile.findUnique.mockResolvedValue({ ...profile, countryCode: null });

      await expect(service.getCompleteness(userId)).resolves.toEqual({
        completed: 2,
        total: 3,
        percentage: 67,
        completedFields: ['displayName', 'dateOfBirth'],
        missingFields: ['countryCode'],
      });
    });
  });
});
