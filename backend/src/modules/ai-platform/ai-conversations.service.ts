import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type AiMessageRole, type AiRetention } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { releaseVendorRequests } from './ai-vendor-requests.js';
import { DEFAULT_AI_RETENTION, expiryOf } from './ai-retention.js';

/** Engineering limits, not clinical values. */
export const MAX_CONVERSATIONS_PER_WOMAN = 200;
export const MAX_MESSAGES_PER_CONVERSATION = 500;
export const MAX_MESSAGE_LENGTH = 8000;

interface ConversationRow {
  id: string;
  title: string | null;
  createdAt: Date;
  lastMessageAt: Date;
  _count?: { messages: number };
}

const summary = (row: ConversationRow, retention: AiRetention) => ({
  id: row.id,
  title: row.title,
  createdAt: row.createdAt,
  lastMessageAt: row.lastMessageAt,
  messageCount: row._count?.messages ?? 0,
  /** When her retention choice will remove it, or null if it stays until she deletes it. */
  expiresAt: expiryOf(row.lastMessageAt, retention),
});

const cursorOf = (row: { lastMessageAt: Date; id: string }) => Buffer.from(`${row.lastMessageAt.toISOString()}|${row.id}`).toString('base64url');
function readCursor(value: string | undefined): { at: Date; id: string } | null {
  if (!value) return null;
  const [at, id] = Buffer.from(value, 'base64url').toString().split('|');
  const date = new Date(at);
  if (!id || Number.isNaN(date.getTime())) throw new BadRequestException('Invalid cursor');
  return { at: date, id };
}

/**
 * Her conversations with FEMME AI (M13.1 stage B). Health content: owner only, never in the audit trail or a log (the audit holds the
 * act and nothing else). She can list, read and delete them; **nothing here creates one for her**. `create` and `append` are for the
 * assistant (M13.4) and are not routes: there is no message route until the safety layer exists (plan D5).
 */
/** A question that was stored but never answered holds its conversation for this long (a crashed request must not block her for ever). */
export const ANSWER_IN_PROGRESS_SECONDS = 120;

