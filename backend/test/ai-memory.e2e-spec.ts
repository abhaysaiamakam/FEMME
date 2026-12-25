import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiSettingsService } from '../src/modules/ai-platform/ai-settings.service.js';
import { MAX_MEMORY_ITEMS } from '../src/modules/ai-platform/ai-memory.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M13.1 stage C, against the frozen plan (AC1, AC5, AC6, D4, D8): AI memory and the kinds of her records FEMME AI may use. Consent
 * decisions are stood in for (the test database holds only draft placeholder policies), per purpose and per woman. Synthetic data only.
 */
describe('AI memory and categories (e2e, M13.1 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let settings: AiSettingsService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const decisions = new Map<string, boolean>();
  const decide = (userId: string, purpose: string, granted: boolean) => decisions.set(`${userId}|${purpose}`, granted);

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  /** An account that has agreed to AI, to memory and to category choice. */
  const consenting = async () => {
    const her = await account();
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_MEMORY_RETENTION', 'AI_CATEGORY_ACCESS']) decide(her.id, purpose, true);
    return her;
  };
  const patch = (her: Her, body: object) => http().patch('/ai/settings').set(her.auth).send(body);
  const remember = (her: Her, text: string, kind = 'PREFERENCE') => http().post('/ai/memory').set(her.auth).send({ kind, text });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    settings = app.get(AiSettingsService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);

  afterEach(() => undefined);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('starts with memory off and the journal off, and says what each kind is', async () => {
    const her = await account();
    const body = (await http().get('/ai/settings').set(her.auth).expect(200)).body;
    expect(body).toMatchObject({ memoryEnabled: false, categoriesChosen: false });
    expect(body.categories).toHaveLength(7);
    expect(body.categories).not.toContain('JOURNAL');
    expect(body.catalogue).toHaveLength(12);
    expect(JSON.stringify(body.catalogue)).not.toMatch(/voice/i);
  });

  it('turns memory on only with her memory consent, and off without it', async () => {
    const her = await account();
    await patch(her, { memoryEnabled: true }).expect(403);
    expect((await http().get('/ai/settings').set(her.auth).expect(200)).body.memoryEnabled).toBe(false);
    decide(her.id, 'AI_MEMORY_RETENTION', true);
    expect((await patch(her, { memoryEnabled: true }).expect(200)).body.memoryEnabled).toBe(true);
    decide(her.id, 'AI_MEMORY_RETENTION', false);
    expect((await patch(her, { memoryEnabled: false }).expect(200)).body.memoryEnabled).toBe(false);
    await patch(her, {}).expect(400);
    await patch(her, { memoryEnabled: 'yes' }).expect(400);
  });

  it('chooses categories only with her category consent, from the eight kinds, and an empty list means none', async () => {
    const her = await account();
    await patch(her, { categories: ['JOURNAL'] }).expect(403);
    decide(her.id, 'AI_CATEGORY_ACCESS', true);
    const chosen = (await patch(her, { categories: ['JOURNAL', 'REPRODUCTIVE', 'JOURNAL'] }).expect(200)).body;
    expect(chosen).toMatchObject({ categoriesChosen: true });
    expect([...(chosen.categories as string[])].sort((a, b) => a.localeCompare(b))).toEqual(['JOURNAL', 'REPRODUCTIVE']);
    expect((await patch(her, { categories: [] }).expect(200)).body).toMatchObject({ categoriesChosen: true, categories: [] });
    for (const bad of [['PREGNANCY_PHOTOS'], ['VOICE_SAMPLES'], ['journal'], 'JOURNAL', [1]]) await patch(her, { categories: bad }).expect(400);
  });

  it('gives FEMME AI no category and no memory without the matching consent at the moment of use, and keeps her choices', async () => {
    const her = await consenting();
    await patch(her, { memoryEnabled: true, categories: ['CONDITIONS', 'JOURNAL'] }).expect(200);
    await remember(her, 'Keep answers short').expect(201);
    // the journal was chosen but FEMME AI cannot use it (M13.2 D1): only the available kind is allowed
    expect([...(await settings.allowedCategories(her.id))].sort((a, b) => a.localeCompare(b))).toEqual(['CONDITIONS']);
    expect(await settings.memoryAllowed(her.id)).toBe(true);
    decide(her.id, 'AI_CATEGORY_ACCESS', false);
    expect(await settings.allowedCategories(her.id)).toEqual([]);
    decide(her.id, 'AI_CATEGORY_ACCESS', true);
    decide(her.id, 'AI_HEALTH_ASSISTANCE', false);
    expect(await settings.allowedCategories(her.id)).toEqual([]);
    expect(await settings.memoryAllowed(her.id)).toBe(false);
    decide(her.id, 'AI_HEALTH_ASSISTANCE', true);
    decide(her.id, 'AI_MEMORY_RETENTION', false);
    expect(await settings.memoryAllowed(her.id)).toBe(false);
    // what she chose is kept, and what is remembered stays for her to see
    const kept = (await http().get('/ai/settings').set(her.auth).expect(200)).body;
    expect([...(kept.categories as string[])].sort((a, b) => a.localeCompare(b))).toEqual(['CONDITIONS', 'JOURNAL']);
    const list = (await http().get('/ai/memory').set(her.auth).expect(200)).body;
    expect(list).toMatchObject({ inUse: false });
    expect(list.data).toHaveLength(1);
  });

  it('with no choice made, offers every kind FEMME AI can use, and only with both consents', async () => {
    const her = await consenting();
    expect((await settings.allowedCategories(her.id)).sort((a, b) => a.localeCompare(b))).toEqual(['CONDITIONS', 'LABS_AND_DOCUMENTS', 'MEASUREMENTS', 'MEDICATIONS', 'PREGNANCY', 'PROFILE', 'REPRODUCTIVE']);
    const bare = await account();
    expect(await settings.allowedCategories(bare.id)).toEqual([]);
  });

  it('remembers only what she asks, with memory on, and never a health detail', async () => {
    const her = await consenting();
    await remember(her, 'Keep answers short').expect(403); // memory not turned on yet
    await patch(her, { memoryEnabled: true }).expect(200);
    const made = (await remember(her, '  Please call me Asha  ', 'CONTEXT').expect(201)).body;
    expect(made).toMatchObject({ kind: 'CONTEXT', text: 'Please call me Asha' });
    await remember(her, 'please call me asha').expect(409);
    for (const text of ['I take 500 mg of metformin', 'my blood pressure is 140/90', 'I have PCOS', 'I get migraines before my period', 'I am pregnant']) {
      const refused = await remember(her, text).expect(400);
      expect(refused.body.message).toBe('Health details belong in your records, not in AI memory');
    }
    await remember(her, '   ').expect(400);
    await remember(her, 'x'.repeat(301)).expect(400);
    await http().post('/ai/memory').set(her.auth).send({ kind: 'HEALTH', text: 'fine' }).expect(400);
    expect(await prisma.aiMemoryItem.count({ where: { userId: her.id } })).toBe(1);
    await http().post('/ai/memory').send({ kind: 'PREFERENCE', text: 'hello' }).expect(401);
  });

  it('lets her view, change and delete what is remembered, and clear it all, and no one else can', async () => {
    const her = await consenting();
    const other = await consenting();
    await patch(her, { memoryEnabled: true }).expect(200);
    await patch(other, { memoryEnabled: true }).expect(200);
    const first = (await remember(her, 'Keep answers short').expect(201)).body;
    const second = (await remember(her, 'Explain in simple words').expect(201)).body;
    const theirs = (await remember(other, 'Be gentle').expect(201)).body;
    const list = (await http().get('/ai/memory').set(her.auth).expect(200)).body;
    expect(list.data.map((item: { id: string }) => item.id)).toEqual([first.id, second.id]);
    expect(list.inUse).toBe(true);
    const changed = (await http().patch(`/ai/memory/${first.id}`).set(her.auth).send({ text: 'Keep answers very short', kind: 'CONTEXT' }).expect(200)).body;
    expect(changed).toMatchObject({ text: 'Keep answers very short', kind: 'CONTEXT' });
    await http().patch(`/ai/memory/${first.id}`).set(her.auth).send({ text: 'I have diabetes' }).expect(400);
    await http().patch(`/ai/memory/${first.id}`).set(her.auth).send({ text: 'explain in simple words' }).expect(409);
    await http().patch(`/ai/memory/${first.id}`).set(her.auth).send({}).expect(400);
    // another woman's item answers as a missing one, and is untouched
    for (const call of [http().patch(`/ai/memory/${theirs.id}`).set(her.auth).send({ text: 'mine now' }), http().delete(`/ai/memory/${theirs.id}`).set(her.auth)]) await call.expect(404);
    expect((await prisma.aiMemoryItem.findUniqueOrThrow({ where: { id: theirs.id } })).text).toBe('Be gentle');
    await http().delete(`/ai/memory/${second.id}`).set(her.auth).expect(200);
    expect((await http().delete('/ai/memory').set(her.auth).expect(200)).body).toEqual({ removed: 1 });
    expect(await prisma.aiMemoryItem.count({ where: { userId: her.id } })).toBe(0);
    expect(await prisma.aiMemoryItem.count({ where: { userId: other.id } })).toBe(1);
    // clearing is allowed without any consent
    decide(other.id, 'AI_MEMORY_RETENTION', false);
    await http().delete('/ai/memory').set(other.auth).expect(200);
    expect((await http().get('/ai/memory').set(her.auth).expect(200)).headers['cache-control']).toContain('no-store');
  });

  it('keeps to the limit and leaves only the act in the audit trail', async () => {
    const her = await consenting();
    await patch(her, { memoryEnabled: true }).expect(200);
    await prisma.aiMemoryItem.createMany({ data: Array.from({ length: MAX_MEMORY_ITEMS }, (_, i) => ({ userId: her.id, kind: 'PREFERENCE' as const, text: `Preference number ${i}` })) });
    await remember(her, 'One more preference').expect(409);
    const first = (await http().get('/ai/memory').set(her.auth).expect(200)).body.data[0];
    await http().patch(`/ai/memory/${first.id}`).set(her.auth).send({ text: 'A secret-sentinel wording' }).expect(200);
    await http().delete(`/ai/memory/${first.id}`).set(her.auth).expect(200);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: { in: ['AI_MEMORY_ITEM', 'AI_SETTING'] } } });
    expect(events.length).toBeGreaterThan(2);
    for (const event of events) expect(Object.keys(event.metadata as object).every((key) => ['operation', 'changed', 'removed'].includes(key))).toBe(true);
    expect(JSON.stringify(events)).not.toContain('sentinel');
  });

  it('goes with her account', async () => {
    const her = await consenting();
    await patch(her, { memoryEnabled: true, categories: ['LIFESTYLE'] }).expect(200);
    await remember(her, 'Keep answers short').expect(201);
    await prisma.user.delete({ where: { id: her.id } });
    expect(await prisma.aiMemoryItem.count({ where: { userId: her.id } })).toBe(0);
    expect(await prisma.aiSetting.count({ where: { userId: her.id } })).toBe(0);
  });

  it('refuses the same memory twice and a blank one in the database itself', async () => {
    const her = await account();
    await prisma.aiMemoryItem.create({ data: { userId: her.id, kind: 'PREFERENCE', text: 'Be brief' } });
    await expect(prisma.aiMemoryItem.create({ data: { userId: her.id, kind: 'CONTEXT', text: ' BE BRIEF ' } })).rejects.toThrow();
    await expect(prisma.aiMemoryItem.create({ data: { userId: her.id, kind: 'PREFERENCE', text: '   ' } })).rejects.toThrow();
  });
});
