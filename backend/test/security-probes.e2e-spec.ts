import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

import { RequestMethod, type INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import http from 'node:http';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { JwtAuthGuard } from '../src/modules/authentication/guards/jwt-auth.guard.js';
import { StaffAuthGuard } from '../src/modules/staff/staff-auth.guard.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { seedEveryTable } from './helpers/every-table.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

/**
 * M6.1 Stage B route sweeps (threat model gaps G1 and G5). Every route is taken
 * from the live route table, so a route added later is swept too.
 */
interface Route { method: string; path: string; guards: unknown[] }
const METHODS: Record<number, string> = { [RequestMethod.GET]: 'get', [RequestMethod.POST]: 'post', [RequestMethod.PUT]: 'put', [RequestMethod.DELETE]: 'delete', [RequestMethod.PATCH]: 'patch' };

function discoverRoutes(app: INestApplication): Route[] {
  const routes: Route[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => unknown) | undefined;
      if (!controller) continue;
      const base = String(Reflect.getMetadata('path', controller) ?? '');
      const classGuards = (Reflect.getMetadata('__guards__', controller) as unknown[]) ?? [];
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata('method', handler) as number | undefined;
        const path = Reflect.getMetadata('path', handler) as string | undefined;
        if (method === undefined || path === undefined) continue;
        const full = `/${[base, path].filter((part) => part && part !== '/').join('/')}`.replace(/\/+/g, '/');
        routes.push({ method: METHODS[method], path: full, guards: [...classGuards, ...((Reflect.getMetadata('__guards__', handler) as unknown[]) ?? [])] });
      }
    }
  }
  return routes;
}

/** The only routes that answer without sign-in (threat model C2, C4). Anything else must answer 401. */
const PUBLIC_ROUTES = [
  'GET /', 'GET /health', 'GET /health/live', 'GET /health/ready',
  'POST /auth/register', 'POST /auth/verify-email', 'POST /auth/resend-verification',
  'POST /auth/login', 'POST /auth/login/mfa', 'POST /auth/password-reset/request', 'POST /auth/password-reset/confirm',
  // Google sign-in (ADR-124): before she is signed in, by its nature. Added on the owner's approval, 2026-12-26.
  'POST /auth/google', 'GET /auth/google/client',
  'POST /auth/reactivation/request', 'POST /auth/reactivation/confirm',
  'POST /staff/auth/login', 'POST /staff/auth/invitations/accept', 'POST /staff/auth/invitations/confirm',
].sort();

/**
 * Findings open in the M6.1 findings register (docs/security/FINDINGS.md). Each is removed here when fixed,
 * so this test fails both when a new difference appears and when a fixed one is still listed.
 */
const KNOWN_CROSS_ACCOUNT_DIFFERENCES: string[] = [];

/**
 * What background workers change on their own while the sweep runs, shown with no requests at all (M6.1 Stage B):
 * the reminder and laboratory follow-up workers expire her overdue synthetic reminders, and the check-in planner
 * replaces her past occurrence with the next one (new id and time). These are left out of the comparison; the
 * routes that act on them are still held to answering her ids exactly as missing ones.
 */
const WORKER_COLUMNS: Record<string, string> = {
  MedicationReminder: "'status' - 'reason' - 'updatedAt'",
  LabFollowUpReminder: "'status' - 'reason' - 'updatedAt'",
};
/** Replaced as a whole by the check-in planner; checked instead for any trace of her answers being acted on. */
// the logging-reminder planner (M13.4 found it on the hour) replaces her reminders in the same way
const WORKER_TABLES = new Set(['CheckInOccurrence', 'LoggingReminder']);

const fill = (path: string, id: string) => path.replace(/:[A-Za-z]+/g, id);
const out = process.env.SECURITY_PROBE_OUT;

