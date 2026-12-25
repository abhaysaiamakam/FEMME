
import { Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';

export interface RecordAuditEventInput {
  /**
   * Whose data was touched (ADR-070): the owner of the record or account, never assumed to be the actor. Required, so
   * that no caller can leave it out by accident; `null` only for events about the platform or staff, not about her.
   */
  subjectId: string | null;
  actorId?: string | null;
  /** Staff member who acted (M1.4); patient actors use actorId. */
  staffActorId?: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Prisma.InputJsonObject;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records an audit event.
   *
   * Pass an existing transaction client when the audit event
   * must commit or roll back with another database operation.
   */
  async record(
    input: RecordAuditEventInput,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;

    return client.auditEvent.create({
      data: {
        subjectId: input.subjectId,
        actorId: input.actorId ?? null,
        staffActorId: input.staffActorId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        ...(input.metadata ? { metadata: input.metadata } : {}),
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  }
}
    