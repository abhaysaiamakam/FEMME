import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { Prisma } from '../../../generated/prisma/client.js';
import { ProfileSectionsController } from '../sections/profile-sections.controller.js';
import { ProfileSectionsService } from '../sections/profile-sections.service.js';
import { ASSERTION_SCOPES, SECTIONS } from '../sections/section-definitions.js';

/** Section rules (plan §3.3–3.8) as the API applies them before the database does. */
describe('ProfileSectionsService rules', () => {
  const service = new ProfileSectionsService({} as never, {} as never, {} as never, {} as never);
  const prepare = (key: keyof typeof SECTIONS, dto: Record<string, unknown>, existing: Record<string, unknown> | null = null) =>
    (service as unknown as { prepare(def: unknown, dto: unknown, existing: unknown): Record<string, unknown> }).prepare(SECTIONS[key], dto, existing);

  it('stores partial dates as an aligned civil date plus precision', () => {
    const data = prepare('pregnancies', { status: 'ENDED', startedOn: { value: '2019-03', precision: 'MONTH' }, endedOn: { value: null, precision: 'UNKNOWN' } });
    expect((data.startedOn as Date).toISOString()).toBe('2019-03-01T00:00:00.000Z');
    expect(data).toMatchObject({ startedPrecision: 'MONTH', endedOn: null, endedPrecision: 'UNKNOWN' });
  });

  it.each([
    ['ongoing with an outcome', 'pregnancies', { status: 'ONGOING', outcome: 'LIVE_BIRTH' }],
    ['OTHER without detail', 'pregnancies', { status: 'ENDED', outcome: 'OTHER' }],
    ['delivery mode without a birth', 'pregnancies', { status: 'ENDED', outcome: 'MISCARRIAGE', deliveryMode: 'CAESAREAN' }],
    ['MIXED for one baby', 'pregnancies', { status: 'ENDED', outcome: 'MIXED', plurality: 1 }],
    ['an end before the start', 'pregnancies', { status: 'ENDED', startedOn: { value: '2020-05', precision: 'MONTH' }, endedOn: { value: '2020-04', precision: 'MONTH' } }],
    ['a current method with an end', 'contraception', { method: 'IMPLANT', isCurrent: true, startedOn: { value: null, precision: 'UNKNOWN' }, endedOn: { value: '2021', precision: 'YEAR' } }],
    ['an ended method without an end', 'contraception', { method: 'IMPLANT', isCurrent: false, startedOn: { value: null, precision: 'UNKNOWN' } }],
    ['an OTHER method without detail', 'contraception', { method: 'OTHER', isCurrent: true, startedOn: { value: null, precision: 'UNKNOWN' } }],
    ['menarche as age and date', 'reproductive-history', { menarcheAgeYears: 12, menarcheOn: { value: '2006', precision: 'YEAR' } }],
    ['sleep outside half-hour steps', 'lifestyle', { typicalSleepHours: 7.2 }],
    ['an unknown goal key', 'goals', { goalKey: 'LOSE_10_KG' }],
    ['a custom goal without text', 'goals', { goalKey: 'OTHER' }],
    ['a catalogue goal with text', 'goals', { goalKey: 'STAY_ACTIVE', customText: 'x' }],
    ['an OTHER relative without detail', 'family-history', { relative: 'OTHER', conditionText: 'x' }],
  ] as const)('refuses %s', (_label, key, dto) => {
    expect(() => prepare(key, dto)).toThrow(BadRequestException);
  });

  it('sets the outcome basis from the outcome, never from anything else', () => {
    expect(prepare('pregnancies', { status: 'ENDED', outcome: 'UNDISCLOSED' }).outcomeBasis).toBe('STATED');
    expect(prepare('pregnancies', { status: 'ENDED' })).not.toHaveProperty('outcomeBasis');
    const existing = { status: 'ENDED', outcome: 'LIVE_BIRTH', outcomeBasis: 'STATED', plurality: 1 };
    expect(prepare('pregnancies', { outcome: null, revisionReason: 'USER_CORRECTION' }, existing).outcomeBasis).toBeNull();
  });

  it('refuses changes that need an explicit correction', () => {
    const ended = { status: 'ENDED', outcome: 'LIVE_BIRTH', outcomeBasis: 'STATED', plurality: 1 };
    expect(() => prepare('pregnancies', { outcome: 'STILLBIRTH' }, ended)).toThrow(ConflictException);
    expect(() => prepare('pregnancies', { status: 'ONGOING', outcome: null }, { status: 'ENDED' })).toThrow(ConflictException);
    expect(() => prepare('contraception', { isCurrent: true, endedOn: null }, { method: 'IMPLANT', isCurrent: false, endedPrecision: 'UNKNOWN' })).toThrow(ConflictException);

    const mixed = { status: 'ENDED', outcome: 'MIXED', outcomeBasis: 'STATED', plurality: 2 };
    expect(() => prepare('pregnancies', { plurality: 1 }, mixed)).toThrow(ConflictException);
    expect(prepare('pregnancies', { plurality: 1, outcome: 'LIVE_BIRTH', revisionReason: 'USER_CORRECTION' }, mixed)).toMatchObject({ plurality: 1, outcome: 'LIVE_BIRTH' });
  });

  it('maps database refusals to client errors without leaking data', () => {
    const dbError = (code: string, message: string) =>
      new Prisma.PrismaClientKnownRequestError('x', {
        code: 'P2039',
        clientVersion: 'test',
        meta: { driverAdapterError: { cause: { originalCode: code, originalMessage: message } } },
      });
    const map = (error: unknown) => (service as unknown as { mapDatabaseError(e: unknown): never }).mapDatabaseError(error);

    expect(() => map(dbError('23505', 'duplicate key value'))).toThrow(ConflictException);
    expect(() => map(dbError('23503', 'violates foreign key constraint'))).toThrow(/one of your medications/);
    expect(() => map(dbError('23514', 'new row for relation "Pregnancy" violates check constraint "Pregnancy_order"'))).toThrow(/Pregnancy_order/);
    expect(() => map(dbError('23514', 'A goal key is immutable; create a new goal instead'))).toThrow(ConflictException);
  });

  it('never shares goals: the service refuses anyone but the owner before asking access control', async () => {
    const authorize = vi.fn().mockResolvedValue({ authorized: true });
    const findMany = vi.fn().mockResolvedValue([]);
    const tx = { healthGoal: { findMany } };
    const prisma = { $transaction: (fn: (t: unknown) => unknown) => fn(tx) };
    const guarded = new ProfileSectionsService(prisma as never, { authorize } as never, {} as never, {} as never);

    await expect(guarded.list('clinician', 'owner', 'goals')).rejects.toThrow(NotFoundException);
    expect(authorize).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe('section assertion scopes (plan §5.1, amendment 3)', () => {
  it('embeds an assertion in a section response only when the section scope alone covers it', () => {
    for (const definition of Object.values(SECTIONS)) {
      if (definition.assertionSection) expect(ASSERTION_SCOPES[definition.assertionSection]).toEqual([definition.scope]);
    }
  });

  it('reads the medical-history assertion only with conditions, timeline and reproductive-health scopes together', () => {
    expect([...ASSERTION_SCOPES.MEDICAL_HISTORY].sort()).toEqual(['CONDITIONS', 'HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
  });
});

describe('ProfileSectionsController shared routes', () => {
  it('has no shared route for goals', () => {
    const sections = { list: vi.fn(), getSingle: vi.fn(), getOne: vi.fn() };
    const controller = new ProfileSectionsController(sections as never, {} as never);
    const req = { user: { userId: 'clinician', email: 'c@example.test', sessionId: 's' } } as never;

    expect(() => controller.listShared(req, 'owner', 'goals')).toThrow(NotFoundException);
    expect(() => controller.getShared(req, 'goals', 'goal-id')).toThrow(NotFoundException);
    expect(sections.list).not.toHaveBeenCalled();
    expect(sections.getOne).not.toHaveBeenCalled();
  });
});