describe('Security probes: route sweeps (M6.1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routes: Route[];
  /**
   * One listening server and one keep-alive connection pool for the whole sweep. The sweep sends thousands of requests; by default each
   * one opened and closed its own connection, and on a developer machine the local ports ran out part-way (EADDRNOTAVAIL), which is a
   * fault of the transport, not of the application. What is sent, and what is checked about the answers, has not changed.
   */
  const pool = new http.Agent({ keepAlive: true, maxSockets: 8 });
  let origin = '';
  const call = (method: string) => (path: string) => (request(origin) as unknown as Record<string, (path: string) => request.Test>)[method](path).agent(pool);
  const api = () => new Proxy({} as Record<string, (path: string) => request.Test>, { get: (_target, method: string) => call(method) });
  const users: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
    prisma = app.get(PrismaService);
    routes = discoverRoutes(app);
  }, 120_000);
  afterAll(async () => {
    try {
      // Her seeded findings pin the synthetic rule, so the accounts go first, then the staff the seed registered (TD-58).
      if (prisma) {
        await prisma.user.deleteMany({ where: { id: { in: users } } });
        await removeTestStaff(prisma);
      }
    } finally {
      pool.destroy();
      await app?.close();
    }
  });

  it('refuses every route without sign-in except the named public ones (G1)', async () => {
    const seen: Array<{ route: string; status: number }> = [];
    for (const route of routes) {
      const response = await api()[route.method as 'get'](fill(route.path, randomUUID())).send({});
      seen.push({ route: `${route.method.toUpperCase()} ${route.path}`, status: response.status });
    }
    if (out) writeFileSync(`${out}/unauthenticated.json`, JSON.stringify(seen, null, 1));
    expect(seen.length).toBe(routes.length);
    expect(seen.filter((entry) => entry.status !== 401).map((entry) => entry.route).sort()).toEqual(PUBLIC_ROUTES);
  }, 300_000);

  it('declares in the API documents exactly which routes need which sign-in (F-08)', () => {
    const documents = ['openapi.json', 'openapi-staff.json'].map((file) => JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/api', file), 'utf8')) as { paths: Record<string, Record<string, { security?: Array<Record<string, unknown>> }>> });
    const declared = new Map<string, string>();
    for (const document of documents) {
      for (const [path, item] of Object.entries(document.paths)) {
        for (const [method, operation] of Object.entries(item)) {
          expect(operation.security, `${method} ${path} declares its security`).toBeDefined();
          declared.set(`${method.toUpperCase()} ${path}`, Object.keys(operation.security?.[0] ?? {})[0] ?? 'none');
        }
      }
    }
    const wrong: string[] = [];
    for (const route of routes) {
      const key = `${route.method.toUpperCase()} ${route.path.replace(/:([A-Za-z]+)/g, '{$1}')}`;
      const expected = route.guards.includes(StaffAuthGuard) ? 'staff' : route.guards.includes(JwtAuthGuard) ? 'patient' : 'none';
      if (declared.get(key) !== expected) wrong.push(`${key}: documented ${declared.get(key)}, guarded ${expected}`);
    }
    expect(wrong).toEqual([]);
    // Public routes: the named ones, plus the refresh route, which its own cookie protects.
    expect([...declared].filter(([, scheme]) => scheme === 'none').map(([key]) => key).sort()).toEqual([...PUBLIC_ROUTES, 'POST /auth/refresh'].sort());
  });

  it('never fails with a server error when a path value is a built-in object name (F-02)', async () => {
    const token = (await login(app, await createVerifiedAccount(app, prisma))).accessToken;
    const names = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype'];
    const failures: string[] = [];
    for (const route of routes.filter((candidate) => candidate.guards.includes(JwtAuthGuard) && candidate.path.includes(':'))) {
      for (const name of names) {
        const response = await api()[route.method as 'get'](fill(route.path, name)).set('Authorization', `Bearer ${token}`).send({});
        if (response.status >= 500) failures.push(`${route.method.toUpperCase()} ${route.path} with ${name}: ${response.status}`);
      }
    }
    expect(failures).toEqual([]);
  }, 300_000);

  it("answers another account's ids exactly as it answers missing ids, and changes nothing of hers (G5)", async () => {
    const her = await createVerifiedAccount(app, prisma);
    const intruder = await createVerifiedAccount(app, prisma);
    const other = await createVerifiedAccount(app, prisma);
    users.push(her.userId, intruder.userId, other.userId);
    await seedEveryTable(app, prisma, her.userId, other.userId, `probe-${randomUUID().slice(0, 8)}`);
    const token = (await login(app, intruder)).accessToken;

    const tables = await prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
      `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId'
         AND table_name IN (SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id')`,
    );
    const snapshot = async () => {
      const parts: string[] = [];
      for (const { table_name } of tables.filter((table) => !WORKER_TABLES.has(table.table_name))) {
        const rows = await prisma.$queryRawUnsafe<Array<{ h: string | null }>>(
          `SELECT md5(string_agg((to_jsonb(t) - ${WORKER_COLUMNS[table_name] ?? "''"})::text, '|' ORDER BY t."id")) AS h FROM "${table_name}" t WHERE t."userId" = $1`, her.userId);
        parts.push(`${table_name}:${rows[0].h ?? ''}`);
      }
      return parts;
    };
    const ids: string[] = [];
    for (const { table_name } of tables) {
      const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id"::text AS id FROM "${table_name}" WHERE "userId" = $1`, her.userId);
      ids.push(...rows.map((row) => row.id));
    }
    expect(ids.length).toBeGreaterThan(30);

    const before = await snapshot();
    const differences: Array<{ route: string; id: string; hers: number; missing: number; body: boolean }> = [];
    const errors: string[] = [];
    let requests = 0;
    const patientRoutes = routes.filter((route) => route.guards.includes(JwtAuthGuard) && route.path.includes(':'));
    for (const route of patientRoutes) {
      const missing = await api()[route.method as 'get'](fill(route.path, randomUUID())).set('Authorization', `Bearer ${token}`).send({});
      for (const id of ids) {
        const response = await api()[route.method as 'get'](fill(route.path, id)).set('Authorization', `Bearer ${token}`).send({});
        requests += 1;
        if (response.status >= 500) errors.push(`${route.method} ${route.path} ${response.status}`);
        const strip = (body: unknown) => JSON.stringify(body).replace(/[0-9a-f-]{36}|"requestId":"[^"]*"|"timestamp":"[^"]*"/gi, '');
        if (response.status !== missing.status || strip(response.body) !== strip(missing.body)) {
          differences.push({ route: `${route.method.toUpperCase()} ${route.path}`, id, hers: response.status, missing: missing.status, body: response.status === missing.status });
        }
      }
    }
    const after = await snapshot();
    const changed = before.filter((entry, index) => entry !== after[index]).map((entry) => entry.split(':')[0]);
    if (out) writeFileSync(`${out}/cross-account.json`, JSON.stringify({ routes: patientRoutes.length, ids: ids.length, requests, changed, differences, errors }, null, 1));
    expect(after).toEqual(before);
    const actedOn = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) AS n FROM "CheckInOccurrence" WHERE "userId" = $1
         AND ("status"::text IN ('ANSWERED', 'SKIPPED', 'DEFERRED', 'CANCELLED') OR "answeredAt" IS NOT NULL OR "deferCount" > 0 OR "wellbeingCheckInId" IS NOT NULL)`, her.userId);
    expect(Number(actedOn[0].n)).toBe(0);
    expect(errors).toEqual([]);
    expect([...new Set(differences.map((entry) => entry.route))].sort()).toEqual(KNOWN_CROSS_ACCOUNT_DIFFERENCES);
    expect(differences.every((entry) => entry.hers === entry.missing)).toBe(true);
  }, 900_000);
});
