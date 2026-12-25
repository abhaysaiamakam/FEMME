import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestAccount } from './helpers/test-account.js';

/**
 * TD-83 (owner decision 2026-12-07): a NUL character anywhere in a request is a 400 with one message, before any handler,
 * writing nothing; the same request without it behaves as before, and every other character is stored unchanged.
 */
const MESSAGE = 'Text must not contain the NUL character';
const NUL = 'a\u0000b';

interface Operation { method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string }

function documentedOperations(): Operation[] {
  return ['openapi.json', 'openapi-staff.json'].flatMap((file) => {
    const document = JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/api', file), 'utf8')) as { paths: Record<string, Record<string, unknown>> };
    return Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.keys(methods)
        .filter((method): method is Operation['method'] => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
        .map((method) => ({ method, path })),
    );
  });
}

describe('NUL character refusal (e2e, TD-83)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = () => ({ Authorization: `Bearer ${owner.token}` });
  const http = () => request(app.getHttpServer());

  /** Rows that belong to her, table by table, plus the audit events she caused. */
  async function herRows(): Promise<Record<string, number>> {
    const tables = await prisma.$queryRawUnsafe<Array<{ t: string }>>(
      `SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId' ORDER BY 1`,
    );
    const counts: Record<string, number> = {};
    for (const { t } of tables) {
      counts[t] = Number((await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${t}" WHERE "userId" = '${owner.id}'`))[0].n);
    }
    counts.AuditEventByHer = await prisma.auditEvent.count({ where: { actorId: owner.id } });
    return counts;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    owner = { id: account.userId, token: (await login(app, account)).accessToken };
  }, 60_000);

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  it('refuses it on every documented route: in a path parameter, the query and the body, signed in or not', async () => {
    const operations = documentedOperations();
    expect(operations.length).toBeGreaterThan(200);
    const before = await herRows();
    const failures: string[] = [];

    for (const { method, path } of operations) {
      const probes: Array<[string, () => request.Test]> = [
        ['query', () => http()[method](path.replace(/\{[^}]+\}/g, 'x')).query({ probe: NUL })],
      ];
      if (path.includes('{')) probes.push(['path', () => http()[method](path.replace(/\{[^}]+\}/g, 'a%00b'))]);
      if (method === 'post' || method === 'put' || method === 'patch') {
        probes.push(['body', () => http()[method](path.replace(/\{[^}]+\}/g, 'x')).send({ probe: NUL })]);
      }

      for (const [part, send] of probes) {
        for (const signedIn of [true, false]) {
          const test = send();
          const response = await (signedIn ? test.set(bearer()) : test);
          if (response.status !== 400 || response.body.message !== MESSAGE) {
            failures.push(`${method.toUpperCase()} ${path} ${part} signedIn=${signedIn}: ${response.status}`);
          }
        }
      }
    }

    expect(failures).toEqual([]);
    expect(await herRows()).toEqual(before);
  }, 240_000);

  describe('real requests, module by module: refused with the NUL and accepted without it', () => {
    const post = (path: string, body: object) => http().post(path).set(bearer()).send(body);
    const patch = (path: string, body: object) => http().patch(path).set(bearer()).send(body);

    /** The request with `bad` is refused and writes nothing; with `good` it succeeds. */
    async function pair(send: (text: string) => request.Test, good = 'plain text') {
      const before = await herRows();
      const refused = await send(NUL);
      expect(refused.status, JSON.stringify(refused.body)).toBe(400);
      expect(refused.body.message).toBe(MESSAGE);
      expect(await herRows()).toEqual(before);
      const accepted = await send(good);
      expect([200, 201], JSON.stringify(accepted.body)).toContain(accepted.status);
      return accepted;
    }

    const at = '2026-03-01T08:00:00.000Z';

    it('symptoms (name, description, impact, nested factors and an object key)', async () => {
      await pair((text) => post('/health/symptoms', { name: text, startedAt: at }));
      await pair((text) => post('/health/symptoms', { name: 'x', description: text, startedAt: at }));
      await pair((text) => post('/health/symptoms', { name: 'x', impact: text, startedAt: at }));
      await pair((text) => post('/health/symptoms', { name: 'x', associatedFactors: { deep: [{ note: text }] }, startedAt: at }));
      await pair((text) => post('/health/symptoms', { name: 'x', associatedFactors: { [text]: 1 }, startedAt: at }));
    });

    it('conditions, health events, allergies', async () => {
      await pair((text) => post('/health/conditions', { name: text }));
      await pair((text) => post('/health/conditions', { name: 'x', description: text }));
      await pair((text) => post('/health/events', { type: 'PROCEDURE', title: text, occurredAt: at }));
      await pair((text) => post('/health/profile/me/allergies', { substance: text, category: 'FOOD', assertion: 'SUSPECTED' }));
    });

    it('medications, their corrections, schedules and dose logs', async () => {
      await pair((text) => post('/health/medications', { name: text }));
      await pair((text) => post('/health/medications', { name: 'x', instructions: text }));
      await pair((text) => post('/health/medications', { name: 'x', reasonText: text }));
      const medication = (await post('/health/medications', { name: 'Course' }).expect(201)).body;
      await pair((text) => patch(`/health/medications/${medication.id}`, { prescribedBy: text }));
      await pair((text) => post(`/health/medications/${medication.id}/schedules`, { frequencyType: 'DAILY', timesOfDay: ['08:00'], startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata', instructions: text }));
      await pair((text) => post(`/health/medications/${medication.id}/doses`, { status: 'TAKEN', takenAt: '2026-01-05T08:00:00.000Z', notes: text }));
    });

    it('measurements (unit, metadata) and reproductive observations (notes)', async () => {
      await pair((text) => post('/health/measurements', { type: 'OTHER', value: 1, unit: text, measuredAt: at }), 'widgets');
      await pair((text) => post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredAt: at, metadata: { note: text } }));
      await pair((text) => post('/health/reproductive-observations', { type: 'OTHER', observedOn: '2026-03-01', notes: text }));
    });

    it('an uploaded document: a multipart field is refused, and the file itself may contain zero bytes', async () => {
      const before = await herRows();
      const refused = await http().post('/health/documents').set(bearer()).field('type', 'LAB_REPORT\u0000')
        .attach('file', Buffer.from('%PDF-1.7\nfixture\n%%EOF'), { filename: 'report.pdf', contentType: 'application/pdf' });
      expect(refused.status, JSON.stringify(refused.body)).toBe(400);
      expect(refused.body.message).toBe(MESSAGE);
      expect(await herRows()).toEqual(before);

      // a raw NUL inside the file name of the part header, written by hand so no client library re-encodes it
      const boundary = 'femme-nul-boundary';
      const multipart = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\nLAB_REPORT\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="rep\u0000ort.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
        Buffer.from('%PDF-1.7\nfixture\n%%EOF'),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const named = await http().post('/health/documents').set(bearer()).set('Content-Type', `multipart/form-data; boundary=${boundary}`).send(multipart);
      expect(named.status, JSON.stringify(named.body)).toBe(400);
      // the multipart parser itself refuses a NUL in a part header, so such a name never reaches the application
      expect(named.body.message).toBe('Multipart: Malformed part header');
      expect(await herRows()).toEqual(before);

      const accepted = await http().post('/health/documents').set(bearer()).field('type', 'LAB_REPORT')
        .attach('file', Buffer.from('%PDF-1.7\n\u0000\u0000binary\u0000\n%%EOF'), { filename: 'report.pdf', contentType: 'application/pdf' });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    });

    it('sign-up and sign-in answer the same way whether or not the account exists', async () => {
      const account = createTestAccount();
      const users = () => prisma.user.count({ where: { email: account.email } });
      const register = await http().post('/auth/register').send({ ...account, password: `${account.password}\u0000` });
      expect(register.status).toBe(400);
      expect(register.body.message).toBe(MESSAGE);
      expect(await users()).toBe(0);

      const existing = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
      const known = await http().post('/auth/login').send({ email: existing.email, password: 'x\u0000' });
      const unknown = await http().post('/auth/login').send({ email: account.email, password: 'x\u0000' });
      expect([known.status, known.body.message]).toEqual([unknown.status, unknown.body.message]);
      expect(known.status).toBe(400);
    });

    it('keeps every other character exactly: newlines, tabs, emoji, Indian scripts, a literal backslash-zero and percent-00', async () => {
      const text = 'line one\nline two\ttab 🩸 पेट दर्द தலைவலி \\0 %00 \u0001';
      const created = await post('/health/symptoms', { name: 'x', description: text, startedAt: at }).expect(201);
      expect(created.body.description).toBe(text);
      expect((await prisma.symptomEntry.findUniqueOrThrow({ where: { id: created.body.id } })).description).toBe(text);
    });
  });
});
