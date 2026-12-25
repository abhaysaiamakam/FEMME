import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { DeletionService } from '../src/modules/data-rights/deletion/deletion.service.js';
import { ErasureService, subjectHash } from '../src/modules/data-rights/deletion/erasure.service.js';
import { RETENTION_QUEUE } from '../src/modules/data-rights/retention/retention.processor.js';
import { PURGE_BATCH, RetentionService } from '../src/modules/data-rights/retention/retention.service.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { getPrivateStorageRoot, getPrivateStorageStagingDirectory } from '../src/modules/private-storage/private-storage.constants.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M2.7 stage E (D12 to D14, D16; DAT-030, DAT-031, GOV-016, GOV-017, HDF-013): each purge removes only what has outlived
 * its period, a legal hold wins, and the operator sees states and never contents. Synthetic data.
 */
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

describe('data retention, legal holds and the operator view (e2e, M2.7 stage E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const hashes: string[] = [];
  const staff = new Map<string, TestStaff>();
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const retention = () => app.get(RetentionService);

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    hashes.push(subjectHash(created.userId));
    return { ...created, token: (await login(app, created)).accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (her: Her) => ({ Authorization: `Bearer ${her.token}` });
  const hold = (userId: string, reason = 'Synthetic legal hold reason') => http().post('/staff/data-rights/holds').set(as('admin')).send({ userId, reason });

  /** One thing of every purged kind, `days` old (negative days are in the future). */
  const aged = async (her: Her, days: number) => {
    const when = ago(days);
    const id = () => `ret${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const session = await prisma.authSession.create({ data: { userId: her.userId, familyId: id(), refreshTokenHash: id(), expiresAt: when, createdAt: when } });
    const reset = await prisma.passwordResetToken.create({ data: { userId: her.userId, tokenHash: id(), expiresAt: when } });
    const verification = await prisma.emailVerificationToken.create({ data: { userId: her.userId, tokenHash: id(), expiresAt: when } });
    const reactivation = await prisma.accountReactivationToken.create({ data: { userId: her.userId, tokenHash: id(), expiresAt: when } });
    const challenge = await prisma.mfaLoginChallenge.create({ data: { userId: her.userId, tokenHash: id(), expiresAt: when } as never });
    const marker = await prisma.idempotencyRecord.create({ data: { userId: her.userId, routeTemplate: 'POST /synthetic', keyHash: id(), requestHash: id(), resourceType: 'CycleRecord', resourceId: id(), expiresAt: when } as never });
    const exportRow = await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'ALL', status: 'FAILED', createdAt: when } });
    const audit = await prisma.auditEvent.create({ data: { subjectId: her.userId, actorId: her.userId, action: 'READ', resourceType: 'SYNTHETIC', occurredAt: when } });
    const present = async () => ({
      session: await prisma.authSession.count({ where: { id: session.id } }),
      reset: await prisma.passwordResetToken.count({ where: { id: reset.id } }),
      verification: await prisma.emailVerificationToken.count({ where: { id: verification.id } }),
      reactivation: await prisma.accountReactivationToken.count({ where: { id: reactivation.id } }),
      challenge: await prisma.mfaLoginChallenge.count({ where: { id: challenge.id } }),
      marker: await prisma.idempotencyRecord.count({ where: { id: marker.id } }),
      exportRow: await prisma.exportRequest.count({ where: { id: exportRow.id } }),
      audit: await prisma.auditEvent.count({ where: { id: audit.id } }),
    });
    return { present };
  };
  const ALL = { session: 1, reset: 1, verification: 1, reactivation: 1, challenge: 1, marker: 1, exportRow: 1, audit: 1 };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff.set('admin', await createStaff(app, prisma, [StaffRole.ADMIN], 'ret-admin'));
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'ret-security'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'ret-support'));
    staff.set('reviewer', await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'ret-reviewer'));
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.legalHold.deleteMany({ where: { subjectHash: { in: hashes } } });
    await prisma.deletionRequest.deleteMany({ where: { subjectHash: { in: hashes } } });
    await prisma.consentEvidence.deleteMany({ where: { subjectHash: { in: hashes } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  describe('purges', () => {
    it('remove what has outlived its period and keep what has not', async () => {
      const old = await account();
      const recent = await account();
      const ancient = await aged(old, 800);
      // each just inside its shortest period
      const fresh = await aged(recent, -0.01);
      const edge = await aged(recent, 6);
      await retention().run();
      expect(await ancient.present()).toEqual({ session: 0, reset: 0, verification: 0, reactivation: 0, challenge: 0, marker: 0, exportRow: 0, audit: 0 });
      expect(await fresh.present()).toEqual(ALL);
      // six days: inside 7 (links), 30 (sessions), 12 and 24 months; outside a marker's expiry
      expect(await edge.present()).toEqual({ ...ALL, marker: 0 });
    }, 60_000);

    it('use the approved period of each kind at its edge', async () => {
      const her = await account();
      const row = (days: number) => prisma.auditEvent.create({ data: { subjectId: her.userId, action: 'READ', resourceType: 'SYNTHETIC', occurredAt: ago(days) } });
      const evidence = (days: number) => prisma.consentEvidence.create({ data: { subjectHash: subjectHash(her.userId), type: 'AI_PROCESSING', purposeKey: 'X', policyVersion: '1', decision: 'GRANTED', decidedAt: ago(days), recordedAt: ago(days) } });
      const ledger = (days: number, status: 'COMPLETED' | 'CANCELLED') => prisma.deletionRequest.create({ data: { subjectHash: subjectHash(her.userId), kind: 'DELETION', status, effectiveAt: ago(days), completedAt: ago(days), cancelledAt: status === 'CANCELLED' ? ago(days) : null } });
      const session = (days: number) => prisma.authSession.create({ data: { userId: her.userId, familyId: randomUUID(), refreshTokenHash: randomUUID(), expiresAt: ago(-5), revokedAt: ago(days) } });
      const run = (days: number) => prisma.retentionRun.create({ data: { category: 'SYNTHETIC', purgedCount: 0, succeeded: true, ranAt: ago(days) } });
      const rows = {
        auditOld: await row(721), auditNew: await row(719),
        evidenceOld: await evidence(1081), evidenceNew: await evidence(1079),
        ledgerOld: await ledger(361, 'COMPLETED'), ledgerNew: await ledger(359, 'CANCELLED'),
        sessionOld: await session(31), sessionNew: await session(29),
        runOld: await run(361), runNew: await run(359),
      };
      await retention().run();
      const left = async (model: string, id: string) => (prisma as any)[model].count({ where: { id } });
      expect([await left('auditEvent', rows.auditOld.id), await left('auditEvent', rows.auditNew.id)]).toEqual([0, 1]);
      expect([await left('consentEvidence', rows.evidenceOld.id), await left('consentEvidence', rows.evidenceNew.id)]).toEqual([0, 1]);
      expect([await left('deletionRequest', rows.ledgerOld.id), await left('deletionRequest', rows.ledgerNew.id)]).toEqual([0, 1]);
      expect([await left('authSession', rows.sessionOld.id), await left('authSession', rows.sessionNew.id)]).toEqual([0, 1]);
      expect([await left('retentionRun', rows.runOld.id), await left('retentionRun', rows.runNew.id)]).toEqual([0, 1]);
    }, 60_000);

    it('never touch health records, however old, or an unfinished deletion', async () => {
      const her = await account();
      const p = { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } as const;
      const period = await prisma.cycleRecord.create({ data: { userId: her.userId, ...p, periodStart: ago(4000), createdAt: ago(4000) } });
      const open = await prisma.deletionRequest.create({ data: { userId: her.userId, requestedById: her.userId, subjectHash: subjectHash(her.userId), kind: 'DELETION', status: 'SCHEDULED', effectiveAt: new Date(Date.now() + DAY), createdAt: ago(900) } });
      await retention().run();
      expect(await prisma.cycleRecord.count({ where: { id: period.id } })).toBe(1);
      expect(await prisma.deletionRequest.count({ where: { id: open.id } })).toBe(1);
      expect(await prisma.user.count({ where: { id: her.userId } })).toBe(1);
      await prisma.deletionRequest.delete({ where: { id: open.id } });
    });

    it('remove delivered and failed internal messages by age, but keep a failed file removal', async () => {
      const key = () => `ret-${randomUUID()}`;
      const make = async (type: string, status: 'DELIVERED' | 'DEAD', days: number) => {
        const created = await prisma.outboxEvent.create({ data: { type, dedupeKey: key(), payload: { exportId: 'x' } } });
        await prisma.$executeRaw`UPDATE "OutboxEvent" SET "status" = 'PROCESSING', "lockedAt" = now(), "lockToken" = 'synthetic' WHERE "id" = ${created.id}`;
        await prisma.$executeRaw`UPDATE "OutboxEvent" SET "lockedAt" = NULL, "lockToken" = NULL, "status" = ${status}::"OutboxEventStatus", "deliveredAt" = ${status === 'DELIVERED' ? ago(days) : null}, "updatedAt" = ${ago(days)} WHERE "id" = ${created.id}`;
        return created.id;
      };
      const ids = {
        deliveredOld: await make('synthetic.event', 'DELIVERED', 8), deliveredNew: await make('synthetic.event', 'DELIVERED', 6),
        deadOld: await make('synthetic.event', 'DEAD', 31), deadNew: await make('synthetic.event', 'DEAD', 29),
        fileStuck: await make('storage.delete', 'DEAD', 400),
      };
      await retention().run();
      const left = await prisma.outboxEvent.findMany({ where: { id: { in: Object.values(ids) } }, select: { id: true } });
      expect(left.map((row) => row.id).sort()).toEqual([ids.deliveredNew, ids.deadNew, ids.fileStuck].sort());
      await prisma.outboxEvent.deleteMany({ where: { id: { in: Object.values(ids) } } });
    });

    it('remove expired export files and half-finished files on disk, and nothing current', async () => {
      const her = await account();
      const storage = app.get(LocalPrivateStorageService);
      const exportFile = async (expiresAt: Date) => {
        const saved = await storage.storeExport(Readable.from([Buffer.from('synthetic archive')]));
        const row = await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'ALL', status: 'READY', artefactKey: saved.storageKey, artefactSha256: saved.checksum, sizeBytes: BigInt(saved.size), expiresAt } });
        return { id: row.id, key: saved.storageKey };
      };
      const expired = await exportFile(ago(0.01));
      const current = await exportFile(ago(-1));
      await mkdir(getPrivateStorageStagingDirectory(), { recursive: true });
      const [stale, active] = [join(getPrivateStorageStagingDirectory(), `export-${randomUUID()}.zip`), join(getPrivateStorageStagingDirectory(), `export-${randomUUID()}.zip`)];
      await writeFile(stale, 'x');
      await writeFile(active, 'x');
      await utimes(stale, ago(2), ago(2));
      await retention().run();
      expect([existsSync(join(getPrivateStorageRoot(), expired.key)), existsSync(join(getPrivateStorageRoot(), current.key))]).toEqual([false, true]);
      expect(await prisma.exportRequest.findUniqueOrThrow({ where: { id: expired.id } })).toMatchObject({ status: 'EXPIRED', artefactKey: null });
      expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: current.id } })).status).toBe('READY');
      expect([existsSync(stale), existsSync(active)]).toEqual([false, true]);
      // Other suites expect an empty staging folder.
      await rm(active);
      await storage.deleteExport(current.key);
    }, 60_000);

    it('one export file that cannot be removed does not keep the others', async () => {
      const her = await account();
      const other = await account();
      const row = (userId: string) => prisma.exportRequest.create({ data: { userId, requestedById: userId, scope: 'ALL', status: 'READY', artefactKey: `exports/${randomUUID()}.zip`, artefactSha256: 'a'.repeat(64), sizeBytes: BigInt(1), expiresAt: ago(1) } });
      const stuck = await row(her.userId);
      const fine = await row(other.userId);
      const storage = app.get(LocalPrivateStorageService);
      const real = storage.deleteExport.bind(storage);
      const broken = vi.spyOn(storage, 'deleteExport').mockImplementation(async (key) => {
        if (key === stuck.artefactKey) throw new Error('disk unavailable');
        await real(key);
      });
      const results = await retention().run();
      broken.mockRestore();
      expect(results.R4).toBe('FAILED');
      expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: stuck.id } })).status).toBe('READY');
      expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: fine.id } })).status).toBe('EXPIRED');
      expect(await prisma.retentionRun.findFirst({ where: { category: 'R4' }, orderBy: { ranAt: 'desc' } })).toMatchObject({ succeeded: false, purgedCount: 1 });
      await prisma.exportRequest.delete({ where: { id: stuck.id } });
    });

    it('keep everything about an account under a legal hold, until it is released', async () => {
      const her = await account();
      const other = await account();
      const hers = await aged(her, 800);
      const theirs = await aged(other, 800);
      const placed = (await hold(her.userId).expect(201)).body;
      await retention().run();
      expect(await hers.present()).toEqual(ALL);
      expect((await theirs.present()).audit).toBe(0);
      await http().delete(`/staff/data-rights/holds/${placed.id}`).set(as('admin')).send({ reason: 'Synthetic release reason' }).expect(200);
      await retention().run();
      expect(await hers.present()).toEqual({ session: 0, reset: 0, verification: 0, reactivation: 0, challenge: 0, marker: 0, exportRow: 0, audit: 0 });
    }, 60_000);

    it('keep an audit event that names a held account only as its subject or only as its actor, and her expired export', async () => {
      const her = await account();
      const other = await account();
      const event = (subjectId: string, actorId: string) => prisma.auditEvent.create({ data: { subjectId, actorId, action: 'READ', resourceType: 'SYNTHETIC', occurredAt: ago(800) } });
      const asSubject = await event(her.userId, other.userId);
      const asActor = await event(other.userId, her.userId);
      const expired = await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'ALL', status: 'READY', artefactKey: `exports/${randomUUID()}.zip`, artefactSha256: 'a'.repeat(64), sizeBytes: BigInt(1), expiresAt: ago(1) } });
      const placed = (await hold(her.userId).expect(201)).body;
      await retention().run();
      expect(await prisma.auditEvent.count({ where: { id: { in: [asSubject.id, asActor.id] } } })).toBe(2);
      expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: expired.id } })).status).toBe('READY');
      await http().delete(`/staff/data-rights/holds/${placed.id}`).set(as('admin')).send({ reason: 'Synthetic release reason' }).expect(200);
      await prisma.exportRequest.delete({ where: { id: expired.id } });
    });

    it('keep an old export that is still active, and an old break-glass record about an account that exists', async () => {
      const her = await account();
      const active = await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'ALL', status: 'REQUESTED', createdAt: ago(800) } });
      const grant = await prisma.staffAccessGrant.create({ data: { kind: 'ORDINARY', status: 'PENDING_APPROVAL', requestedById: staff.get('security')!.staffId, subjectUserId: her.userId, scopes: ['LAB_RESULTS'], justification: 'Synthetic justification long enough for the rule', durationMinutes: 10, requestedAt: ago(800), createdAt: ago(800) } });
      await prisma.staffAccessGrant.update({ where: { id: grant.id }, data: { status: 'REJECTED', rejectedAt: ago(800), rejectReason: 'Synthetic' } });
      await retention().run();
      expect(await prisma.exportRequest.count({ where: { id: active.id } })).toBe(1);
      expect(await prisma.staffAccessGrant.count({ where: { id: grant.id } })).toBe(1);
      await prisma.exportRequest.delete({ where: { id: active.id } });
    });

    it('keep the internal messages about a held account, however they name it', async () => {
      const her = await account();
      const other = await account();
      const about = async ({ userId }: { userId: string }) => {
        const exportRow = await prisma.exportRequest.create({ data: { userId, requestedById: userId, scope: 'ALL', status: 'EXPIRED' } });
        const message = async (payload: Record<string, string>, status: 'DELIVERED' | 'DEAD') => {
          const created = await prisma.outboxEvent.create({ data: { type: 'synthetic.event', dedupeKey: `ret-${randomUUID()}`, payload } });
          await prisma.$executeRaw`UPDATE "OutboxEvent" SET "status" = 'PROCESSING', "lockedAt" = now(), "lockToken" = 'synthetic' WHERE "id" = ${created.id}`;
          await prisma.$executeRaw`UPDATE "OutboxEvent" SET "lockedAt" = NULL, "lockToken" = NULL, "status" = ${status}::"OutboxEventStatus", "deliveredAt" = ${status === 'DELIVERED' ? ago(40) : null}, "updatedAt" = ${ago(40)} WHERE "id" = ${created.id}`;
          return created.id;
        };
        const document = await prisma.medicalDocument.create({ data: { userId, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT', type: 'OTHER', originalFilename: 'synthetic.pdf', storageKey: `aa/${randomUUID()}.pdf`, mimeType: 'application/pdf', fileSize: BigInt(1) } });
        const processing = async (status: 'PUBLISHED' | 'FAILED') => {
          const extraction = await prisma.documentExtraction.create({ data: { documentId: document.id, status: 'FAILED' } });
          const row = await prisma.documentProcessingOutbox.create({ data: { extractionId: extraction.id, status } });
          await prisma.$executeRaw`UPDATE "DocumentProcessingOutbox" SET "updatedAt" = ${ago(40)} WHERE "id" = ${row.id}`;
          return row.id;
        };
        const findingId = `synthetic-${userId}`;
        return {
          events: [await message({ findingId }, 'DELIVERED'), await message({ findingId }, 'DEAD'), await message({ userId }, 'DELIVERED'), await message({ userId }, 'DEAD'), await message({ exportId: exportRow.id }, 'DELIVERED'), await message({ exportId: exportRow.id }, 'DEAD')],
          processing: [await processing('PUBLISHED'), await processing('FAILED')],
        };
      };
      const hers = await about(her);
      const theirs = await about(other);
      const left = async (ids: Awaited<ReturnType<typeof about>>) => [await prisma.outboxEvent.count({ where: { id: { in: ids.events } } }), await prisma.documentProcessingOutbox.count({ where: { id: { in: ids.processing } } })];
      const placed = (await hold(her.userId).expect(201)).body;
      await retention().run();
      expect(await left(hers)).toEqual([6, 2]);
      // their two recalculation messages wait too: which account they concern is not looked up
      expect(await left(theirs)).toEqual([2, 0]);
      await http().delete(`/staff/data-rights/holds/${placed.id}`).set(as('admin')).send({ reason: 'Synthetic release reason' }).expect(200);
      await retention().run();
      expect(await left(hers)).toEqual([0, 0]);
      expect(await left(theirs)).toEqual([0, 0]);
    }, 60_000);

    it('clear a backlog larger than one batch', async () => {
      await prisma.retentionRun.createMany({ data: Array.from({ length: PURGE_BATCH * 2 + 5 }, () => ({ category: 'BACKLOG', purgedCount: 0, succeeded: true, ranAt: ago(500) })) });
      const result = await retention().run();
      expect(result.R16).toBeGreaterThanOrEqual(PURGE_BATCH * 2 + 5);
      expect(await prisma.retentionRun.count({ where: { category: 'BACKLOG' } })).toBe(0);
    }, 60_000);

    it('records each run with counts only, and one failing purge does not stop the others', async () => {
      const her = await account();
      const things = await aged(her, 800);
      const storage = app.get(LocalPrivateStorageService);
      const row = await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'ALL', status: 'READY', artefactKey: 'exports/missing.zip', artefactSha256: 'a'.repeat(64), sizeBytes: 1n, expiresAt: ago(1) } });
      const broken = vi.spyOn(storage, 'deleteExport').mockRejectedValue(new Error('disk unavailable'));
      const before = new Set((await prisma.retentionRun.findMany({ select: { id: true } })).map((run) => run.id));
      const result = await retention().run();
      broken.mockRestore();
      expect(result.R4).toBe('FAILED');
      expect((await things.present()).audit).toBe(0);
      const runs = (await prisma.retentionRun.findMany()).filter((run) => !before.has(run.id));
      expect(runs.map((run) => run.category).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))).toEqual(['R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'R21', 'R22', 'R24', 'R25', 'R26', 'R27', 'R28', 'R29', 'R30']);
      expect(runs.find((run) => run.category === 'R4')).toMatchObject({ succeeded: false, failureCode: 'Error', purgedCount: 0 });
      expect(JSON.stringify(runs)).not.toContain(her.userId);
      await prisma.exportRequest.delete({ where: { id: row.id } });
    }, 60_000);

    it('is scheduled once an hour', async () => {
      const schedulers = await app.get<Queue>(getQueueToken(RETENTION_QUEUE)).getJobSchedulers();
      expect(schedulers.map((value) => [value.key, Number(value.every)])).toEqual([['purge', 3_600_000]]);
    });
  });

  describe('legal holds', () => {
    it('are placed and released by administrators with a reason, audited by ids, and stop an erasure', async () => {
      const her = await account();
      await http().post('/data-rights/deletion').set(auth(her)).send({ kind: 'DELETION', confirm: 'DELETE MY ACCOUNT', password: her.password }).expect(202);
      await hold(her.userId, 'short').expect(400);
      await hold(`missing${randomUUID().slice(0, 8)}`).expect(404);
      const placed = (await hold(her.userId, 'Synthetic dispute reference 42').expect(201)).body;
      expect(placed).toMatchObject({ userId: her.userId, releasedAt: null, placedById: staff.get('admin')!.staffId });
      const later = new Date(Date.now() + 8 * DAY);
      expect((await app.get(DeletionService).sweep(later)).outcomes).toMatchObject({ BLOCKED: 1 });
      await http().delete(`/staff/data-rights/holds/${placed.id}`).set(as('admin')).send({ reason: 'no' }).expect(400);
      await http().delete(`/staff/data-rights/holds/${placed.id}`).set(as('admin')).send({ reason: 'Synthetic release reason' }).expect(200);
      await http().delete(`/staff/data-rights/holds/${placed.id}`).set(as('admin')).send({ reason: 'Synthetic release reason' }).expect(409);
      await http().delete(`/staff/data-rights/holds/missing`).set(as('admin')).send({ reason: 'Synthetic release reason' }).expect(404);
      const events = await prisma.auditEvent.findMany({ where: { resourceType: 'LEGAL_HOLD', resourceId: placed.id }, orderBy: { occurredAt: 'asc' } });
      expect(events.map((event) => [event.subjectId, event.staffActorId, (event.metadata as { operation: string }).operation])).toEqual([
        [her.userId, staff.get('admin')!.staffId, 'legal_hold_placed'],
        [her.userId, staff.get('admin')!.staffId, 'legal_hold_released'],
      ]);
      expect(JSON.stringify(events)).not.toContain('dispute reference');
      expect((await app.get(DeletionService).sweep(later)).outcomes).toMatchObject({ COMPLETED: 1 });
    }, 60_000);

    it('placed after the erasure has checked for holds still keeps the account', async () => {
      const her = await account();
      const id = (await http().post('/data-rights/deletion').set(auth(her)).send({ kind: 'DELETION', confirm: 'DELETE MY ACCOUNT', password: her.password }).expect(202)).body.id;
      await hold(her.userId).expect(201);
      const erasure = app.get(ErasureService);
      const spy = vi.spyOn(erasure as unknown as { blockedBy(): Promise<null> }, 'blockedBy').mockResolvedValueOnce(null);
      const later = new Date(Date.now() + 8 * DAY);
      expect(await erasure.execute(id, later)).toBe('FAILED');
      expect(await prisma.user.count({ where: { id: her.userId } })).toBe(1);
      expect(await prisma.consentEvidence.count({ where: { subjectHash: subjectHash(her.userId) } })).toBe(0);
      expect(await erasure.execute(id, later)).toBe('BLOCKED');
      spy.mockRestore();
    });
  });

  describe('the operator view', () => {
    const views = ['exports', 'deletions', 'retention'];

    it('is for security and support to monitor and administrators to hold, and for no one else', async () => {
      const her = await account();
      for (const view of views) {
        for (const who of ['security', 'support']) await http().get(`/staff/data-rights/${view}`).set(as(who)).expect(200);
        for (const who of ['admin', 'reviewer']) await http().get(`/staff/data-rights/${view}`).set(as(who)).expect(403);
        await http().get(`/staff/data-rights/${view}`).set(auth(her)).expect(401);
        await http().get(`/staff/data-rights/${view}`).expect(401);
      }
      for (const who of ['security', 'support', 'reviewer']) {
        await http().get('/staff/data-rights/holds').set(as(who)).expect(403);
        await http().post('/staff/data-rights/holds').set(as(who)).send({ userId: her.userId, reason: 'Synthetic legal hold reason' }).expect(403);
        await http().delete('/staff/data-rights/holds/x').set(as(who)).send({ reason: 'Synthetic release reason' }).expect(403);
      }
      await http().post('/staff/data-rights/holds').set(auth(her)).send({ userId: her.userId, reason: 'Synthetic legal hold reason' }).expect(401);
      await http().get('/staff/data-rights/holds').set(as('admin')).expect(200);
      expect(await prisma.legalHold.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('shows states and never contents, and each look is audited', async () => {
      const her = await account();
      const condition = `cond-${randomUUID()}`;
      await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'TIMELINE', status: 'FAILED', failureCode: 'EXPORT_BUILD_FAILED', filters: { conditionId: condition } } });
      await prisma.deletionRequest.create({ data: { userId: her.userId, requestedById: her.userId, subjectHash: subjectHash(her.userId), kind: 'DELETION', status: 'FAILED', effectiveAt: ago(-3), noticeEmail: her.email, storageKeys: ['documents/aa/SECRETKEY'], progress: { failedWith: 'Error' } } });
      const exports = (await http().get('/staff/data-rights/exports').set(as('support')).expect(200)).body;
      const deletions = (await http().get('/staff/data-rights/deletions').set(as('support')).expect(200)).body;
      const rules = (await http().get('/staff/data-rights/retention').set(as('security')).expect(200)).body;
      expect(exports.data.find((row: { userId: string }) => row.userId === her.userId)).toEqual({ id: expect.any(String), userId: her.userId, scope: 'TIMELINE', status: 'FAILED', attempts: 0, failureCode: 'EXPORT_BUILD_FAILED', sizeBytes: null, createdAt: expect.any(String), expiresAt: null });
      expect(deletions.data.find((row: { userId: string }) => row.userId === her.userId)).toMatchObject({ status: 'FAILED', filesRemaining: 1, failure: 'Error', blockedBy: null });
      expect(deletions).toHaveProperty('documentFilesNotRemoved');
      expect(exports.counts.FAILED).toBeGreaterThanOrEqual(1);
      const text = JSON.stringify([exports, deletions, rules]);
      for (const absent of [condition, her.email, 'SECRETKEY', 'subjectHash', 'artefactKey', 'storageKeys', 'noticeEmail', 'filters']) expect(text, absent).not.toContain(absent);
      expect(rules).toMatchObject({ version: 1, legalBasis: 'PLACEHOLDER_NOT_LEGALLY_REVIEWED' });
      expect(rules.policies).toHaveLength(29);
      const looks = await prisma.auditEvent.findMany({ where: { resourceType: 'DATA_RIGHTS_OPERATIONS', staffActorId: { in: [staff.get('support')!.staffId, staff.get('security')!.staffId] } } });
      expect(new Set(looks.map((event) => (event.metadata as { view: string }).view))).toEqual(new Set(views));
      await prisma.deletionRequest.deleteMany({ where: { userId: her.userId } });
    });
  });
});
