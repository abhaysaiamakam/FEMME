import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import * as argon2 from 'argon2';
import request from 'supertest';

import type { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { StaffAccountStatus, type StaffRole } from '../../src/generated/prisma/client.js';
import { MfaCryptoService } from '../../src/modules/authentication/mfa/mfa-crypto.service.js';
import { generateTotpSecret, hotp, totpStep } from '../../src/modules/authentication/mfa/totp.js';
import { staffMfaDomain } from '../../src/modules/staff/staff-auth.service.js';
import { registerTestStaff } from './staff-cleanup.js';

export interface TestStaff {
  staffId: string;
  email: string;
  password: string;
  secret: Buffer;
  token: string;
}

export function staffCode(secret: Buffer, offsetSteps = 0): string {
  return hotp(secret, totpStep(Date.now()) + offsetSteps);
}

/**
 * An ACTIVE staff account with an enrolled TOTP factor and the given roles,
 * created directly (the invitation flow has its own tests), then signed in
 * through the real POST /staff/auth/login. Every account is registered for
 * teardown (`removeTestStaff` in the suite's afterAll, TD-58).
 */
export async function createStaff(
  app: INestApplication,
  prisma: PrismaService,
  roles: StaffRole[],
  label = 'staff',
): Promise<TestStaff> {
  const email = `${label}.${randomUUID()}@staff.femme.test`;
  const password = `Staff-E2E-${randomUUID()}`;
  const secret = generateTotpSecret();

  const staff = await prisma.staffAccount.create({
    data: {
      email,
      displayName: `E2E ${label}`,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      status: StaffAccountStatus.ACTIVE,
    },
  });
  // Registered before anything else can fail, so afterAll always removes it (TD-58).
  registerTestStaff(staff.id);

  await prisma.staffAccount.update({
    where: { id: staff.id },
    data: {
      mfaSecretCiphertext: app.get(MfaCryptoService).encryptSecret(secret, staffMfaDomain(staff.id)),
      mfaEnabledAt: new Date(),
    },
  });

  for (const role of roles) {
    await prisma.staffRoleAssignment.create({
      data: { staffId: staff.id, role, reason: 'E2E fixture role assignment' },
    });
  }

  const token = await staffLogin(app, prisma, { staffId: staff.id, email, password, secret });
  return { staffId: staff.id, email, password, secret, token };
}

/** Signs in with a fresh TOTP step (replay protection is tested separately). */
export async function staffLogin(
  app: INestApplication,
  prisma: PrismaService,
  staff: { staffId: string; email: string; password: string; secret: Buffer },
): Promise<string> {
  await prisma.staffAccount.update({ where: { id: staff.staffId }, data: { mfaLastUsedStep: null } });

  const response = await request(app.getHttpServer())
    .post('/staff/auth/login')
    .send({ email: staff.email, password: staff.password, code: staffCode(staff.secret) })
    .expect(200);

  return response.body.accessToken as string;
}

export const staffBearer = (token: string) => ({ Authorization: `Bearer ${token}` });