@Injectable()
export class AiConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private async retentionOf(userId: string): Promise<AiRetention> {
    return (await this.prisma.aiSetting.findUnique({ where: { userId }, select: { retention: true } }))?.retention ?? DEFAULT_AI_RETENTION;
  }

  async list(userId: string, limit: number, cursor?: string) {
    const after = readCursor(cursor);
    const retention = await this.retentionOf(userId);
    const rows = await this.prisma.aiConversation.findMany({
      where: {
        userId,
        ...(after ? { OR: [{ lastMessageAt: { lt: after.at } }, { lastMessageAt: after.at, id: { lt: after.id } }] } : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: { id: true, title: true, createdAt: true, lastMessageAt: true, _count: { select: { messages: true } } },
    });
    const page = rows.slice(0, limit);
    return { data: page.map((row) => summary(row, retention)), nextCursor: rows.length > limit ? cursorOf(page[page.length - 1]) : null };
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.aiConversation.findFirst({
      where: { id, userId },
      select: { id: true, title: true, createdAt: true, lastMessageAt: true, messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, role: true, content: true, createdAt: true } } },
    });
    if (!row) throw new NotFoundException('Conversation not found');
    return { ...summary({ ...row, _count: { messages: row.messages.length } }, await this.retentionOf(userId)), messages: row.messages };
  }

  /**
   * The last turns of one of her conversations, oldest first, for the context of the next one (M13.2 D13). Only her own conversation;
   * null when it is not hers or does not exist. Kept to `maxCharacters` by dropping the oldest turns first.
   */
  async recentTurns(userId: string, conversationId: string, count: number, maxCharacters: number): Promise<Array<{ role: AiMessageRole; content: string }> | null> {
    if (!(await this.prisma.aiConversation.findFirst({ where: { id: conversationId, userId }, select: { id: true } }))) return null;
    const rows = await this.prisma.aiMessage.findMany({ where: { conversationId, userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: count, select: { role: true, content: true } });
    const kept: Array<{ role: AiMessageRole; content: string }> = [];
    let characters = 0;
    for (const row of rows) {
      if (characters + row.content.length > maxCharacters) break;
      kept.unshift(row);
      characters += row.content.length;
    }
    return kept;
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      // a provider that kept something of this conversation is asked to delete it, once this commits
      if (await tx.aiConversation.count({ where: { id, userId } })) await releaseVendorRequests(tx, this.outbox, { conversationId: id, userId });
      const found = await tx.aiConversation.deleteMany({ where: { id, userId } });
      if (found.count === 0) throw new NotFoundException('Conversation not found');
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'AI_CONVERSATION', resourceId: id, metadata: { operation: 'ai_conversation_deleted' } }, tx);
      return { id, deleted: true };
    });
  }

  /** For the assistant. Starts a conversation, up to the limit. */
  async create(userId: string): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      if ((await tx.aiConversation.count({ where: { userId } })) >= MAX_CONVERSATIONS_PER_WOMAN) throw new ConflictException('You already keep as many conversations as are allowed');
      const row = await tx.aiConversation.create({ data: { userId }, select: { id: true } });
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_CONVERSATION', resourceId: row.id, metadata: { operation: 'ai_conversation_started' } }, tx);
      return row;
    });
  }

  /** Whether this is one of her conversations. */
  async owns(userId: string, conversationId: string): Promise<boolean> {
    return (await this.prisma.aiConversation.findFirst({ where: { id: conversationId, userId }, select: { id: true } })) !== null;
  }

  /** Whether this is an answer of the assistant in one of her conversations (so that she can rate it). */
  async ownsAnswer(userId: string, messageId: string): Promise<boolean> {
    return (await this.prisma.aiMessage.findFirst({ where: { id: messageId, userId, role: 'ASSISTANT' }, select: { id: true } })) !== null;
  }

  /** Her question with this client id, and the assistant's reply to it if there is one (M13.4 D5): how a retried question is recognised. */
  async findQuestion(userId: string, conversationId: string, clientMessageId: string) {
    const question = await this.prisma.aiMessage.findFirst({ where: { userId, conversationId, clientMessageId, role: 'USER' }, select: { id: true, content: true, createdAt: true } });
    if (!question) return null;
    const reply = await this.prisma.aiMessage.findFirst({ where: { userId, conversationId, replyToId: question.id, role: 'ASSISTANT' }, select: { id: true, content: true, traceId: true, answerSource: true, draftId: true, createdAt: true } });
    return { question, reply };
  }

  /** The newest message of one of her conversations, and whether it is a question still waiting for its answer (M13.4 D5). */
  async newest(userId: string, conversationId: string): Promise<{ role: AiMessageRole; createdAt: Date; unanswered: boolean } | null> {
    const row = await this.prisma.aiMessage.findFirst({ where: { userId, conversationId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { role: true, createdAt: true } });
    return row ? { role: row.role, createdAt: row.createdAt, unanswered: row.role === 'USER' } : null;
  }

  /** For the assistant. Adds one message to one of her conversations. An assistant message may name the question it answers and its trace. */
  async append(userId: string, conversationId: string, role: AiMessageRole, content: string, extra: { clientMessageId?: string; replyToId?: string; traceId?: string; answerSource?: 'MODEL' | 'FALLBACK' | 'FIXED'; draftId?: string } = {}): Promise<{ id: string; createdAt: Date }> {
    const text = content.trim();
    if (text.length === 0 || text.length > MAX_MESSAGE_LENGTH) throw new BadRequestException('A message holds between 1 and 8000 characters');
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AiConversation" WHERE "id" = ${conversationId} AND "userId" = ${userId} FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Conversation not found');
      if ((await tx.aiMessage.count({ where: { conversationId, userId } })) >= MAX_MESSAGES_PER_CONVERSATION) throw new ConflictException('This conversation is full');
      // one question at a time, decided under the conversation's lock: two questions sent at the same instant cannot both be accepted
      if (role === 'USER' && extra.clientMessageId) {
        const newest = await tx.aiMessage.findFirst({ where: { userId, conversationId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { role: true, createdAt: true } });
        if (newest?.role === 'USER' && Date.now() - newest.createdAt.getTime() < ANSWER_IN_PROGRESS_SECONDS * 1000) {
          throw new ConflictException({ statusCode: 409, error: 'ANSWER_IN_PROGRESS', message: 'FEMME AI is still answering your last question.' });
        }
      }
      const row = await tx.aiMessage.create({ data: { userId, conversationId, role, content: text, ...extra }, select: { id: true, createdAt: true } });
      await tx.aiConversation.update({ where: { id: conversationId }, data: { lastMessageAt: row.createdAt } });
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_MESSAGE', resourceId: row.id, metadata: { operation: 'ai_message_added' } }, tx);
      return { id: row.id, createdAt: row.createdAt };
    });
  }
}
