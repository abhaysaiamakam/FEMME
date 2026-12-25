import { describe, expect, it, vi } from 'vitest';

import { CheckInSenderService } from '../check-in-sender.service.js';

const SCHEDULED = new Date('2026-03-10T08:00:00.000Z');

/** The sender with its database and notification planning replaced, to see exactly what it decides and records. */
function harness(over: { schedule?: Record<string, unknown>; user?: Record<string, unknown>; outcome?: unknown; occurrence?: Record<string, unknown>; during?: (subject: Record<string, unknown>) => void } = {}) {
  const subject: Record<string, unknown> & { schedule: Record<string, unknown>; user: Record<string, unknown> } = {
    id: 'o1',
    userId: 'u1',
    status: 'PLANNED',
    scheduledFor: SCHEDULED,
    deferUntil: null,
    deferCount: 0,
    ...over.occurrence,
    schedule: { kind: 'WELLBEING', frequency: 'DAILY', daysOfWeek: [], timeOfDay: '08:00', timezone: 'UTC', startsOn: new Date('2026-01-01'), endsOn: null, enabled: true, conditionId: null, ...over.schedule },
    user: { status: 'ACTIVE', deletedAt: null, ...over.user },
  };
  const closed: Array<Record<string, unknown>> = [];
  const wheres: Array<Record<string, unknown>> = [];
  let served = false;
  const prisma = {
    $queryRaw: vi.fn(async () => (served ? [] : ((served = true), [{ id: 'o1' }]))),
    checkInOccurrence: {
      // a snapshot, as the database gives: what changes afterwards is not seen by the sender
      findFirst: vi.fn(async () => ({ ...subject })),
      // like the database: it changes the row only if the row is still as the sender read it
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        wheres.push(where);
        const holds = (Object.keys(where) as string[]).every((key) => subject[key] === where[key]);
        if (holds) {
          closed.push(data);
          Object.assign(subject, data);
        }
        return { count: holds ? 1 : 0 };
      }),
    },
  };
  const plan = vi.fn(async () => {
    over.during?.(subject);
    return over.outcome ?? { planned: true, id: 'n1', dueAt: SCHEDULED };
  });
  const sender = new CheckInSenderService(prisma as never, { plan } as never);
  return { sender, closed, plan, wheres, subject };
}

describe('what the sender records for each answer of notification planning (M8.3 stage B)', () => {
  it.each([
    ['a notice was made', { planned: true, id: 'n', dueAt: SCHEDULED }, { status: 'SENT', reason: null }],
    ['one already exists (a worker stopped before recording it)', { planned: false, reason: 'DUPLICATE' }, { status: 'SENT', reason: null }],
    ['the account is no longer active', { planned: false, reason: 'ACCOUNT_INACTIVE' }, { status: 'CANCELLED', reason: 'ACCOUNT_INACTIVE' }],
    ['it would be later than allowed', { planned: false, reason: 'TOO_LATE' }, { status: 'EXPIRED', reason: 'TOO_LATE' }],
    ['she paused the category', { planned: false, reason: 'PAUSED' }, { status: 'SUPPRESSED', reason: 'PAUSED' }],
    ['she chose no channel', { planned: false, reason: 'NO_CHANNEL' }, { status: 'SUPPRESSED', reason: 'NO_CHANNEL' }],
  ])('when %s', async (_name, outcome, recorded) => {
    const { sender, closed } = harness({ outcome });
    await sender.sendDue(SCHEDULED);
    expect(closed).toEqual([recorded]);
  });

  it('asks for a delay budget of what is left of its time: 24 hours for daily, less its lateness', async () => {
    const { sender, plan } = harness();
    await sender.sendDue(new Date(SCHEDULED.getTime() + 5 * 3_600_000));
    expect(plan).toHaveBeenCalledWith(expect.objectContaining({ maxDelayMs: 19 * 3_600_000, category: 'REMINDERS', type: 'checkin.due', subjectRef: 'o1' }), expect.any(Date));
  });

  it('expires one that is too late without asking planning, whatever she has paused', async () => {
    const { sender, closed, plan } = harness();
    await sender.sendDue(new Date(SCHEDULED.getTime() + 25 * 3_600_000));
    expect(closed).toEqual([{ status: 'EXPIRED', reason: 'TOO_LATE' }]);
    expect(plan).not.toHaveBeenCalled();
  });

  it.each([
    ['a deactivated account', { user: { status: 'DEACTIVATED' } }],
    ['a deleted account', { user: { deletedAt: new Date() } }],
    ['a switched-off schedule', { schedule: { enabled: false } }],
    ['a condition check-in whose condition has gone', { schedule: { kind: 'CONDITION', conditionId: null } }],
    ['a time the schedule does not have', { schedule: { timeOfDay: '09:30' } }],
    ['a time before the schedule starts', { schedule: { startsOn: new Date('2026-06-01') } }],
  ])('cancels %s and asks for nothing', async (_name, over) => {
    const { sender, closed, plan } = harness(over);
    await sender.sendDue(SCHEDULED);
    expect(closed).toEqual([{ status: 'CANCELLED', reason: 'NO_LONGER_WANTED' }]);
    expect(plan).not.toHaveBeenCalled();
  });

  it('keeps a condition check-in whose condition still exists', async () => {
    const { sender, plan } = harness({ schedule: { kind: 'CONDITION', conditionId: 'c1' } });
    await sender.sendDue(SCHEDULED);
    expect(plan).toHaveBeenCalledTimes(1);
  });

  it('records nothing over a response she made while it was being sent', async () => {
    const { sender, closed, subject } = harness({ during: (row) => Object.assign(row, { status: 'ANSWERED' }) });
    await sender.sendDue(SCHEDULED);
    expect(closed).toEqual([]);
    expect(subject.status).toBe('ANSWERED');
  });

  it('records nothing over her putting it off again while it was being sent', async () => {
    const { sender, closed, subject } = harness({ occurrence: { status: 'DEFERRED', deferUntil: SCHEDULED, deferCount: 1 }, during: (row) => Object.assign(row, { deferCount: 2, deferUntil: new Date(SCHEDULED.getTime() + 3_600_000) }) });
    await sender.sendDue(SCHEDULED);
    expect(closed).toEqual([]);
    expect(subject.deferCount).toBe(2);
  });

  it('does not send one put off until the time she asked for, even if it is read in between', async () => {
    const { sender, closed, plan } = harness({ occurrence: { status: 'DEFERRED', deferUntil: new Date(SCHEDULED.getTime() + 3 * 3_600_000), deferCount: 1 } });
    expect(await sender.sendDue(new Date(SCHEDULED.getTime() + 3_600_000))).toEqual({ WAITING: 1 });
    expect(closed).toEqual([]);
    expect(plan).not.toHaveBeenCalled();
  });

  it('counts a put-off one as late from the time she asked for, and gives its new notice its own key', async () => {
    const asked = new Date(SCHEDULED.getTime() + 20 * 3_600_000);
    const { sender, plan, closed } = harness({ occurrence: { status: 'DEFERRED', deferUntil: asked, deferCount: 2 } });
    // 23.5 hours after its own time would be too late for a daily check-in; from the time she asked for it is not
    await sender.sendDue(new Date(asked.getTime() + 3_600_000));
    expect(plan).toHaveBeenCalledWith(expect.objectContaining({ window: '2', maxDelayMs: 23 * 3_600_000 }), expect.any(Date));
    expect(closed).toEqual([{ status: 'SENT', reason: null }]);
  });
});
