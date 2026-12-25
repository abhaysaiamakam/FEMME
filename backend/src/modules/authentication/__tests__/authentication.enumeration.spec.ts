import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { DUMMY_PASSWORD_HASH } from '../../identity/dummy-password-hash.js';
import { AuthenticationService } from '../authentication.service.js';

vi.mock('argon2', () => ({ verify: vi.fn().mockResolvedValue(false) }));

import * as argon2 from 'argon2';

describe('AuthenticationService login enumeration resistance', () => {
  it('runs argon2 verification against the dummy hash for unknown emails', async () => {
    const prisma = { user: { findUnique: vi.fn().mockResolvedValue(null) } };
    const service = new AuthenticationService(prisma as never, {} as never, {} as never);

    await expect(
      service.login({ email: 'Nobody@Femme.test', password: 'Synthetic-Password-123' }, {}),
    ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));

    expect(argon2.verify).toHaveBeenCalledWith(DUMMY_PASSWORD_HASH, 'Synthetic-Password-123');
  });

  it('keeps the dummy hash in the argon2id format with registration parameters', () => {
    expect(DUMMY_PASSWORD_HASH).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });
});
