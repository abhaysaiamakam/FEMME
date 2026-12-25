import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * TD-39 (M2.6, ADR-055): responses that no other suite reached with a record
 * in them. Each one must carry the markers the typed mappers add; the e2e
 * guard (`helpers/record-markers-check.ts`) also checks every response
 * against the reference rules.
 */
describe('Record markers on otherwise unreached responses (TD-39, e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const userReported = { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', verification: 'UNVERIFIED' };

  async function person() {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    return { id: account.userId, token: (await login(app, account)).accessToken };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterAll(async () => {
    try {
      if (prisma) await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await app?.close();
    }
  });

  it('a shared single section entry (GET /health/profile/shared/:ownerId/:section/:id)', async () => {
    const owner = await person();
    const clinician = await person();
    const allergy = (await http().post('/health/profile/me/allergies').set(bearer(owner.token))
      .send({ substance: 'Latex', category: 'OTHER', assertion: 'SUSPECTED' }).expect(201)).body;
    await prisma.sharePermission.create({
      data: {
        ownerId: owner.id, recipientId: clinician.id, scopes: ['ALLERGIES'], purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'E2E record markers', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(),
      },
    });

    const shared = (await http().get(`/health/profile/shared/${owner.id}/allergies/${allergy.id}`).set(bearer(clinician.token)).expect(200)).body;

    expect(shared).toMatchObject({ id: allergy.id, provenance: userReported, edited: false, corrected: false });
  });

  it('the identity in her overview', async () => {
    const owner = await person();
    await http().put('/health/profile/me').set(bearer(owner.token)).send({ displayName: 'Markers', countryCode: 'IN' }).expect(200);

    const overview = (await http().get('/health/profile/me/overview').set(bearer(owner.token)).expect(200)).body;

    expect(overview.identity).toMatchObject({ displayName: 'Markers', provenance: userReported, edited: false, corrected: false });
  });

  it('the active assertion in her medical history', async () => {
    const owner = await person();
    await http().put('/health/profile/me/sections/medical-history/assertion').set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);

    const history = (await http().get('/health/profile/me/medical-history').set(bearer(owner.token)).expect(200)).body;

    expect(history.assertion).toMatchObject({ kind: 'NONE_KNOWN', provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED' } });
    expect(history.assertion).not.toHaveProperty('corrected');
  });
});
