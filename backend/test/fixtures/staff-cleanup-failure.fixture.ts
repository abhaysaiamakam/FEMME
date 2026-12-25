import { writeFileSync } from 'node:fs';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, it } from 'vitest';

import { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { StaffRole } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../helpers/create-test-app.js';
import { removeTestStaff } from '../helpers/staff-cleanup.js';
import { createStaff } from '../helpers/staff-flow.js';

/**
 * Deliberately failing suite (TD-58), run only by test/staff-cleanup.e2e-spec.ts
 * through vitest.staff-cleanup-fixture.config.ts. It creates a staff account,
 * reports its id, and fails; its afterAll must still remove the account.
 */
describe('staff cleanup after a failing test (fixture)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterAll(async () => {
    try {
      if (prisma) await removeTestStaff(prisma);
    } finally {
      await app?.close();
    }
  });

  it('fails after creating a staff account', async () => {
    const staff = await createStaff(app, prisma, [StaffRole.SUPPORT], 'cleanupfixture');
    writeFileSync(process.env.FEMME_STAFF_CLEANUP_FIXTURE_OUT!, staff.staffId);
    throw new Error('Deliberate failure: teardown must still remove the staff account');
  });
});
