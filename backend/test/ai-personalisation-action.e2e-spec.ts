import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';

/** M14.5 D15: a chat instruction to arrange her screens is a controlled action through the one preference store. Synthetic data only. */
describe('FEMME AI sets her arrangement preferences (e2e, M14.5)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const provider = new ScriptedProvider();
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const http = () => request(app.getHttpServer());
  const id = () => `m145-${randomUUID().slice(0, 20)}`;

  type Her = { userId: string; auth: { Authorization: string } };
  const woman = async (opts: { medicines?: string[] } = {}): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    for (const name of opts.medicines ?? []) await db().medication.create({ data: { userId, ...p, name, status: 'ACTIVE' } });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const conversation = async (her: Her) => (await http().post('/ai/conversations').set(her.auth).expect(201)).body.id as string;
  const say = (her: Her, c: string, text: string) => http().post(`/ai/conversations/${c}/messages`).set(her.auth).send({ question: text, clientMessageId: id() });
  const confirm = (her: Her, draftId: string, expectedRevision: number, confirmationToken?: string) => http().post(`/ai/drafts/${draftId}/confirm`).set(her.auth).send({ expectedRevision, ...(confirmationToken ? { confirmationToken } : {}) });
  const issue = (her: Her, draftId: string, expectedRevision: number) => http().post(`/ai/drafts/${draftId}/confirmation`).set(her.auth).send({ expectedRevision });
  /** The two steps of her confirmation: the app issues the token, then the action runs with it. */
  const run = async (her: Her, draft: { id: string; revision: number }) => {
    const { token } = (await issue(her, draft.id, draft.revision).expect(200)).body as { token: string };
    return { token, result: await confirm(her, draft.id, draft.revision, token) };
  };
  const draftOf = async (her: Her, c: string, text: string) => (await say(her, c, text).expect(200)).body.draft as { id: string; revision: number; kind: string; action: boolean; canConfirm: boolean; question: string | null; effects: string | null; clinical: boolean } | null;

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)));
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);

  afterEach(() => {
    provider.received.length = 0;
    provider.script = () => '{"entries":[]}';
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('sets the order of her home by chat, with the token, through the one store, and the experience shows it', async () => {
    const her = await woman();
    const c = await conversation(her);
    const before = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    const draft = (await draftOf(her, c, 'put my cycle first on my home screen'))!;
    expect(draft).toMatchObject({ kind: 'PERSONALISATION_PREFERENCE', action: true, canConfirm: true });
    expect(draft.effects).toContain('never hides');
    expect((await confirm(her, draft.id, draft.revision)).status).toBe(403);
    expect(await prisma.preferenceEntry.count({ where: { userId: her.userId } })).toBe(0);
    expect((await run(her, draft)).result.status).toBe(200);
    const entry = await prisma.preferenceEntry.findUniqueOrThrow({ where: { userId_key: { userId: her.userId, key: 'dashboard.layout' } } });
    expect(entry).toMatchObject({ origin: 'EXPLICIT', status: 'ACTIVE', source: 'SET_BY_HER' });
    expect((entry.value as string[])[0]).toBe('cycle');
    expect(await prisma.preferenceChange.count({ where: { userId: her.userId, key: 'dashboard.layout', kind: 'SET', actor: 'HER' } })).toBe(1);
    const after = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(after.version).not.toBe(before.version);
  });

  it('refuses when the preference changed since she looked, and writes nothing', async () => {
    const her = await woman();
    const c = await conversation(her);
    const draft = (await draftOf(her, c, 'show me shorter summaries'))!;
    expect(draft.kind).toBe('PERSONALISATION_PREFERENCE');
    await http().put('/personalisation/preferences/view.density').set(her.auth).send({ value: 'DETAILED' }).expect(200);
    const { token } = (await issue(her, draft.id, draft.revision).expect(200)).body;
    expect((await confirm(her, draft.id, draft.revision, token)).status).toBeGreaterThanOrEqual(400);
    expect((await prisma.preferenceEntry.findUniqueOrThrow({ where: { userId_key: { userId: her.userId, key: 'view.density' } } })).value).toBe('DETAILED');
  });

  it('never turns an instruction about her health, her permissions or hiding a record into a preference', async () => {
    const her = await woman();
    const c = await conversation(her);
    for (const text of ['hide my cycle from my home screen', 'turn off my consent for AI to read my labs', 'delete my pregnancy records', 'maybe put my cycle first on my home?']) {
      const out = (await say(her, c, text).expect(200)).body;
      expect(out.draft?.kind, text).not.toBe('PERSONALISATION_PREFERENCE');
    }
    expect(await prisma.preferenceEntry.count({ where: { userId: her.userId } })).toBe(0);
  });

  describe('what FEMME points out by itself (M14.4 stage F, D33)', () => {
    const entry = (her: Her, key: string) => prisma.preferenceEntry.findUnique({ where: { userId_key: { userId: her.userId, key } } });
    const switchedOn = async (her: Her) => http().put('/proactive/settings').set(her.auth).send({ preset: 'BALANCED' }).expect(200);

    it('stops it when she asks, with the token, and the engine then says nothing', async () => {
      const her = await woman();
      await switchedOn(her);
      const c = await conversation(her);
      const draft = (await draftOf(her, c, 'stop pointing things out'))!;
      expect(draft).toMatchObject({ kind: 'PERSONALISATION_PREFERENCE', action: true, canConfirm: true });
      expect((await confirm(her, draft.id, draft.revision)).status).toBe(403);
      expect((await entry(her, 'proactive.master'))?.value).toBe('ON');
      expect((await run(her, draft)).result.status).toBe(200);
      expect((await entry(her, 'proactive.master'))?.value).toBe('OFF');
      expect((await http().get('/proactive/settings').set(her.auth).expect(200)).body.master).toBe('OFF');
      expect(await prisma.preferenceChange.count({ where: { userId: her.userId, key: 'proactive.master', actor: 'HER' } })).toBeGreaterThanOrEqual(2);
    });

    it('quietens it: no notifications about it, and a daily or weekly digest', async () => {
      const her = await woman();
      const c = await conversation(her);
      const quiet = (await draftOf(her, c, "don't send me notifications about these observations"))!;
      expect(quiet.kind).toBe('PERSONALISATION_PREFERENCE');
      await run(her, quiet);
      expect((await entry(her, 'proactive.discreet'))?.value).toBe('ON');
      const digest = (await draftOf(her, c, 'send me a daily digest of observations'))!;
      await run(her, digest);
      expect((await entry(her, 'proactive.digestEvery'))?.value).toBe('DAILY');
    });

    it('never switches it on by chat: that is chosen in the app, with the kinds she wants', async () => {
      const her = await woman();
      const c = await conversation(her);
      for (const text of ['turn on pointing things out', 'start pointing things out', 'please point things out to me']) {
        const out = (await say(her, c, text).expect(200)).body;
        expect(out.draft?.fields?.prefKey, text).not.toBe('proactive.master');
      }
      expect(await entry(her, 'proactive.master')).toBeNull();
    });

    it('refuses a draft that tries to switch it on, even if one were made', async () => {
      const her = await woman();
      const c = await conversation(her);
      const draft = (await draftOf(her, c, 'stop pointing things out'))!;
      await prisma.aiRecordDraft.update({ where: { id: draft.id }, data: { fields: { prefKey: 'proactive.master', prefValue: 'ON', existingVersion: 0 } as never } });
      const { token } = (await issue(her, draft.id, draft.revision).expect(200)).body;
      expect((await confirm(her, draft.id, draft.revision, token)).status).toBeGreaterThanOrEqual(400);
      expect(await entry(her, 'proactive.master')).toBeNull();
    });

    it('does not take a question or a sentence about someone else as an instruction', async () => {
      const her = await woman();
      const c = await conversation(her);
      for (const text of ['should you stop pointing things out?', 'my sister wants you to stop pointing things out', 'maybe stop pointing things out']) {
        expect((await say(her, c, text).expect(200)).body.draft?.kind, text).not.toBe('PERSONALISATION_PREFERENCE');
      }
      expect(await entry(her, 'proactive.master')).toBeNull();
    });
  });
});
