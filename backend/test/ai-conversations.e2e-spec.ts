import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiConversationsService, MAX_CONVERSATIONS_PER_WOMAN, MAX_MESSAGES_PER_CONVERSATION } from '../src/modules/ai-platform/ai-conversations.service.js';
import { AiRetentionService } from '../src/modules/ai-platform/ai-retention.service.js';
import { AiRetentionProcessor } from '../src/modules/ai-platform/ai-retention.processor.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M13.1 stage B, against the frozen plan (AC4, AC6, AC9): her AI settings and conversations, her retention choice and the purge.
 * Conversations are created here through the service the assistant will use; there is no route that starts one or sends a message.
 * Synthetic data only.
 */
const DAY = 86_400_000;

describe('AI conversations, retention and settings (e2e, M13.1 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let conversations: AiConversationsService;
  let retention: AiRetentionService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  /** A conversation whose last message is `daysAgo` days old (the times are set directly, as no clock can be moved). */
  const conversation = async (her: Her, daysAgo = 0, text = 'a synthetic question') => {
    const { id } = await conversations.create(her.id);
    await conversations.append(her.id, id, 'USER', text);
    await conversations.append(her.id, id, 'ASSISTANT', 'a synthetic reply');
    const when = new Date(Date.now() - daysAgo * DAY);
    await prisma.aiConversation.update({ where: { id }, data: { lastMessageAt: when } });
    return id;
  };
  const exists = (id: string) => prisma.aiConversation.count({ where: { id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    conversations = app.get(AiConversationsService);
    retention = app.get(AiRetentionService);
    await app.get(AiRetentionProcessor).worker.pause();
  }, 180_000);

  afterAll(async () => {
    await app.get(AiRetentionProcessor).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('shows the default retention until she chooses, then keeps her choice', async () => {
    await http().get('/ai/settings').expect(401);
    const her = await account();
    const first = await http().get('/ai/settings').set(her.auth).expect(200);
    expect(first.body).toMatchObject({ retention: 'DAYS_30', isDefault: true, memoryEnabled: false, categoriesChosen: false });
    expect(first.headers['cache-control']).toContain('no-store');
    await http().patch('/ai/settings').set(her.auth).send({ retention: 'FOREVER' }).expect(400);
    await http().patch('/ai/settings').set(her.auth).send({}).expect(400);
    expect((await http().patch('/ai/settings').set(her.auth).send({ retention: 'DAYS_90' }).expect(200)).body).toMatchObject({ retention: 'DAYS_90', isDefault: false });
    expect((await http().get('/ai/settings').set(her.auth).expect(200)).body).toMatchObject({ retention: 'DAYS_90', isDefault: false });
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'AI_SETTING' } });
    expect(events).toHaveLength(1);
    expect(events[0].metadata).toEqual({ operation: 'ai_setting_changed', changed: 'retention' });
  });

  it('lists, reads and deletes only her own conversations, newest first, with their expiry', async () => {
    const her = await account();
    const other = await account();
    const older = await conversation(her, 5, 'older question');
    const newer = await conversation(her, 1, 'newer question');
    const theirs = await conversation(other, 0, 'their question');
    const list = (await http().get('/ai/conversations').set(her.auth).expect(200)).body;
    expect(list.data.map((c: { id: string }) => c.id)).toEqual([newer, older]);
    expect(list.data[0]).toMatchObject({ messageCount: 2, title: null });
    expect(new Date(list.data[0].expiresAt).getTime() - new Date(list.data[0].lastMessageAt).getTime()).toBe(30 * DAY);
    expect(JSON.stringify(list)).not.toContain('question'); // the list holds no words
    const one = (await http().get(`/ai/conversations/${newer}`).set(her.auth).expect(200)).body;
    expect(one.messages.map((m: { role: string; content: string }) => [m.role, m.content])).toEqual([['USER', 'newer question'], ['ASSISTANT', 'a synthetic reply']]);
    expect((await http().get('/ai/conversations').set(other.auth).expect(200)).body.data.map((c: { id: string }) => c.id)).toEqual([theirs]);
    // someone else's conversation answers exactly as a missing one
    const missing = await http().get('/ai/conversations/does-not-exist').set(her.auth).expect(404);
    const foreign = await http().get(`/ai/conversations/${theirs}`).set(her.auth).expect(404);
    expect({ ...foreign.body, requestId: null }).toEqual({ ...missing.body, requestId: null });
    await http().delete(`/ai/conversations/${theirs}`).set(her.auth).expect(404);
    expect(await exists(theirs)).toBe(1);
    await http().get('/ai/conversations').expect(401);
    await http().delete(`/ai/conversations/${older}`).set(her.auth).expect(200);
    expect(await exists(older)).toBe(0);
    expect(await prisma.aiMessage.count({ where: { conversationId: older } })).toBe(0);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: { in: ['AI_CONVERSATION', 'AI_MESSAGE'] } } });
    expect(events.length).toBeGreaterThan(0);
    expect(events.map((e) => (e.metadata as { operation: string }).operation)).toContain('ai_conversation_deleted');
    expect(events.map((e) => (e.metadata as { operation: string }).operation)).toContain('ai_message_added');
    for (const event of events) expect(Object.keys(event.metadata as object)).toEqual(['operation']);
    expect(JSON.stringify(events)).not.toMatch(/question|reply/);
  });

  it('pages through her conversations without repeating or skipping any', async () => {
    const her = await account();
    const made: string[] = [];
    for (let i = 0; i < 5; i += 1) made.push(await conversation(her, i));
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let round = 0; round < 5; round += 1) {
      const page = (await http().get('/ai/conversations').query({ limit: 2, ...(cursor ? { cursor } : {}) }).set(her.auth).expect(200)).body;
      seen.push(...page.data.map((c: { id: string }) => c.id));
      cursor = page.nextCursor ?? undefined;
      if (!cursor) break;
    }
    expect(seen).toEqual(made);
    await http().get('/ai/conversations').query({ cursor: 'not-a-cursor' }).set(her.auth).expect(400);
    await http().get('/ai/conversations').query({ limit: 500 }).set(her.auth).expect(400);
  });

  it('has no route that edits a conversation or a message, and the two that start one and ask in one need sign-in (M13.4)', async () => {
    const her = await account();
    const id = await conversation(her);
    // M13.4 added the two assistant routes (start a conversation, ask a question): they exist and need sign-in; nothing edits a conversation or a message
    await http().post('/ai/conversations').expect(401);
    await http().post(`/ai/conversations/${id}/messages`).send({ question: 'x', clientMessageId: 'abcdefgh1234' }).expect(401);
    for (const [method, path] of [['patch', `/ai/conversations/${id}`], ['put', `/ai/conversations/${id}`], ['patch', `/ai/conversations/${id}/messages`], ['delete', `/ai/conversations/${id}/messages`], ['post', '/ai/messages']] as const) {
      await http()[method](path).set(her.auth).send({ content: 'hello', title: 'x' }).expect(404);
    }
  });

  it('removes what her retention choice no longer keeps, at once on a shorter choice and by the job for everyone', async () => {
    const her = await account();
    const someoneElse = await account();
    const theirOld = await conversation(someoneElse, 40); // expired too, but hers to keep until the job runs: her own purge never touches it
    const oldOne = await conversation(her, 40);
    const midOne = await conversation(her, 20);
    const freshOne = await conversation(her, 0);
    // the default (30 days) keeps the 20-day-old one and has not yet removed the 40-day-old one (nothing has run)
    expect(await retention.purgeForUser(her.id)).toBe(1);
    expect([await exists(oldOne), await exists(midOne), await exists(freshOne)]).toEqual([0, 1, 1]);
    expect(await exists(theirOld)).toBe(1);
    // choosing "this conversation only" removes everything older than a day, before the answer returns
    const secondOld = await conversation(her, 3);
    await http().patch('/ai/settings').set(her.auth).send({ retention: 'SESSION_ONLY' }).expect(200);
    expect([await exists(midOne), await exists(secondOld), await exists(freshOne)]).toEqual([0, 0, 1]);
    // until deleted keeps everything
    const ancient = await conversation(her, 400);
    await http().patch('/ai/settings').set(her.auth).send({ retention: 'UNTIL_DELETED' }).expect(200);
    expect(await retention.purgeForUser(her.id)).toBe(0);
    expect(await exists(ancient)).toBe(1);
  });

  it('applies each woman her own choice when the job runs for all, and leaves no trace of words in its audit event', async () => {
    const short = await account();
    const standard = await account();
    const forever = await account();
    await http().patch('/ai/settings').set(short.auth).send({ retention: 'DAYS_30' }).expect(200);
    await http().patch('/ai/settings').set(forever.auth).send({ retention: 'UNTIL_DELETED' }).expect(200);
    const a = await conversation(short, 45);
    const b = await conversation(standard, 45); // no setting: the default 30 days
    const c = await conversation(forever, 45);
    const d = await conversation(standard, 10);
    await retention.purgeExpired();
    expect([await exists(a), await exists(b), await exists(c), await exists(d)]).toEqual([0, 0, 1, 1]);
    const audit = await prisma.auditEvent.findFirst({ where: { resourceType: 'AI_RETENTION_PURGE', subjectId: null }, orderBy: { occurredAt: 'desc' } });
    expect(Object.keys(audit!.metadata as object)).toEqual(['removed']);
    // idempotent
    expect(await retention.purgeExpired()).toBeGreaterThanOrEqual(0);
    expect([await exists(c), await exists(d)]).toEqual([1, 1]);
  });

  it('keeps to the limits: conversations per woman, messages per conversation, and the size of a message', async () => {
    const her = await account();
    const { id } = await conversations.create(her.id);
    await expect(conversations.append(her.id, id, 'USER', '   ')).rejects.toMatchObject({ status: 400 });
    await expect(conversations.append(her.id, id, 'USER', 'x'.repeat(8001))).rejects.toMatchObject({ status: 400 });
    await expect(conversations.append(randomUUID(), id, 'USER', 'hello')).rejects.toMatchObject({ status: 404 });
    await prisma.aiMessage.createMany({ data: Array.from({ length: MAX_MESSAGES_PER_CONVERSATION }, () => ({ userId: her.id, conversationId: id, role: 'USER' as const, content: 'filler' })) });
    await expect(conversations.append(her.id, id, 'USER', 'one more')).rejects.toMatchObject({ status: 409 });
    await prisma.aiConversation.createMany({ data: Array.from({ length: MAX_CONVERSATIONS_PER_WOMAN - 1 }, () => ({ userId: her.id })) });
    await expect(conversations.create(her.id)).rejects.toMatchObject({ status: 409 });
  });

  it('refuses, in the database itself, an edited message, an empty one, or one that is too long', async () => {
    const her = await account();
    const id = await conversation(her);
    const message = await prisma.aiMessage.findFirstOrThrow({ where: { conversationId: id } });
    await expect(prisma.aiMessage.update({ where: { id: message.id }, data: { content: 'changed' } })).rejects.toThrow(/never edited/);
    await expect(prisma.aiMessage.create({ data: { userId: her.id, conversationId: id, role: 'USER', content: '' } })).rejects.toThrow();
    await expect(prisma.aiMessage.create({ data: { userId: her.id, conversationId: id, role: 'USER', content: 'y'.repeat(8001) } })).rejects.toThrow();
    // a message cannot point at someone else's conversation
    const other = await account();
    await expect(prisma.aiMessage.create({ data: { userId: other.id, conversationId: id, role: 'USER', content: 'hello' } })).rejects.toThrow();
  });

  it('moves a conversation to the top when a message is added to it', async () => {
    const her = await account();
    const first = await conversation(her, 3);
    const second = await conversation(her, 1);
    expect((await http().get('/ai/conversations').set(her.auth).expect(200)).body.data.map((c: { id: string }) => c.id)).toEqual([second, first]);
    await conversations.append(her.id, first, 'USER', 'a new question');
    const after = (await http().get('/ai/conversations').set(her.auth).expect(200)).body.data;
    expect(after.map((c: { id: string }) => c.id)).toEqual([first, second]);
    expect(Date.now() - new Date(after[0].lastMessageAt).getTime()).toBeLessThan(60_000);
  });

  it('goes with her account', async () => {
    const her = await account();
    const id = await conversation(her);
    await http().patch('/ai/settings').set(her.auth).send({ retention: 'DAYS_90' }).expect(200);
    await prisma.user.delete({ where: { id: her.id } });
    expect(await exists(id)).toBe(0);
    expect(await prisma.aiMessage.count({ where: { conversationId: id } })).toBe(0);
    expect(await prisma.aiSetting.count({ where: { userId: her.id } })).toBe(0);
  });
});
