import { BadRequestException, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';

/** The account-security operations she is shown (IDN-041). Anything else in the audit log is not listed here. */
export const SECURITY_EVENTS = [
  'signed_in', 'logout', 'session_revoked', 'other_sessions_revoked', 'all_sessions_revoked', 'password_reset_completed',
  'mfa_enabled', 'mfa_disabled', 'mfa_recovery_code_used', 'mfa_recovery_codes_regenerated', 'account_lockdown',
  'account_deactivated', 'account_reactivated', 'support_sessions_revoked', 'support_account_suspended', 'support_account_reactivated',
] as const;

const PAGE = 20;

/**
 * Her own account-security history, read from the audit log (IDN-041). No token, no other person's identity: where
 * someone else acted (support), it says so without naming them, and shows no address or device of theirs.
 */
@Injectable()
export class SecurityEventsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, query: { limit?: number; cursor?: string }) {
    const limit = query.limit ?? PAGE;
    const where = { subjectId: userId, OR: SECURITY_EVENTS.map((operation) => ({ metadata: { path: ['operation'], equals: operation } })) };
    if (query.cursor && !(await this.prisma.auditEvent.count({ where: { ...where, id: query.cursor } }))) throw new BadRequestException('Unknown cursor');
    const rows = await this.prisma.auditEvent.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: { id: true, occurredAt: true, actorId: true, ipAddress: true, userAgent: true, metadata: true },
    });
    const page = rows.slice(0, limit);
    return {
      data: page.map((row) => {
        const byYou = row.actorId === userId;
        return {
          id: row.id,
          occurredAt: row.occurredAt,
          event: (row.metadata as { operation: string }).operation,
          byYou,
          ipAddress: byYou ? row.ipAddress : null,
          device: byYou ? row.userAgent : null,
        };
      }),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }
}
