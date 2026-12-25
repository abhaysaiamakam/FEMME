import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { assertDemoDatabase, seedProactiveDemo, type DemoResult } from '../src/cli/proactive-demo-seed.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * The demonstration woman of the proactive engine (M14.4 stage G): made-up data, a demonstration or test database only, five things pointed
 * out and one finished report, all through the real routes and the real engine. Synthetic data only.
 */
describe('Proactive demonstration woman (e2e, M14.4 stage G)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let demo: DemoResult;
  const db = () => prisma as any;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await app.listen(0, '127.0.0.1');
    demo = await seedProactiveDemo(app, (await app.getUrl()).replace('[::1]', '127.0.0.1'));
  }, 240_000);
  afterAll(async () => {
    await db().user.delete({ where: { id: demo.userId } }).catch(() => undefined);
    await db().consentPolicy.deleteMany({ where: { title: { startsWith: 'Demonstration:' } } }).catch(() => undefined);
    await app?.close();
  });

  it('refuses to run anywhere but a demonstration, test or scratch database, and above all the development one', () => {
    expect(() => assertDemoDatabase('postgresql://u:p@localhost:5433/femme')).toThrow('DEMO_REFUSED');
    expect(() => assertDemoDatabase('postgresql://u:p@localhost:5433/femme_production')).toThrow('DEMO_REFUSED');
    expect(() => assertDemoDatabase('postgresql://u:p@localhost:5433/femme_demo_2')).not.toThrow();
    expect(() => assertDemoDatabase('postgresql://u:p@localhost:5433/postgres')).toThrow('DEMO_REFUSED');
    expect(() => assertDemoDatabase(undefined)).toThrow('DEMO_REFUSED');
    expect(() => assertDemoDatabase('not a url')).toThrow('DEMO_REFUSED');
    expect(assertDemoDatabase('postgresql://u:p@localhost:5434/femme_test')).toBe('femme_test');
    expect(assertDemoDatabase('postgresql://u:p@localhost:5434/femme_demo')).toBe('femme_demo');
  });

  it('refuses before writing anything when the database is not one it may use', async () => {
    const before = await db().user.count();
    await expect(seedProactiveDemo(app, 'http://127.0.0.1:1', 'postgresql://u:p@localhost:5433/femme')).rejects.toThrow('DEMO_REFUSED');
    expect(await db().user.count()).toBe(before);
  });

  it('points out five different things in the app only, from records that exist', async () => {
    expect(demo.items.map((item) => item.kind).sort()).toEqual(['APPOINTMENT_PREP', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MEDICATION_LIST_CHECK', 'MILESTONE_EDUCATION']);
    const rows = await db().proactiveObservation.findMany({ where: { userId: demo.userId } });
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.delivery).toBe('IN_APP');
      expect(row.support.length).toBeGreaterThan(0);
      expect(JSON.stringify(row)).not.toMatch(/Demo (headache|medicine|visit)/);
    }
    expect(await db().notification.count({ where: { userId: demo.userId, type: { startsWith: 'proactive.' } } })).toBe(0);
  });

  it('has a finished report made from the appointment item, kept exactly as approved', async () => {
    expect(demo.reportId).not.toBeNull();
    expect(demo.artefactId).not.toBeNull();
    const artefact = await db().reportArtefact.findUnique({ where: { id: demo.artefactId } });
    expect(artefact).toMatchObject({ userId: demo.userId, purpose: 'APPOINTMENT', language: 'en' });
    expect(artefact.pageCount).toBeGreaterThan(0);
  });

  it('gives a made-up sign-in that works, and holds nothing of a real person', async () => {
    expect(demo.email).toMatch(/@femme\.test$/);
    const login = await fetch(`${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: demo.email, password: demo.password }) });
    expect(login.status).toBe(200);
  });
});
