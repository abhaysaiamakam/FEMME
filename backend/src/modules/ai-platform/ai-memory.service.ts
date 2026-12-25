import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type AiMemoryKind } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AiSettingsService } from './ai-settings.service.js';
import { memoryProblem } from './ai-memory-guard.js';

/** Engineering limits, not clinical values. */
export const MAX_MEMORY_ITEMS = 100;
export const MAX_MEMORY_LENGTH = 300;

const view = (row: { id: string; kind: AiMemoryKind; text: string; createdAt: Date; updatedAt: Date }) => ({ id: row.id, kind: row.kind, text: row.text, createdAt: row.createdAt, updatedAt: row.updatedAt });

/**
 * What she has asked FEMME AI to remember (M13.1 stage C, D4, AI-092). Off until she turns memory on, and only with her memory consent.
 * Every item is hers to view, change and delete; none is made by the AI on its own (the assistant will *propose* one and she confirms it
 * through the same route). Owner only, never in the audit trail beyond the act. Items are never health details (see the guard).
 */
@Injectable()
export class AiMemoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly settings: AiSettingsService,
  ) {}

  /** Her items, and whether FEMME AI would use them now (memory on and consent current). */
  async list(userId: string) {
    const [rows, inUse] = await Promise.all([
      this.prisma.aiMemoryItem.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.settings.memoryAllowed(userId),
    ]);
    return { data: rows.map(view), inUse };
  }

  async create(userId: string, kind: AiMemoryKind, text: string) {
    const clean = this.check(text);
    if (!(await this.settings.memoryAllowed(userId))) throw new ForbiddenException('Turn on AI memory first');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      if ((await tx.aiMemoryItem.count({ where: { userId } })) >= MAX_MEMORY_ITEMS) throw new ConflictException('FEMME AI already remembers as many things as are allowed');
      try {
        const row = await tx.aiMemoryItem.create({ data: { userId, kind, text: clean } });
        await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_MEMORY_ITEM', resourceId: row.id, metadata: { operation: 'ai_memory_added' } }, tx);
        return view(row);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('FEMME AI already remembers that');
        throw error;
      }
    });
  }

  async update(userId: string, id: string, change: { kind?: AiMemoryKind; text?: string }) {
    if (change.kind === undefined && change.text === undefined) throw new BadRequestException('At least one field must be supplied');
    const text = change.text === undefined ? undefined : this.check(change.text);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.aiMemoryItem.findFirst({ where: { id, userId }, select: { id: true } });
      if (!existing) throw new NotFoundException('Memory item not found');
      try {
        const row = await tx.aiMemoryItem.update({ where: { id }, data: { ...(change.kind ? { kind: change.kind } : {}), ...(text !== undefined ? { text } : {}) } });
        await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_MEMORY_ITEM', resourceId: id, metadata: { operation: 'ai_memory_changed' } }, tx);
        return view(row);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('FEMME AI already remembers that');
        throw error;
      }
    });
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.aiMemoryItem.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Memory item not found');
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'AI_MEMORY_ITEM', resourceId: id, metadata: { operation: 'ai_memory_deleted' } }, tx);
      return { id, deleted: true };
    });
  }

  /** Everything FEMME AI remembers about her, gone. Allowed whatever the setting or the consent. */
  async removeAll(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.aiMemoryItem.deleteMany({ where: { userId } });
      if (count > 0) await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'AI_MEMORY_ITEM', resourceId: null, metadata: { operation: 'ai_memory_cleared', removed: count } }, tx);
      return { removed: count };
    });
  }

  private check(text: string): string {
    const clean = text.trim();
    if (clean.length === 0 || clean.length > MAX_MEMORY_LENGTH) throw new BadRequestException('A memory holds between 1 and 300 characters');
    if (memoryProblem(clean)) throw new BadRequestException('Health details belong in your records, not in AI memory');
    return clean;
  }
}
