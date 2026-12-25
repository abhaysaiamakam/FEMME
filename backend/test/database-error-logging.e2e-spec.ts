import { randomUUID } from 'node:crypto';

import { Logger, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { SymptomEntriesService } from '../src/modules/symptom-entries/symptom-entries.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { DATABASE_TEXT_PATTERNS } from '../src/observability/database-errors.js';
import { JsonLogger } from '../src/observability/json-logger.js';
// The redactor error monitoring applies before anything leaves the process (not part of its public entry point).
import { OperationTraceRegistry } from '../node_modules/@nestjs/observe/dist/services/operation-trace.registry.js';
import { LogRedactor } from '../node_modules/@nestjs/observe/dist/utils/log-redactor.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** R-43: no database error may carry what was being written into a log or into error monitoring. Synthetic values only. */
const MARK = 'ZEBRAWORD';

describe('database errors never carry written values (R-43)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId = '';
  let token = '';
  let email = '';

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    email = account.email;
    token = (await login(app, account)).accessToken;
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
    Logger.overrideLogger(false);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: userId } });
    await app?.close();
  });

  const symptom = (extra: object) => ({
    userId,
    name: `${MARK} cramps`,
    startedAt: new Date('2026-03-01T10:00:00Z'),
    ...WORKFLOW_PROVENANCE.patientStructuredEntry,
    ...extra,
  });

  /** Real errors, raised by PostgreSQL or Prisma, each holding the marker somewhere in its raw form. */
  const failures: Array<[string, () => Promise<unknown>]> = [
    ['check constraint (the rejected row is repeated)', () => prisma.symptomEntry.create({ data: symptom({ painScore: 99 }) })],
    ['unique key (the key is repeated)', () => prisma.user.create({ data: { id: randomUUID(), email, passwordHash: MARK } })],
    ['bad value for a database type', () => prisma.$queryRaw`SELECT ${`${MARK}`}::"MealType"`],
    ['bad number', () => prisma.$queryRaw`SELECT ${`${MARK}`}::text::integer`],
    ['query validation (the arguments are printed)', () => prisma.symptomEntry.create({ data: symptom({ nonsense: MARK }) as unknown as Prisma.SymptomEntryUncheckedCreateInput })],
    ['validation with very long text', () => prisma.symptomEntry.create({ data: symptom({ description: `${MARK} `.repeat(4000), nonsense: 1 }) as unknown as Prisma.SymptomEntryUncheckedCreateInput })],
  ];

  const failureOf = async (run: () => Promise<unknown>): Promise<Error> => {
    try {
      await run();
    } catch (error) {
      return error as Error;
    }
    throw new Error('expected a database error');
  };

  const everything = (error: Error) => `${error.message}\n${error.stack}\n${JSON.stringify(error)}\n${JSON.stringify((error as { cause?: unknown }).cause ?? null)}`;

  const logged = (write: (logger: JsonLogger) => void): string => {
    const lines: string[] = [];
    write(new JsonLogger({ level: 'verbose', write: (line) => lines.push(line) }));
    return lines.join('\n');
  };

  it('is a real test: most of these errors do hold the written value', async () => {
    const holding: string[] = [];
    for (const [name, run] of failures) if (everything(await failureOf(run)).includes(MARK) || (name.startsWith('unique') && everything(await failureOf(run)).includes(email))) holding.push(name);
    expect(holding).toEqual(expect.arrayContaining(['check constraint (the rejected row is repeated)', 'query validation (the arguments are printed)', 'validation with very long text']));
  });

  it.each(failures)('logs nothing of the value, however the error is passed: %s', async (_name, run) => {
    const error = await failureOf(run);
    const output = logged((logger) => {
      logger.error({ msg: 'request failed', err: error }, 'ApiExceptionFilter');
      logger.error(error);
      logger.warn({ msg: 'wrapped', err: new Error('outer', { cause: error }) });
      logger.error(error.message, error.stack, 'Library');
      logger.error({ msg: 'string field', error: error.message });
      logger.error({ msg: 'meta alone', meta: (error as { meta?: unknown }).meta });
    });
    expect(output).not.toContain(MARK);
    expect(output).not.toContain(email);
  });

  it('still says which operation, code and constraint failed, and where', async () => {
    const error = await failureOf(failures[0][1]);
    const record = JSON.parse(logged((logger) => logger.error({ msg: 'request failed', err: error })));
    expect(record.err).toMatchObject({
      name: 'PrismaClientKnownRequestError',
      sqlState: '23514',
      constraint: 'SymptomEntry_pain_score_range',
      message: expect.stringContaining('tx.symptomEntry.create'.replace('tx.', 'prisma.')),
    });
    expect(record.err.stack).toMatch(/database-error-logging\.e2e-spec\.ts:\d+:\d+/);
    expect(Object.keys(record.err).sort()).not.toContain('meta');
  });

  it.each(failures)('lets nothing of the value past the error-monitoring redactor: %s', async (_name, run) => {
    const error = await failureOf(run);
    const redactor = new LogRedactor({ patterns: [...DATABASE_TEXT_PATTERNS] });
    // The error payload monitoring really builds (it cuts a long stack into parts and redacts them apart).
    const build = Reflect.get(OperationTraceRegistry.prototype, 'toErrorPayload') as (this: object, error: Error) => unknown;
    const sent = JSON.stringify(build.call({ redactor, sourceContext: false }, error));
    expect(sent).not.toContain(MARK);
    expect(sent).not.toContain(email);
  });

  it('logs nothing of the value when a request fails in the database, and tells the client nothing', async () => {
    const lines: string[] = [];
    Logger.overrideLogger(new JsonLogger({ level: 'verbose', write: (line) => lines.push(line) }));
    vi.spyOn(app.get(SymptomEntriesService), 'createSymptom').mockImplementation(() => prisma.symptomEntry.create({ data: symptom({ painScore: 99 }) }) as never);

    const response = await request(app.getHttpServer())
      .post('/health/symptoms')
      .set({ Authorization: `Bearer ${token}` })
      .send({ name: `${MARK} cramps`, startedAt: '2026-03-01T10:00:00Z' })
      .expect(500);

    const output = lines.join('\n');
    expect(output).toContain('request failed');
    expect(output).toContain('SymptomEntry_pain_score_range');
    expect(output).not.toContain(MARK);
    expect(JSON.stringify(response.body)).not.toContain(MARK);
  });
});
