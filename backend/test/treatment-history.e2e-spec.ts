import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * MED-040 (M2.2): the treatment history keeps ended medications and
 * user-reported procedures and treatments, with provenance; ending a
 * medication is a status change that keeps the record and its prior state.
 */
describe('Treatment history (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let token: string;

  const bearer = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    token = (await login(app, account)).accessToken;
  }, 60_000);

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: userId } });
    } finally {
      await app?.close();
    }
  });

  it('keeps ended medications, procedures and treatments in the history with provenance', async () => {
    const created = await request(app.getHttpServer())
      .post('/health/medications')
      .set(bearer())
      .send({ name: 'Letrozole', startedAt: '2026-09-01T00:00:00.000Z' })
      .expect(201);
    const medicationId = created.body.id as string;

    const ended = await request(app.getHttpServer())
      .patch(`/health/medications/${medicationId}`)
      .set(bearer())
      .send({ status: 'COMPLETED', endedAt: '2026-10-01T00:00:00.000Z' })
      .expect(200);
    expect(ended.body).toMatchObject({ status: 'COMPLETED', revision: 2, edited: true, corrected: false });

    for (const type of ['PROCEDURE', 'TREATMENT']) {
      await request(app.getHttpServer())
        .post('/health/events')
        .set(bearer())
        .send({ type, title: `${type.toLowerCase()} record`, occurredAt: '2026-09-15T10:00:00.000Z' })
        .expect(201);
    }

    // Nothing is deleted on a status change: the ended medication is still listed.
    const medications = await request(app.getHttpServer()).get('/health/medications').set(bearer()).expect(200);
    const listed = (medications.body as Array<{ id: string }>).find((item) => item.id === medicationId);
    expect(listed).toMatchObject({
      status: 'COMPLETED',
      endedAt: '2026-10-01T00:00:00.000Z',
      provenance: { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', inputChannel: 'FORM' },
    });

    // The prior state is kept, labelled as a status change rather than a correction.
    const history = await request(app.getHttpServer())
      .get(`/health/records/medications/${medicationId}/revisions`)
      .set(bearer())
      .expect(200);
    expect(history.body.revisions).toHaveLength(1);
    // The database lists the columns that changed: an end given for the first time also records its precision and
    // capture source (M2.8). It is still a status change, not a correction.
    expect(history.body.revisions[0]).toMatchObject({ reasonCode: 'STATUS_CHANGE', changedFields: ['endedAt', 'endedPrecision', 'endedTimeZoneSource', 'status'] });
    expect(history.body.revisions[0].snapshot).toMatchObject({ status: 'ACTIVE', endedAt: null });

    const timeline = await request(app.getHttpServer()).get('/health/timeline').set(bearer()).expect(200);
    const items = timeline.body.data as Array<{ type: string; summary: string | null; provenance: { informationClass: string }; revision: unknown }>;

    const medicationEnded = items.find((item) => item.type === 'MEDICATION_ENDED');
    expect(medicationEnded).toMatchObject({
      provenance: { informationClass: 'USER_REPORTED' },
      revision: { revision: 2, edited: true, corrected: false },
    });

    for (const type of ['PROCEDURE', 'TREATMENT']) {
      const event = items.find((item) => item.type === 'HEALTH_EVENT' && item.summary?.startsWith(type));
      expect(event, type).toMatchObject({
        provenance: { informationClass: 'USER_REPORTED' },
        revision: { revision: 1, edited: false, corrected: false, lastCorrectedAt: null },
      });
    }
  });
});
