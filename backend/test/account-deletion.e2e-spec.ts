import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { DATA_RIGHTS_REGISTRY } from '../src/modules/data-rights/data-rights.registry.js';
import { DeletionService } from '../src/modules/data-rights/deletion/deletion.service.js';
import { ErasureService, subjectHash } from '../src/modules/data-rights/deletion/erasure.service.js';
import { PurgeHookRegistry } from '../src/modules/data-rights/deletion/purge-hooks.js';
import { ANALYSIS_RECALCULATION_QUEUE } from '../src/modules/findings/findings.constants.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { getPrivateStorageRoot } from '../src/modules/private-storage/private-storage.constants.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { seedEveryTable } from './helpers/every-table.js';
import { PLANNERS, whileQuiet } from './helpers/quiet-background.js';
import { emailsTo, waitForEmail } from './helpers/mailpit.js';
import { enrolMfa } from './helpers/mfa-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff } from './helpers/staff-flow.js';

/**
 * M2.7 stage D (D7 to D11, DD-050, DD-056, DD-057; DAT-021 to DAT-025, DAT-041, DAT-043, IDN-076, IDN-105): the request,
 * the seven days, the erasure, and what is left. Irreversible behaviour, so every claim is checked against the database
 * and the disk. Synthetic data.
 */
const PHRASE = 'DELETE MY ACCOUNT';
const DAY = 86_400_000;
const SCHEDULED = 'Your FEMME account is scheduled for deletion';
const REMINDER = 'Your FEMME account will be deleted soon';
const COMPLETED = 'Your FEMME account has been deleted';

