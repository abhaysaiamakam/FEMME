import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus } from '../src/generated/prisma/client.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { ACCESS_PURPOSES, type AccessPurpose } from '../src/modules/access-control/constants/access-purposes.js';
import { ConsentPolicyLifecycleService } from '../src/modules/consent/consent-policy-lifecycle.service.js';
import { CONSENT_PURPOSE_LIST } from '../src/modules/consent/consent-purposes.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { withEnvironment } from './helpers/scratch-database.js';
import { expectDbError } from './helpers/db-error.js';

/**
 * Consent centre (CON-004, IDN-015, M1.3): purposes, policy text and version,
 * decision state, history, grant/withdraw/re-consent, unavailable features,
 * agreement with server-side enforcement, isolation between users, and the
 * production rule that placeholder text is never served.
 */
describe('Consent centre (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let access: AccessControlService;
  let lifecycle: ConsentPolicyLifecycleService;

  const policyIds: string[] = [];
  const userIds: string[] = [];

  interface Person {
    userId: string;
    token: string;
  }

  let her: Person;
  let other: Person;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function person(): Promise<Person> {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    return { userId: account.userId, token: (await login(app, account)).accessToken };
  }

  /** A test policy version for a registered purpose (DRAFT or ACTIVE). */
  async function policyFor(
    purposeKey: string,
    status: ConsentPolicyStatus,
    reviewed = false,
  ) {
    const purpose = CONSENT_PURPOSE_LIST.find((entry) => entry.key === purposeKey)!;
    const policy = await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType,
        purposeKey,
        version: `e2e-${randomUUID()}`,
        title: reviewed ? `Reviewed ${purpose.title}` : `E2E ${purpose.title}`,
        summary: 'E2E policy summary.',
        policyText: `E2E policy text for ${purposeKey} ${randomUUID()}.`,
        status,
        effectiveAt: status === ConsentPolicyStatus.ACTIVE ? new Date(Date.now() - 1_000) : null,
        ...(reviewed
          ? {
              reviewStatus: 'LEGALLY_REVIEWED' as const,
              reviewApprovedBy: 'counsel.e2e',
              reviewApprovedAt: new Date(),
              reviewReference: 'LEGAL-E2E',
            }
          : {}),
      },
    });
    policyIds.push(policy.id);
    return policy;
  }

  const centre = async (who: Person) =>
    (await http().get('/consent/centre').set(bearer(who.token)).expect(200)).body as {
      purposes: Array<Record<string, any>>;
      legacyDecisions: unknown[];
    };

  const purposeIn = async (who: Person, key: string) =>
    (await centre(who)).purposes.find((purpose) => purpose.key === key)!;

  const grant = (who: Person, policyId: string) =>
    http().post('/consent/grant').set(bearer(who.token)).send({ policyId, accepted: true });

  const authorizeOwner = (userId: string, purpose: AccessPurpose) =>
    prisma.$transaction((tx) =>
      access.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'CONSENT_CENTRE_E2E',
        resourceId: `resource-${userId}`,
        action: 'READ',
        requiredScope: 'REPRODUCTIVE_HEALTH',
        purpose,
      }),
    );

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    access = app.get(AccessControlService);
    lifecycle = app.get(ConsentPolicyLifecycleService);

    // Remove leftovers of earlier runs so test policies are the only active ones.
    await prisma.consentPolicy.deleteMany({
      where: { version: { startsWith: 'e2e-' }, decisions: { none: {} }, purposeKey: { in: CONSENT_PURPOSE_LIST.map((p) => p.key) } },
    });

    her = await person();
    other = await person();
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.consentPolicy.deleteMany({ where: { id: { in: policyIds } } });
    } finally {
      await app?.close();
    }
  });

  it('requires authentication', async () => {
    await http().get('/consent/centre').expect(401);
  });

  it('lists every registered purpose with an accurate state and description', async () => {
    const cycle = await policyFor('CYCLE_PREDICTION', ConsentPolicyStatus.ACTIVE);
    const view = await centre(her);

    expect(view.purposes.map((purpose) => purpose.key)).toEqual(CONSENT_PURPOSE_LIST.map((purpose) => purpose.key));

    for (const purpose of view.purposes) {
      if (purpose.lifecycle === 'PLANNED') {
        expect(purpose.decision.state).toBe('NOT_YET_AVAILABLE');
        expect(purpose.policy).toBeNull();
        expect(purpose.actions.canGrant).toBe(false);
      }

      if (!purpose.gatesAccess) {
        expect(purpose.accessNote).toEqual(expect.any(String));
        expect(purpose.availability.unavailableFeatures).toEqual([]);
      }
    }

    const cycleView = view.purposes.find((purpose) => purpose.key === 'CYCLE_PREDICTION')!;
    expect(cycleView.decision).toMatchObject({ state: 'NOT_GRANTED', authorised: false });
    expect(cycleView.policy).toMatchObject({
      id: cycle.id,
      version: cycle.version,
      policyText: cycle.policyText,
      legallyReviewed: false,
    });
    expect(cycleView.policy.notice).toContain('NOT been legally reviewed');
    expect(cycleView.actions).toMatchObject({ canGrant: true, grantPolicyId: cycle.id, canWithdraw: false });
    expect(cycleView.availability.unavailableFeatures.map((feature: { name: string }) => feature.name)).toContain(
      'Generating cycle and fertile-window predictions',
    );
  });

  it('grants, records the exact text presented, and agrees with enforcement', async () => {
    const view = await purposeIn(her, 'CYCLE_PREDICTION');
    const granted = await grant(her, view.actions.grantPolicyId).expect(201);

    const policy = await prisma.consentPolicy.findUniqueOrThrow({ where: { id: view.actions.grantPolicyId } });
    expect(granted.body.policyContentSha256).toBe(policy.contentSha256);
    expect(policy.contentSha256).toMatch(/^[a-f0-9]{64}$/);

    const text = await http().get(`/consent/policies/${policy.id}`).set(bearer(her.token)).expect(200);
    expect(text.body).toMatchObject({ policyText: policy.policyText, contentSha256: policy.contentSha256, legallyReviewed: false });

    const after = await purposeIn(her, 'CYCLE_PREDICTION');
    expect(after.decision).toMatchObject({ state: 'GRANTED', authorised: true });
    expect(after.availability.unavailableFeatures).toEqual([]);
    expect(after.actions).toMatchObject({ canGrant: false, canWithdraw: true, withdrawDecisionId: granted.body.id });

    expect(await authorizeOwner(her.userId, 'CYCLE_PREDICTION')).toMatchObject({ authorized: true });
  });

  it('withdraws: features become unavailable, enforcement denies, history is append-only', async () => {
    const before = await purposeIn(her, 'CYCLE_PREDICTION');
    await http().post(`/consent/${before.actions.withdrawDecisionId}/withdraw`).set(bearer(her.token)).expect(201);

    const after = await purposeIn(her, 'CYCLE_PREDICTION');
    expect(after.decision).toMatchObject({ state: 'WITHDRAWN', authorised: false });
    expect(after.availability.unavailableFeatures.length).toBeGreaterThan(0);
    expect(after.history.map((entry: { status: string }) => entry.status)).toEqual(['WITHDRAWN', 'GRANTED']);

    expect(await authorizeOwner(her.userId, 'CYCLE_PREDICTION')).toEqual({ authorized: false, reason: 'CONSENT_NOT_GRANTED' });

    // The original grant row is untouched and cannot be rewritten.
    await expectDbError(
      prisma.healthConsent.update({ where: { id: before.actions.withdrawDecisionId }, data: { status: 'WITHDRAWN' } }),
    /append-only/);
  });

  it('requires re-consent when a new policy version is activated, and keeps the old text readable', async () => {
    const v1 = (await purposeIn(her, 'CYCLE_PREDICTION')).policy;
    await grant(her, v1.id).expect(201);

    const v2 = await policyFor('CYCLE_PREDICTION', ConsentPolicyStatus.DRAFT);
    await lifecycle.activatePolicy(v2.id);

    const pending = await purposeIn(her, 'CYCLE_PREDICTION');
    expect(pending.decision).toMatchObject({ state: 'RECONSENT_REQUIRED', authorised: false });
    expect(pending.actions).toMatchObject({ canGrant: true, grantPolicyId: v2.id });
    expect(await authorizeOwner(her.userId, 'CYCLE_PREDICTION')).toEqual({ authorized: false, reason: 'RECONSENT_REQUIRED' });

    // She can still read the retired text she agreed to; others cannot.
    await http().get(`/consent/policies/${v1.id}`).set(bearer(her.token)).expect(200);
    await http().get(`/consent/policies/${v1.id}`).set(bearer(other.token)).expect(404);

    await grant(her, v2.id).expect(201);
    const regranted = await purposeIn(her, 'CYCLE_PREDICTION');
    expect(regranted.decision.state).toBe('GRANTED');
    expect(regranted.history.map((entry: { policyVersion: string }) => entry.policyVersion)).toEqual([
      v2.version,
      v1.version,
      v1.version,
      v1.version,
    ]);
  });

  it('shows expiry', async () => {
    const decisionId = (await purposeIn(her, 'CYCLE_PREDICTION')).actions.withdrawDecisionId;
    await prisma.healthConsent.update({ where: { id: decisionId }, data: { expiresAt: new Date(Date.now() - 1_000) } });

    expect((await purposeIn(her, 'CYCLE_PREDICTION')).decision.state).toBe('EXPIRED');
    expect(await authorizeOwner(her.userId, 'CYCLE_PREDICTION')).toEqual({ authorized: false, reason: 'CONSENT_EXPIRED' });
  });

  it('agrees with AccessControlService for every gating access purpose', async () => {
    const document = await policyFor('DOCUMENT_REVIEW', ConsentPolicyStatus.ACTIVE);
    await grant(her, document.id).expect(201);

    const view = await centre(her);

    for (const [key, accessPurpose] of Object.entries(ACCESS_PURPOSES)) {
      if (!accessPurpose.requiresOwnerConsent) {
        continue;
      }

      const shown = view.purposes.find((purpose) => purpose.key === accessPurpose.consentPurposeKey)!;
      const enforced = await authorizeOwner(her.userId, key as AccessPurpose);
      expect(shown.decision.authorised, key).toBe(enforced.authorized);
    }
  });

  it("never shows or changes another person's decisions", async () => {
    const mine = await centre(her);
    const theirs = await centre(other);

    const myIds = new Set(mine.purposes.flatMap((purpose) => purpose.history.map((entry: { id: string }) => entry.id)));
    expect(myIds.size).toBeGreaterThan(0);
    for (const purpose of theirs.purposes) {
      expect(purpose.history).toEqual([]);
      expect(purpose.decision.currentDecisionId).toBeNull();
    }

    const documentDecision = mine.purposes.find((purpose) => purpose.key === 'DOCUMENT_REVIEW')!.actions.withdrawDecisionId;
    await http().post(`/consent/${documentDecision}/withdraw`).set(bearer(other.token)).expect(404);
    expect((await purposeIn(her, 'DOCUMENT_REVIEW')).decision.state).toBe('GRANTED');

    // Draft text is never exposed.
    const draft = await policyFor('RESEARCH', ConsentPolicyStatus.DRAFT);
    await http().get(`/consent/policies/${draft.id}`).set(bearer(her.token)).expect(404);
  });

  it('in production never serves placeholder text, and serves reviewed text', async () => {
    const placeholder = await policyFor('AI_HEALTH_ASSISTANCE', ConsentPolicyStatus.ACTIVE);

    await withEnvironment({ NODE_ENV: 'production' }, async () => {
      const view = await purposeIn(her, 'AI_HEALTH_ASSISTANCE');
      expect(view.policy).toBeNull();
      expect(view.decision.state).toBe('NO_ACTIVE_POLICY');
      await grant(her, placeholder.id).expect(404);

      const policies = await http().get('/consent/policies').set(bearer(her.token)).expect(200);
      expect(policies.body.every((policy: { reviewStatus: string }) => policy.reviewStatus === 'LEGALLY_REVIEWED')).toBe(true);
    });

    const reviewed = await policyFor('AI_HEALTH_ASSISTANCE', ConsentPolicyStatus.DRAFT, true);
    await lifecycle.activatePolicy(reviewed.id);

    await withEnvironment({ NODE_ENV: 'production' }, async () => {
      const view = await purposeIn(her, 'AI_HEALTH_ASSISTANCE');
      expect(view.policy).toMatchObject({ id: reviewed.id, legallyReviewed: true, notice: null });
      await grant(her, reviewed.id).expect(201);
      expect((await purposeIn(her, 'AI_HEALTH_ASSISTANCE')).decision.state).toBe('GRANTED');
    });
  });

  it('never authorises against a retired version when grant and activation race', async () => {
    for (let round = 0; round < 5; round += 1) {
      const current = await policyFor('ANALYTICS', ConsentPolicyStatus.DRAFT);
      await lifecycle.activatePolicy(current.id);
      const next = await policyFor('ANALYTICS', ConsentPolicyStatus.DRAFT);

      const [granted] = await Promise.all([grant(other, current.id), lifecycle.activatePolicy(next.id)]);
      expect([201, 404]).toContain(granted.status);

      const check = await prisma.$transaction((tx) =>
        app.get(AccessControlService).authorize(tx, {
          actorId: other.userId,
          ownerId: other.userId,
          resourceType: 'CONSENT_RACE_E2E',
          resourceId: `race-${round}`,
          action: 'READ',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'ANALYTICS',
        }),
      );
      expect(check.authorized).toBe(false);
    }

  });
});
