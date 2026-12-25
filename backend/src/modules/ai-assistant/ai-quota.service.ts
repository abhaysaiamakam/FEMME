import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';

/** Engineering defaults, the owner's decision D13 of the M13.4 plan; both can be set by environment. */
export const DEFAULT_QUESTIONS_PER_HOUR = 30;
export const DEFAULT_QUESTIONS_PER_DAY = 150;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type QuotaResult = { allowed: true } | { allowed: false; window: 'HOUR' | 'DAY'; retryAfterSeconds: number };

const positive = (value: string | undefined, fallback: number): number => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
};

/**
 * How many questions a woman may ask FEMME AI (M13.4 D13): a model call costs money and a loop could drain it. It counts the audit events
 * of answered questions, which her AI retention choice does not remove, so choosing "session only" cannot be used to escape the limit.
 * A burst of simultaneous questions in different conversations can exceed it slightly; the next question is refused.
 */
@Injectable()
export class AiQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  limits(): { perHour: number; perDay: number } {
    return { perHour: positive(process.env.FEMME_AI_QUESTIONS_PER_HOUR, DEFAULT_QUESTIONS_PER_HOUR), perDay: positive(process.env.FEMME_AI_QUESTIONS_PER_DAY, DEFAULT_QUESTIONS_PER_DAY) };
  }

  async check(userId: string, now = new Date()): Promise<QuotaResult> {
    const { perHour, perDay } = this.limits();
    for (const [window, span, limit] of [['HOUR', HOUR, perHour], ['DAY', DAY, perDay]] as const) {
      const since = new Date(now.getTime() - span);
      const where = { subjectId: userId, resourceType: 'AI_ANSWER', occurredAt: { gte: since } };
      const count = await this.prisma.auditEvent.count({ where });
      if (count < limit) continue;
      // she may ask again when the event that makes her count reach the limit leaves the window
      const blocking = await this.prisma.auditEvent.findFirst({ where, orderBy: { occurredAt: 'asc' }, skip: count - limit, select: { occurredAt: true } });
      const retryAt = (blocking?.occurredAt.getTime() ?? now.getTime()) + span;
      return { allowed: false, window, retryAfterSeconds: Math.max(1, Math.ceil((retryAt - now.getTime()) / 1000)) };
    }
    return { allowed: true };
  }
}