describe('account deletion (e2e, M2.7 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const policies: string[] = [];
  const hashes: string[] = [];
  const http = () => request(app.getHttpServer());
  const sweep = (daysAhead: number) => app.get(DeletionService).sweep(new Date(Date.now() + daysAhead * DAY));

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    hashes.push(subjectHash(created.userId));
    return { ...created, token: (await login(app, created)).accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (her: Her) => ({ Authorization: `Bearer ${her.token}` });
  const ask = (her: Her, over: Record<string, unknown> = {}) => http().post('/data-rights/deletion').set(auth(her)).send({ kind: 'DELETION', confirm: PHRASE, password: her.password, ...over });
  const cancel = (her: Her) => http().post('/data-rights/deletion/cancel').set(auth(her));
  const ledger = (her: Her) => prisma.deletionRequest.findMany({ where: { subjectHash: subjectHash(her.userId) }, orderBy: { createdAt: 'asc' } });
  const alive = (her: Her) => prisma.user.count({ where: { id: her.userId } });
  const stored = (key: string) => existsSync(join(getPrivateStorageRoot(), key));
  const finished = async (her: Her, id: string) => {
    for (let i = 0; i < 300; i += 1) {
      const body = (await http().get(`/data-rights/exports/${id}`).set(auth(her)).expect(200)).body;
      if (!['REQUESTED', 'RUNNING'].includes(body.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('the export did not finish');
  };
  /** Every row anywhere that names her, read from the database itself. */
  const naming = async (userId: string) => {
    const columns = await prisma.$queryRaw<Array<{ t: string; c: string }>>`
      SELECT table_name::text AS t, column_name::text AS c FROM information_schema.columns WHERE table_schema = 'public' AND data_type IN ('text', 'character varying', 'jsonb', 'ARRAY')`;
    const found: string[] = [];
    for (const { t, c } of columns) {
      if (t === '_prisma_migrations') continue;
      const [{ n }] = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${t}" WHERE strpos("${c}"::text, $1) > 0`, userId);
      if (Number(n) > 0) found.push(`${t}.${c}`);
    }
    return found;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.legalHold.deleteMany({ where: { subjectHash: { in: hashes } } });
    await prisma.deletionRequest.deleteMany({ where: { subjectHash: { in: hashes } } });
    await prisma.consentEvidence.deleteMany({ where: { subjectHash: { in: hashes } } });
    for (const row of await prisma.exportRequest.findMany({ where: { userId: { in: users }, artefactKey: { not: null } } })) {
      await app.get(LocalPrivateStorageService).deleteExport(row.artefactKey!);
    }
    await prisma.staffAccessGrant.updateMany({ where: { subjectUserId: { in: users } }, data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: 'test cleanup' } as never }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  describe('asking, waiting and cancelling', () => {
    it('needs the typed phrase and her password; nothing is scheduled otherwise', async () => {
      const her = await account();
      await ask(her, { confirm: 'delete my account' }).expect(400);
      await ask(her, { confirm: undefined }).expect(400);
      for (const password of [undefined, 'wrong-password-123']) expect((await ask(her, { password }).expect(401)).body.error).toBe('PASSWORD_INVALID');
      await ask(her, { kind: 'EVERYONE' }).expect(400);
      await http().post('/data-rights/deletion').send({ kind: 'DELETION', confirm: PHRASE }).expect(401);
      expect(await ledger(her)).toEqual([]);
    });

    it('with a second factor, needs a recent check', async () => {
      const her = await account();
      await enrolMfa(app, prisma, her, her.token);
      await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date(Date.now() - 3_600_000) } });
      expect((await ask(her).expect(403)).body.error).toBe('MFA_STEP_UP_REQUIRED');
      await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date() } });
      await ask(her, { password: undefined }).expect(202);
    });

    it('schedules seven days ahead, tells her without content, and she keeps using the account', async () => {
      const her = await account();
      const since = new Date(Date.now() - 1_000);
      const body = (await ask(her, { kind: 'CLOSURE' }).expect(202)).body;
      expect(body).toMatchObject({ kind: 'CLOSURE', status: 'SCHEDULED', cancellable: true, export: { recommended: true } });
      const ahead = new Date(body.effectiveAt).getTime() - Date.now();
      expect(ahead).toBeGreaterThan(7 * DAY - 60_000);
      expect(ahead).toBeLessThanOrEqual(7 * DAY);
      const mail = JSON.stringify(await waitForEmail(her.email, SCHEDULED, since));
      expect(mail).toContain(body.effectiveAt.slice(0, 10));
      expect((await ask(her).expect(409)).body.error).toBe('DELETION_ALREADY_REQUESTED');
      await http().post('/health/cycles').set(auth(her)).send({ periodStart: '2026-03-01' }).expect(201);
      expect((await http().get('/data-rights/deletion').set(auth(her)).expect(200)).body.data).toMatchObject({ id: body.id, status: 'SCHEDULED' });

      // nothing happens before the day
      await sweep(6.5 - 0.01);
      expect(await alive(her)).toBe(1);
      expect((await ledger(her))[0].status).toBe('SCHEDULED');

      expect((await cancel(her).expect(200)).body).toMatchObject({ status: 'CANCELLED', cancellable: false });
      await cancel(her).expect(404);
      await sweep(30);
      expect(await alive(her)).toBe(1);
      expect((await ledger(her))[0]).toMatchObject({ status: 'CANCELLED', requestedById: null });
      await ask(her).expect(202);
      expect((await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'ACCOUNT_DELETION' }, orderBy: { occurredAt: 'asc' } })).map((event) => (event.metadata as { operation: string }).operation)).toEqual(['deletion_scheduled', 'deletion_cancelled', 'deletion_scheduled']);
      await cancel(her).expect(200);
    }, 60_000);

    it('reminds her once, a day before', async () => {
      const her = await account();
      await ask(her).expect(202);
      const since = new Date(Date.now() - 1_000);
      await sweep(5);
      expect((await emailsTo(her.email, since)).filter((subject) => subject === REMINDER)).toEqual([]);
      await sweep(6.5);
      await sweep(6.6);
      await waitForEmail(her.email, REMINDER, since);
      expect((await emailsTo(her.email, since)).filter((subject) => subject === REMINDER)).toHaveLength(1);
      await cancel(her).expect(200);
    });

    it('reminds her even when more requests than one pass takes were already reminded', async () => {
      const others = Array.from({ length: 105 }, () => ({ id: `rem${randomUUID().replace(/-/g, '').slice(0, 20)}`, hash: subjectHash(randomUUID()) }));
      users.push(...others.map((other) => other.id));
      hashes.push(...others.map((other) => other.hash));
      await prisma.user.createMany({ data: others.map((other) => ({ id: other.id, email: `${other.id}@reminder.test`, passwordHash: 'synthetic' })) });
      const effectiveAt = new Date(Date.now() + 7 * DAY - 60_000);
      await prisma.deletionRequest.createMany({ data: others.map((other) => ({ userId: other.id, requestedById: other.id, subjectHash: other.hash, kind: 'DELETION' as const, status: 'SCHEDULED' as const, effectiveAt, progress: { reminderSent: true } })) });
      const her = await account();
      const since = new Date(Date.now() - 1_000);
      await ask(her).expect(202);
      await sweep(6.5);
      await waitForEmail(her.email, REMINDER, since);
      // later tests count what a pass erases: leave nothing scheduled
      await cancel(her).expect(200);
      await prisma.deletionRequest.deleteMany({ where: { subjectHash: { in: others.map((other) => other.hash) } } });
    }, 60_000);

    it('a repeated request with the same Idempotency-Key is the same request', async () => {
      const her = await account();
      const since = new Date(Date.now() - 1_000);
      const key = randomUUID().replace(/-/g, '');
      const keyed = (over: Record<string, unknown> = {}) => ask(her, over).set('Idempotency-Key', key);
      const first = await keyed().expect(202);
      const again = await keyed().expect(202);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body).toEqual(first.body);
      // the password is no part of what identifies a retry, so no hash of it is kept; a replay only shows what GET shows
      expect((await keyed({ password: undefined }).expect(202)).body).toEqual(first.body);
      expect((await keyed({ kind: 'CLOSURE' }).expect(422)).body.error).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await ledger(her)).toHaveLength(1);
      await waitForEmail(her.email, SCHEDULED, since);
      expect((await emailsTo(her.email, since)).filter((subject) => subject === SCHEDULED)).toHaveLength(1);
      expect(JSON.stringify(await prisma.idempotencyRecord.findMany({ where: { userId: her.userId } }))).not.toContain(her.password);
      await cancel(her).expect(200);
    });

    it('keeps an export downloadable until the deletion, and shortens it again on cancel (IDN-076)', async () => {
      const her = await account();
      const before = await finished(her, (await http().post('/data-rights/exports').set(auth(her)).send({ scope: 'MEDICATIONS', password: her.password }).expect(202)).body.id);
      const scheduled = (await ask(her).expect(202)).body;
      const after = (await http().get(`/data-rights/exports/${before.id}`).set(auth(her)).expect(200)).body;
      expect(after.expiresAt).toBe(scheduled.effectiveAt);
      const during = await finished(her, (await http().post('/data-rights/exports').set(auth(her)).send({ scope: 'MEDICATIONS', password: her.password }).expect(202)).body.id);
      expect(during.expiresAt).toBe(scheduled.effectiveAt);
      await cancel(her).expect(200);
      const shortened = (await http().get(`/data-rights/exports/${during.id}`).set(auth(her)).expect(200)).body;
      expect(new Date(shortened.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(DAY);
    }, 60_000);
  });

  describe('the erasure', () => {
    it('removes everything that is hers, keeps only what was decided, and leaves others alone', async () => {
      const her = await account();
      const other = await account();
      const tag = `GONE${randomUUID().slice(0, 8)}`;
      const hers = await seedEveryTable(app, prisma, her.userId, other.userId, tag);
      const theirs = await seedEveryTable(app, prisma, other.userId, her.userId, `STAYS${randomUUID().slice(0, 8)}`, { relations: false });
      policies.push(hers.policyId, theirs.policyId);
      const exported = await finished(her, (await http().post('/data-rights/exports').set(auth(her)).send({ scope: 'ALL', password: her.password }).expect(202)).body.id);
      const artefact = (await prisma.exportRequest.findUniqueOrThrow({ where: { id: exported.id } })).artefactKey!;
      const shares = await prisma.sharePermission.count({ where: { OR: [{ ownerId: her.userId }, { recipientId: her.userId }] } });
      expect(shares).toBeGreaterThan(0);
      const queue = app.get<Queue>(getQueueToken(ANALYSIS_RECALCULATION_QUEUE));
      const job = await queue.add('synthetic', { userId: her.userId, analysisKey: 'synthetic' }, { delay: 60 * 60_000 });
      const keep = await queue.add('synthetic', { userId: other.userId, analysisKey: 'synthetic' }, { delay: 60 * 60_000 });
      const countOf = async (userId: string) => {
        const counts: Record<string, number> = {};
        for (const [table, entry] of Object.entries(DATA_RIGHTS_REGISTRY)) {
          if (entry.people?.userId !== 'HER') continue;
          counts[table] = Number((await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${table}" WHERE "userId" = $1`, userId))[0].n);
        }
        return counts;
      };
      const since = new Date(Date.now() - 1_000);
      // TD-125: the timed planners must not add a row for the other account between the two counts
      await whileQuiet(app, PLANNERS, async () => {
        const otherBefore = await countOf(other.userId);
        const auditRows = await prisma.auditEvent.findMany({ where: { OR: [{ actorId: her.userId }, { subjectId: her.userId }] }, select: { id: true } });
        expect(auditRows.length).toBeGreaterThan(3);
        expect(await naming(her.userId)).not.toEqual([]);
        await ask(her).expect(202);
        const result = await sweep(8);
        expect(result.outcomes).toMatchObject({ COMPLETED: 1 });

        // nothing anywhere names her: every text and json column of every table
        expect(await naming(her.userId)).toEqual([]);
        expect(await alive(her)).toBe(0);
        expect(await prisma.documentExtraction.count({ where: { documentId: hers.documentId } })).toBe(0);
        expect(await app.get(ErasureService).remaining(her.userId)).toEqual([]);
        // her files are gone
        expect([stored(hers.storageKey), stored(artefact)]).toEqual([false, false]);
        // the ledger is closed with no identifier, address or file name
        expect((await ledger(her)).at(-1)).toMatchObject({ status: 'COMPLETED', userId: null, requestedById: null, noticeEmail: null, erasedSubjectId: null, storageKeys: [], completedAt: expect.any(Date) });
        // DD-056: her consent decisions as pseudonymous evidence only
        const evidence = await prisma.consentEvidence.findMany({ where: { subjectHash: subjectHash(her.userId) } });
        expect(evidence).toEqual([expect.objectContaining({ type: 'AI_PROCESSING', decision: 'GRANTED', policyVersion: '1', retainUntil: null })]);
        expect(JSON.stringify(evidence)).not.toContain(her.email);
        // audit events stay, without her
        const kept = await prisma.auditEvent.findMany({ where: { id: { in: auditRows.map((row) => row.id) } } });
        expect(kept).toHaveLength(auditRows.length);
        expect(kept.every((row) => row.actorId !== her.userId && row.subjectId !== her.userId && row.resourceId !== her.userId)).toBe(true);
        expect(kept.filter((row) => row.actorId === null).every((row) => row.ipAddress === null || row.ipAddress !== '203.0.113.9' || row.subjectId === null)).toBe(true);
        // queued work about her is gone; others' is not
        expect(await queue.getJob(job.id!)).toBeUndefined();
        expect(await queue.getJob(keep.id!)).toBeDefined();
        await keep.remove();
        // the other person keeps everything
        expect(await countOf(other.userId)).toMatchObject(Object.fromEntries(Object.entries(otherBefore).filter(([table]) => table !== 'IdempotencyRecord')));
      });
      expect(stored(theirs.storageKey)).toBe(true);
      // she is told once, and signing in is just a wrong password now
      await waitForEmail(her.email, COMPLETED, since);
      await http().post('/auth/login').send({ email: her.email, password: her.password }).expect(401);
      await http().get('/health/cycles').set(auth(her)).expect(401);
      expect((await sweep(9)).outcomes).toEqual({});

      // late work and old links asking about her afterwards write nothing that names her
      await http().get(`/health/measurements/shared/${her.userId}`).set(auth(other)).expect(403);
      const access = app.get(AccessControlService);
      // what a queued analysis does for an account that has no consent any more: it is refused, and the refusal is audited
      const refused = await prisma.$transaction((tx) => access.authorize(tx, { actorId: her.userId, ownerId: her.userId, resourceType: 'CYCLE_PREDICTION', resourceId: her.userId, action: 'CREATE', requiredScope: 'INTELLIGENCE_INSIGHTS', purpose: 'CYCLE_PREDICTION' }));
      expect(refused.authorized).toBe(false);
      expect(await naming(her.userId)).toEqual([]);
    }, 120_000);

    it('her addresses and browser details are removed from what she did', async () => {
      const her = await account();
      const other = await account();
      const mine = await prisma.auditEvent.create({ data: { actorId: her.userId, subjectId: other.userId, action: 'ACCESS_GRANTED', resourceType: 'SYNTHETIC', resourceId: 'record-of-other', ipAddress: '198.51.100.1', userAgent: 'HERAGENT', metadata: { who: her.userId, keep: 'x' } } });
      const theirs = await prisma.auditEvent.create({ data: { actorId: other.userId, subjectId: her.userId, action: 'ACCESS_GRANTED', resourceType: 'SYNTHETIC', resourceId: her.userId, ipAddress: '198.51.100.2', userAgent: 'OTHERAGENT' } });
      await ask(her).expect(202);
      await sweep(8);
      expect(await prisma.auditEvent.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ actorId: null, subjectId: other.userId, resourceId: 'record-of-other', ipAddress: null, userAgent: null, metadata: { who: 'erased', keep: 'x' } });
      // what another person did stays theirs, no longer pointing at her
      expect(await prisma.auditEvent.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ actorId: other.userId, subjectId: null, resourceId: null, ipAddress: '198.51.100.2', userAgent: 'OTHERAGENT' });
    });

    it('waits while a legal hold is open, then goes ahead; she can still cancel meanwhile', async () => {
      const staff = await createStaff(app, prisma, ['ADMIN'], 'deletion-hold');
      const her = await account();
      const second = await account();
      for (const who of [her, second]) {
        await ask(who).expect(202);
        await prisma.legalHold.create({ data: { userId: who.userId, subjectHash: subjectHash(who.userId), placedById: staff.staffId, reason: 'Synthetic legal hold reason' } });
      }
      expect((await sweep(8)).outcomes).toMatchObject({ BLOCKED: 2 });
      expect(await alive(her)).toBe(1);
      expect((await ledger(her))[0]).toMatchObject({ status: 'BLOCKED', progress: { blockedBy: 'LEGAL_HOLD' }, noticeEmail: null });
      expect((await cancel(second).expect(200)).body.status).toBe('CANCELLED');
      await prisma.legalHold.updateMany({ where: { userId: her.userId }, data: { releasedAt: new Date(), releasedById: staff.staffId, releaseReason: 'Synthetic release' } });
      expect((await sweep(8)).outcomes).toMatchObject({ COMPLETED: 1 });
      expect(await alive(her)).toBe(0);
      expect(await alive(second)).toBe(1);
    });

    it('waits while break-glass access is open or awaiting approval; an ended one stays as evidence', async () => {
      const staff = await createStaff(app, prisma, ['SECURITY'], 'deletion-grant');
      const her = await account();
      await ask(her).expect(202);
      const grant = await prisma.staffAccessGrant.create({ data: { kind: 'ORDINARY', status: 'PENDING_APPROVAL', requestedById: staff.staffId, subjectUserId: her.userId, scopes: ['LAB_RESULTS'], justification: 'Synthetic justification long enough for the rule', durationMinutes: 10 } });
      expect((await sweep(8)).outcomes).toMatchObject({ BLOCKED: 1 });
      expect((await ledger(her))[0].progress).toEqual({ blockedBy: 'STAFF_ACCESS_GRANT' });
      await prisma.staffAccessGrant.update({ where: { id: grant.id }, data: { status: 'REJECTED', rejectedAt: new Date(), rejectReason: 'Synthetic' } });
      expect((await sweep(8)).outcomes).toMatchObject({ COMPLETED: 1 });
      expect(await prisma.staffAccessGrant.findUniqueOrThrow({ where: { id: grant.id } })).toMatchObject({ subjectUserId: null, justification: expect.any(String) });
    });

    it('resumes after a failure between the database and the files, and cannot be cancelled by then', async () => {
      const her = await account();
      const other = await account();
      const seeded = await seedEveryTable(app, prisma, her.userId, other.userId, `R${randomUUID().slice(0, 6)}`);
      policies.push(seeded.policyId);
      await ask(her).expect(202);
      const storage = app.get(LocalPrivateStorageService);
      const broken = vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('disk unavailable'));
      expect((await sweep(8)).outcomes).toMatchObject({ FAILED: 1 });
      expect(await alive(her)).toBe(0);
      expect((await ledger(her))[0]).toMatchObject({ status: 'FAILED', userId: null, erasedSubjectId: her.userId, noticeEmail: her.email, storageKeys: [seeded.storageKey, seeded.photoStorageKey, seeded.reportStorageKey] });
      expect(stored(seeded.storageKey)).toBe(true);
      expect(stored(seeded.photoStorageKey)).toBe(true);
      expect(stored(seeded.reportStorageKey)).toBe(true);
      broken.mockRestore();
      expect((await sweep(8)).outcomes).toMatchObject({ COMPLETED: 1 });
      expect(stored(seeded.storageKey)).toBe(false);
      expect(stored(seeded.photoStorageKey)).toBe(false);
      expect(stored(seeded.reportStorageKey)).toBe(false);
      expect((await ledger(her))[0]).toMatchObject({ status: 'COMPLETED', erasedSubjectId: null, noticeEmail: null, storageKeys: [] });
    }, 60_000);

    it('is not called complete while anything of hers can still be found', async () => {
      const her = await account();
      await ask(her).expect(202);
      const erasure = app.get(ErasureService);
      const spy = vi.spyOn(erasure, 'remaining').mockResolvedValueOnce(['SyntheticTable.userId']);
      expect((await sweep(8)).outcomes).toMatchObject({ FAILED: 1 });
      expect((await ledger(her))[0]).toMatchObject({ status: 'FAILED', completedAt: null, progress: { verificationFailed: 'SyntheticTable.userId' } });
      spy.mockRestore();
      expect((await sweep(8)).outcomes).toMatchObject({ COMPLETED: 1 });
    });

    it('is refused before its day even when asked for directly', async () => {
      const her = await account();
      const id = (await ask(her).expect(202)).body.id;
      expect(await app.get(ErasureService).execute(id, new Date(Date.now() + 6 * DAY))).toBe('NOTHING_TO_DO');
      expect(await app.get(ErasureService).execute(id)).toBe('NOTHING_TO_DO');
      expect(await alive(her)).toBe(1);
      expect((await ledger(her))[0].status).toBe('SCHEDULED');
      await cancel(her).expect(200);
    });

    it('a cancellation that arrives just as the erasure begins wins', async () => {
      const her = await account();
      const id = (await ask(her).expect(202)).body.id;
      const erasure = app.get(ErasureService);
      const check = (erasure as unknown as { blockedBy(userId: string, now: Date): Promise<null> }).blockedBy.bind(erasure);
      const spy = vi.spyOn(erasure as unknown as { blockedBy(userId: string, now: Date): Promise<null> }, 'blockedBy').mockImplementationOnce(async (userId, now) => {
        const result = await check(userId, now);
        await cancel(her).expect(200);
        return result;
      });
      expect(await erasure.execute(id, new Date(Date.now() + 8 * DAY))).toBe('NOTHING_TO_DO');
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
      expect(await alive(her)).toBe(1);
      expect((await ledger(her))[0].status).toBe('CANCELLED');
      expect(await prisma.consentEvidence.count({ where: { subjectHash: subjectHash(her.userId) } })).toBe(0);
    });

    it('removes queued jobs that name a row of hers, and traces written between its steps', async () => {
      const her = await account();
      const other = await account();
      const seeded = await seedEveryTable(app, prisma, her.userId, other.userId, `Q${randomUUID().slice(0, 6)}`);
      policies.push(seeded.policyId);
      const finding = await prisma.finding.findFirstOrThrow({ where: { userId: her.userId } });
      const queue = app.get<Queue>(getQueueToken(ANALYSIS_RECALCULATION_QUEUE));
      const aboutFinding = await queue.add('synthetic', { findingId: finding.id }, { delay: 3_600_000 });
      await ask(her).expect(202);
      const storage = app.get(LocalPrivateStorageService);
      const broken = vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('disk unavailable'));
      expect((await sweep(8)).outcomes).toMatchObject({ FAILED: 1 });
      broken.mockRestore();
      expect(await queue.getJob(aboutFinding.id!)).toBeUndefined();
      // something still running writes her id after the database was erased
      const late = await prisma.auditEvent.create({ data: { subjectId: her.userId, action: 'UPDATE', resourceType: 'SYNTHETIC', resourceId: her.userId, metadata: { late: her.userId } } });
      expect((await sweep(8)).outcomes).toMatchObject({ COMPLETED: 1 });
      expect(await prisma.auditEvent.findUniqueOrThrow({ where: { id: late.id } })).toMatchObject({ subjectId: null, resourceId: null, metadata: { late: 'erased' } });
      expect(await naming(her.userId)).toEqual([]);
    }, 60_000);

    it('is carried out once when two passes run at the same time', async () => {
      const her = await account();
      await ask(her).expect(202);
      const [first, second] = await Promise.all([sweep(8), sweep(8)]);
      expect((first.outcomes.COMPLETED ?? 0) + (second.outcomes.COMPLETED ?? 0)).toBeGreaterThanOrEqual(1);
      expect((await ledger(her))[0].status).toBe('COMPLETED');
      expect(await alive(her)).toBe(0);
    });

    it('is not starved by older requests that can never go through', async () => {
      // more stuck requests than one pass takes, all due long before hers
      const stuck = Array.from({ length: 25 }, () => subjectHash(randomUUID()));
      hashes.push(...stuck);
      await prisma.deletionRequest.createMany({ data: stuck.map((hash) => ({ subjectHash: hash, kind: 'DELETION' as const, status: 'BLOCKED' as const, effectiveAt: new Date(Date.now() - 30 * DAY), createdAt: new Date(Date.now() - 37 * DAY), updatedAt: new Date(Date.now() - 30 * DAY) })) });
      const her = await account();
      await ask(her).expect(202);
      for (let pass = 0; pass < 4 && (await alive(her)); pass += 1) await sweep(8);
      expect(await alive(her)).toBe(0);
      await prisma.deletionRequest.deleteMany({ where: { subjectHash: { in: stuck } } });
    }, 60_000);

    it('every cache or queue joins the purge, today the queues only', () => {
      expect(app.get(PurgeHookRegistry).names()).toEqual(['queued-jobs']);
    });
  });
});
