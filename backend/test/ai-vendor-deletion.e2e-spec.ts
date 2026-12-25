import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_BREAKER, AI_PROVIDER, AiGateway } from '../src/modules/ai-platform/ai-gateway.service.js';
import { AiConversationsService } from '../src/modules/ai-platform/ai-conversations.service.js';
import { AiRetentionProcessor } from '../src/modules/ai-platform/ai-retention.processor.js';
import { AiRetentionService } from '../src/modules/ai-platform/ai-retention.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { FakeProvider } from '../src/modules/ai-platform/providers/fake.provider.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { DeletionService } from '../src/modules/data-rights/deletion/deletion.service.js';
import { OutboxRelayService } from '../src/modules/outbox/outbox-relay.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M13.1 stage D, against the frozen plan (AC6, AC7, D9; AI-094, DAT-026): what a provider that keeps data is asked to delete when her
 * conversation or account goes. A stand-in provider that keeps what it receives; synthetic data only.
 */
const DAY = 86_400_000;
const PHRASE = 'DELETE MY ACCOUNT';
const ask = { system: 'Be kind.', messages: [{ role: 'user' as const, content: 'My cycle is late.' }], maxOutputTokens: 50 };

describe('Deleting what an AI provider kept (e2e, M13.1 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let gateway: AiGateway;
  let conversations: AiConversationsService;
  const provider = new FakeProvider('PROVIDER_STORED');
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { ...created, token: (await login(app, created)).accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (her: Her) => ({ Authorization: `Bearer ${her.token}` });
  /** A conversation with one request that the provider keeps. */
  const conversationWithRequest = async (her: Her) => {
    const { id } = await conversations.create(her.userId);
    await conversations.append(her.userId, id, 'USER', 'a synthetic question');
    const done = await gateway.complete(her.userId, { ...ask, conversationId: id });
    return { id, requestId: done.requestId };
  };
  const drain = () => app.get(OutboxRelayService).runOnce();
  /** Delivery runs after the commit, by whichever relay run claims the event: wait for it rather than assume this one did. */
  const delivered = async (requestId: string) => {
    for (let i = 0; i < 80; i += 1) {
      await drain();
      if (provider.deletions.includes(requestId)) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  };
  const events = (requestId: string) => prisma.outboxEvent.findMany({ where: { type: 'ai.vendor-delete', dedupeKey: requestId } });

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(1000, 1)));
    prisma = app.get(PrismaService);
    gateway = app.get(AiGateway);
    conversations = app.get(AiConversationsService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockResolvedValue({ authorized: true } as never);
    await app.get(AiRetentionProcessor).worker.pause();
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app.get(AiRetentionProcessor).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('keeps a pointer to what the provider holds, and nothing of her words', async () => {
    const her = await account();
    const { id, requestId } = await conversationWithRequest(her);
    const rows = await prisma.aiVendorRequest.findMany({ where: { userId: her.userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ requestId, conversationId: id, provider: 'fake' });
    expect(JSON.stringify(rows)).not.toMatch(/cycle|question/);
  });

  it('still keeps the pointer when the call fails, because the provider may have received it', async () => {
    const her = await account();
    const { id } = await conversations.create(her.userId);
    provider.failWith = 'error';
    try {
      await expect(gateway.complete(her.userId, { ...ask, conversationId: id })).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    } finally {
      provider.failWith = null;
    }
    expect(await prisma.aiVendorRequest.count({ where: { userId: her.userId, conversationId: id } })).toBe(1);
  });

  it('asks the provider to delete when she deletes a conversation, and only that conversation', async () => {
    const her = await account();
    const gone = await conversationWithRequest(her);
    const kept = await conversationWithRequest(her);
    await http().delete(`/ai/conversations/${gone.id}`).set(auth(her)).expect(200);
    expect(await prisma.aiVendorRequest.count({ where: { requestId: gone.requestId } })).toBe(0);
    expect(await prisma.aiVendorRequest.count({ where: { requestId: kept.requestId } })).toBe(1);
    const queued = await events(gone.requestId);
    expect(queued).toHaveLength(1);
    expect(queued[0].payload).toEqual({ requestId: gone.requestId });
    expect(await delivered(gone.requestId)).toBe(true);
    expect(provider.deletions).not.toContain(kept.requestId);
    const audit = await prisma.auditEvent.findFirst({ where: { resourceType: 'AI_VENDOR_DELETION', subjectId: null }, orderBy: { occurredAt: 'desc' } });
    expect(audit!.metadata).toEqual({ provider: 'fake', result: 'DELETED' });
  });

  it('retries until the provider answers', async () => {
    const her = await account();
    const one = await conversationWithRequest(her);
    provider.deleteFailures = 2;
    await http().delete(`/ai/conversations/${one.id}`).set(auth(her)).expect(200);
    expect(await delivered(one.requestId)).toBe(true);
    expect(provider.deleteFailures).toBe(0);
  });

  it('asks the provider to delete what her retention choice removes', async () => {
    const her = await account();
    const old = await conversationWithRequest(her);
    await prisma.aiConversation.update({ where: { id: old.id }, data: { lastMessageAt: new Date(Date.now() - 40 * DAY) } });
    expect(await app.get(AiRetentionService).purgeForUser(her.userId)).toBe(1);
    expect(await prisma.aiVendorRequest.count({ where: { requestId: old.requestId } })).toBe(0);
    expect(await delivered(old.requestId)).toBe(true);
  });

  it('asks the provider to delete everything she sent when her account is erased, though the account is gone by then', async () => {
    const her = await account();
    const first = await conversationWithRequest(her);
    const second = await conversationWithRequest(her);
    await http().post('/data-rights/deletion').set(auth(her)).send({ kind: 'DELETION', confirm: PHRASE, password: her.password }).expect(202);
    await app.get(DeletionService).sweep(new Date(Date.now() + 8 * DAY));
    expect(await prisma.user.count({ where: { id: her.userId } })).toBe(0);
    expect(await prisma.aiVendorRequest.count({ where: { requestId: { in: [first.requestId, second.requestId] } } })).toBe(0);
    for (const requestId of [first.requestId, second.requestId]) {
      expect(await delivered(requestId)).toBe(true);
      expect((await events(requestId))[0].payload).toEqual({ requestId });
    }
  });

  it('asks nothing of a provider when none of her requests were kept', async () => {
    const her = await account();
    const { id } = await conversations.create(her.userId);
    await conversations.append(her.userId, id, 'USER', 'hello there');
    const before = (await prisma.outboxEvent.count({ where: { type: 'ai.vendor-delete' } }));
    await http().delete(`/ai/conversations/${id}`).set(auth(her)).expect(200);
    expect(await prisma.outboxEvent.count({ where: { type: 'ai.vendor-delete' } })).toBe(before);
  });
});
