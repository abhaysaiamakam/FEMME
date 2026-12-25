import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../../../generated/prisma/client.js';
import { JsonLogger } from '../../../observability/json-logger.js';
import { IdentityService, REGISTRATION_ACCEPTED } from '../identity.service.js';

vi.mock('argon2', () => ({
  argon2id: 2,
  hash: vi.fn().mockResolvedValue('$argon2id$synthetic-hash'),
}));

import * as argon2 from 'argon2';

describe('IdentityService.register (enumeration-safe)', () => {
  let prisma: { user: { findUnique: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> } };
  let verification: { issue: ReturnType<typeof vi.fn> };
  let service: IdentityService;
  let logs: string[];

  const dto = { email: ' New.User@Femme.test ', password: 'Synthetic-Password-123' };

  beforeEach(() => {
    vi.mocked(argon2.hash).mockClear();
    prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'user-1', email: 'new.user@femme.test' }),
      },
    };
    verification = { issue: vi.fn().mockResolvedValue(undefined) };
    service = new IdentityService(prisma as never, verification as never);
    logs = [];
    Logger.overrideLogger(new JsonLogger({ level: 'verbose', write: (line) => logs.push(line) }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Logger.overrideLogger(true);
  });

  it('creates a pending account, normalises the email and sends verification', async () => {
    await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);

    expect(prisma.user.create).toHaveBeenCalledWith({
      data: { email: 'new.user@femme.test', passwordHash: '$argon2id$synthetic-hash', status: 'PENDING_VERIFICATION' },
      select: { id: true, email: true },
    });
    expect(verification.issue).toHaveBeenCalledWith('user-1', 'new.user@femme.test');
  });

  it('returns the identical response for an existing email, after the same hashing work', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'existing' });

    await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);

    expect(argon2.hash).toHaveBeenCalledOnce();
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(verification.issue).not.toHaveBeenCalled();
  });

  it('treats a concurrent duplicate (P2002) as an existing account', async () => {
    prisma.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }),
    );

    await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);
    expect(verification.issue).not.toHaveBeenCalled();
  });

  it('still fails loudly on unexpected database errors', async () => {
    prisma.user.create.mockRejectedValue(new Error('database unavailable'));

    await expect(service.register(dto)).rejects.toThrow('database unavailable');
  });

  it('does not reveal verification email failures and logs them without the address', async () => {
    verification.issue.mockRejectedValue(new Error('SMTP connection refused'));

    await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);
    await new Promise((resolve) => setImmediate(resolve));

    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('Verification email could not be issued');
    expect(logs[0]).not.toContain('new.user@femme.test');
  });

  it('does not wait for SMTP before responding', async () => {
    let release!: () => void;
    verification.issue.mockReturnValue(new Promise<void>((resolve) => (release = resolve)));

    await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);
    release();
  });

  describe('in a demonstration copy that sends no email', () => {
    it('makes the account ready at once, sends nothing and answers the same', async () => {
      vi.stubEnv('FEMME_DEMO', 'on'); vi.stubEnv('FEMME_DEMO_NO_EMAIL', 'on');
      await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);
      expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({ status: 'ACTIVE', emailVerifiedAt: expect.any(Date) });
      expect(verification.issue).not.toHaveBeenCalled();
    });

    it.each([['', 'on'], ['off', 'on'], ['on', ''], ['on', 'yes']])('asks for the email everywhere else (demo %j, no email %j)', async (demo, noEmail) => {
      vi.stubEnv('FEMME_DEMO', demo); vi.stubEnv('FEMME_DEMO_NO_EMAIL', noEmail);
      await service.register(dto);
      const data = prisma.user.create.mock.calls[0][0].data;
      expect(data.status).toBe('PENDING_VERIFICATION'); expect(data).not.toHaveProperty('emailVerifiedAt');
      expect(verification.issue).toHaveBeenCalledTimes(1);
    });

    it('never changes an account that is already there', async () => {
      vi.stubEnv('FEMME_DEMO', 'on'); vi.stubEnv('FEMME_DEMO_NO_EMAIL', 'on');
      prisma.user.findUnique.mockResolvedValue({ id: 'user-0' });
      await expect(service.register(dto)).resolves.toEqual(REGISTRATION_ACCEPTED);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });
});
