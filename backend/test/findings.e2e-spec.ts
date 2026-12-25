import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput } from '../src/modules/findings/analysis-definition.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { FindingsReadService } from '../src/modules/findings/findings-read.service.js';
import { FindingInputReader } from '../src/modules/findings/finding-input-reader.js';
import { IntelligenceMetrics } from '../src/modules/findings/intelligence-metrics.service.js';
import { computeInputHash } from '../src/modules/findings/input-hash.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { OutboxRelayService } from '../src/modules/outbox/outbox-relay.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { registerTestStaff, removeTestStaff } from './helpers/staff-cleanup.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M7.1 stage B against real PostgreSQL, Redis and BullMQ (plan §3.4, §3.5, §7): the findings store, the
 * generic outbox and the recalculation worker. Every analysis and rule here is synthetic and exists only
 * for the length of this file: the production registry is empty (plan D1).
 */
describe('Findings store, outbox and recalculation (e2e, M7.1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let registry: AnalysisRegistry;
  let compute: ReturnType<typeof computingNow>;
  let reads: FindingsReadService;
  let recalculation: RecalculationService;
  let relay: OutboxRelayService;
  const users: string[] = [];
  const staffIds: string[] = [];
  const productionAnalyses: { keys: string[] } = { keys: [] };

  const newUser = async () => {
    const user = await prisma.user.create({
      data: { email: `findings.${randomUUID()}@femme.test`, passwordHash: 'not-a-real-hash', status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    users.push(user.id);
    return user.id;
  };
  const newEvent = (userId: string, title = 'Synthetic event') =>
    prisma.healthEvent.create({ data: { userId, type: 'OTHER', title, occurredAt: new Date(), source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
  const correct = (userId: string, id: string, title: string) =>
    prisma.$transaction(async (tx) => {
      const context = JSON.stringify({ actorKind: 'PATIENT', actorId: userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
      await tx.$executeRaw`SELECT set_config('femme.revision_context', ${context}, true)`;
      return tx.healthEvent.update({ where: { id }, data: { title } });
    });
  const waitFor = async <T>(read: () => Promise<T | null | undefined | false>, timeoutMs = 20_000): Promise<T> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('Timed out waiting for the expected state');
  };

  /** A synthetic analysis: counts the owner's health events. Deterministic, no clock, no network. */
  let analysisCounter = 0;
  const analysis = (over: Partial<AnalysisDefinition> = {}): AnalysisDefinition => {
    analysisCounter += 1;
    const key = `synthetic-count-${analysisCounter}-${randomUUID().slice(0, 8)}`;
    const run = (input: AnalysisRunInput): AnalysisRunOutput => {
      const rows = input.tables.flatMap((table) => table.rows);
      if (rows.length === 0) {
        return { outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'], dataQuality: { records: 0 }, missingInformation: ['No health events recorded'], limitations: ['Synthetic analysis'], uncertainty: { level: 'UNKNOWN' } };
      }
      const titles = rows.map((row) => (typeof row.title === 'string' ? row.title : '')).sort();
      return { outcome: 'RESULT', result: { count: rows.length, titles }, dataQuality: { records: rows.length }, missingInformation: [], limitations: ['Synthetic analysis'], uncertainty: { level: 'LOW' } };
    };
    const goldenInput: AnalysisRunInput = {
      evaluationDate: '2026-01-01', findingType: 'event-count', subjectKey: '', rules: [], records: [],
      tables: [{ table: 'HealthEvent', fingerprint: 'a'.repeat(32), rows: [{ title: 'b' }, { title: 'a' }] }],
    };
    const definition: AnalysisDefinition = {
      key, version: 1, contentClass: 'VALIDATED_CALCULATION', findingTypes: ['event-count'], purpose: 'CYCLE_PREDICTION', scopes: ['INTELLIGENCE_INSIGHTS'], rules: [],
      collect: async (context) => {
        await context.readTable('HealthEvent');
      },
      run,
      golden: [{ name: 'two events', input: goldenInput, expected: run(goldenInput), expectedInputHash: computeInputHash({ key, version: 1 }, goldenInput) }],
      ...over,
    };
    registry.register(definition);
    return definition;
  };
  const allow = () => vi.spyOn(app.get(AccessControlService), 'authorize').mockResolvedValue({ authorized: true, reason: 'RESOURCE_OWNER' });
  const deny = () => vi.spyOn(app.get(AccessControlService), 'authorize').mockResolvedValue({ authorized: false, reason: 'CONSENT_NOT_ACTIVE' as never });
  const finding = (id: string) => prisma.finding.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    registry = app.get(AnalysisRegistry);
    productionAnalyses.keys = registry.all().map((analysis) => analysis.key).sort();
    compute = computingNow(app);
    reads = app.get(FindingsReadService);
    recalculation = app.get(RecalculationService);
    relay = app.get(OutboxRelayService);
  }, 60_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    // Synthetic events are finished (dead) before removal: the database removes only finished events.
    await prisma.outboxEvent.updateMany({ where: { type: { startsWith: 'synthetic.' }, status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await prisma.outboxEvent.deleteMany({ where: { type: { startsWith: 'synthetic.' } } });
    await removeTestStaff(prisma, staffIds);
    await app.close();
  });

  it('registers only the analyses the plans allow: M7.1 shipped none, M7.2 adds the cycle prediction (plan D1), M7.3 adds the recurring patterns (plan D3), M10.3 to M10.5 the migraine, PCOS and thyroid monthly summaries, M11.4 the stored relationship findings', () => {
    expect([...productionAnalyses.keys].sort()).toEqual(['adenomyosis-monthly', 'cross-condition-relationship', 'cycle-patterns', 'cycle-prediction', 'endometriosis-monthly', 'menopause-monthly', 'migraine-monthly', 'pattern-discovery', 'pcos-monthly', 'thyroid-monthly']);
  });

  describe('computing a finding', () => {
    it('writes a typed, pinned-to-its-inputs finding with the system provenance and a reproducible hash', async () => {
      const userId = await newUser();
      await newEvent(userId, 'one');
      await newEvent(userId, 'two');
      const definition = analysis();
      const authorize = allow();

      const outcome = await compute.compute(userId, definition.key, { findingType: 'event-count' });
      expect(outcome.status).toBe('WRITTEN');
      const id = (outcome as { findingId: string }).findingId;

      const view = await reads.get(userId, id);
      expect(view).toMatchObject({
        analysisKey: definition.key, analysisVersion: 1, findingType: 'event-count', contentClass: 'VALIDATED_CALCULATION', outcome: 'RESULT',
        status: 'CURRENT', current: true, provenance: { source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
        consentPurpose: 'CYCLE_PREDICTION', result: { count: 2, titles: ['one', 'two'] },
      });
      expect(view.inputs).toEqual([{ recordTable: 'HealthEvent', recordId: null, wholeTable: true, recordRevision: null }]);
      expect(view.inputHash).toMatch(/^[0-9a-f]{64}$/);
      expect(authorize).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ actorId: userId, ownerId: userId, purpose: 'CYCLE_PREDICTION', requiredScopes: ['INTELLIGENCE_INSIGHTS'] }),
      );

      // Same inputs and versions: the same hash (INT-007).
      const again = await compute.compute(userId, definition.key, { findingType: 'event-count' });
      const second = await reads.get(userId, (again as { findingId: string }).findingId);
      expect(second.inputHash).toBe(view.inputHash);
      // ...and the earlier finding was superseded, never rewritten.
      expect((await finding(id)).status).toBe('SUPERSEDED');
      expect((await finding(id)).supersededById).toBe(second.id);
    });

    it('hashes exactly what it read, with the evaluation date, and a runner cannot change what is stored', async () => {
      const userId = await newUser();
      await newEvent(userId, 'only');
      const seen: string[] = [];
      const base = analysis();
      const definition = analysis({
        // A misbehaving runner that edits its own input: the stored hash must still describe what was read.
        run: (input: AnalysisRunInput): AnalysisRunOutput => {
          if (input.evaluationDate === '2026-01-01') return base.run(input); // the golden case
          seen.push(input.evaluationDate);
          const result = base.run(input);
          input.tables[0].rows.push({ title: 'injected' });
          return result;
        },
      });
      allow();
      const outcome = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };
      const read = await app.get(FindingInputReader).readTable(userId, 'HealthEvent');
      const today = new Date().toISOString().slice(0, 10);
      expect(seen).toEqual([today]);
      const expected = computeInputHash(
        { key: definition.key, version: 1 },
        { evaluationDate: today, findingType: 'event-count', subjectKey: '', rules: [], records: [], tables: [read] },
      );
      expect((await reads.get(userId, outcome.findingId)).inputHash).toBe(expected);
    });

    it('asks access control for the scopes the analysis declares', async () => {
      const userId = await newUser();
      const definition = analysis({ scopes: ['LAB_RESULTS', 'INTELLIGENCE_INSIGHTS'] });
      const authorize = allow();
      await compute.compute(userId, definition.key, { findingType: 'event-count' });
      expect(authorize).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ requiredScopes: ['LAB_RESULTS', 'INTELLIGENCE_INSIGHTS'], purpose: 'CYCLE_PREDICTION' }));
    });

    it('stores an explicit insufficient-data finding instead of guessing (FND-033)', async () => {
      const userId = await newUser();
      const definition = analysis();
      allow();
      const outcome = await compute.compute(userId, definition.key, { findingType: 'event-count' });
      const view = await reads.get(userId, (outcome as { findingId: string }).findingId);
      expect(view).toMatchObject({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['NOT_ENOUGH_RECORDS'], result: null, missingInformation: ['No health events recorded'] });
    });

    it('writes nothing without consent or access (no consent, no calculation)', async () => {
      const userId = await newUser();
      const definition = analysis();
      deny();
      const outcome = await compute.compute(userId, definition.key, { findingType: 'event-count' });
      expect(outcome).toMatchObject({ status: 'NOT_AUTHORIZED' });
      expect(await prisma.finding.count({ where: { userId } })).toBe(0);
    });

    it('refuses an unknown analysis, an undeclared finding type and a malformed subject key', async () => {
      const userId = await newUser();
      const definition = analysis();
      allow();
      await expect(compute.compute(userId, 'no-such-analysis', { findingType: 'event-count' })).rejects.toMatchObject({ status: 404 });
      await expect(compute.compute(userId, definition.key, { findingType: 'other-type' })).rejects.toMatchObject({ status: 400 });
      await expect(compute.compute(userId, definition.key, { findingType: 'event-count', subjectKey: 'has space' })).rejects.toMatchObject({ status: 400 });
    });

    it('refuses an output with text the database cannot store, and one nested too deeply (F3)', async () => {
      const userId = await newUser();
      for (const title of ['a', 'b', 'c', 'd']) await newEvent(userId, title);
      const base = analysis();
      const deep = (levels: number) => {
        let value: Record<string, unknown> = {};
        for (let i = 0; i < levels; i += 1) value = { a: value };
        return value;
      };
      const failing = (result: unknown) =>
        analysis({
          run: (input: AnalysisRunInput): AnalysisRunOutput =>
            input.tables.flatMap((table) => table.rows).length === 4
              ? { outcome: 'RESULT', result: result as never, dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} }
              : base.run(input),
        });
      allow();
      for (const [label, result, pattern] of [
        ['lone high surrogate', { note: '\ud800' }, /not well-formed Unicode/],
        ['lone low surrogate in a key', { ['k\udc00']: 1 }, /not well-formed Unicode/],
        ['50 000 levels', deep(50_000), /nested too deeply/],
      ] as const) {
        const definition = failing(result);
        await expect(compute.compute(userId, definition.key, { findingType: 'event-count' }), label).rejects.toThrow(pattern);
      }
      expect(await prisma.finding.count({ where: { userId } })).toBe(0);
    });

    it('never stores a defective analysis output, and leaves nothing partial', async () => {
      const userId = await newUser();
      for (const title of ['a', 'b', 'c']) await newEvent(userId, title);
      // Valid on its golden case (two rows); defective on three: the result carries a NUL character (TD-75).
      const base = analysis();
      registry.all(); // the base analysis stays registered; the defective one reuses its golden shape
      const definition = analysis({
        run: (input: AnalysisRunInput): AnalysisRunOutput => {
          const rows = input.tables.flatMap((table) => table.rows);
          return rows.length === 3
            ? { outcome: 'RESULT', result: { note: 'bad\u0000text' }, dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} }
            : base.run(input);
        },
      });
      allow();
      await expect(compute.compute(userId, definition.key, { findingType: 'event-count' })).rejects.toThrow(/invalid output: contains a NUL character/);
      expect(await prisma.finding.count({ where: { userId } })).toBe(0);
      expect(await prisma.findingInput.count({ where: { userId } })).toBe(0);
    });
  });

  describe('recalculation after a correction (OPS-030, HDF-022)', () => {
    it('marks the finding stale, relays the event, recalculates and supersedes it', async () => {
      const userId = await newUser();
      const event = await newEvent(userId, 'before');
      const definition = analysis();
      allow();
      const first = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };

      await correct(userId, event.id, 'after');
      const stale = await finding(first.findingId);
      expect(stale.status).toBe('STALE');
      expect((await reads.get(userId, first.findingId)).current).toBe(false);
      const outbox = await prisma.outboxEvent.findUniqueOrThrow({ where: { type_dedupeKey: { type: 'finding.stale', dedupeKey: first.findingId } } });
      expect(outbox.payload).toEqual({ findingId: first.findingId });

      // The relay delivers the event and the worker recalculates (idempotent job ID).
      await relay.runOnce();
      const replacement = await waitFor(async () => {
        const row = await prisma.finding.findFirst({ where: { userId, analysisKey: definition.key, status: 'CURRENT' } });
        return row;
      });
      expect(replacement.id).not.toBe(first.findingId);
      expect((await finding(first.findingId)).status).toBe('SUPERSEDED');
      expect((await finding(first.findingId)).supersededById).toBe(replacement.id);
      expect(replacement.result).toEqual({ count: 1, titles: ['after'] });
      expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })).status).toBe('DELIVERED');

      // A redelivery or a replay of the same job changes nothing.
      expect(await recalculation.recalculate(first.findingId)).toEqual({ status: 'NOT_STALE' });
      expect(await prisma.finding.count({ where: { userId, analysisKey: definition.key } })).toBe(2);
      const history = await reads.history(userId, replacement.id);
      expect(history.map((entry) => entry.status)).toEqual(['CURRENT', 'SUPERSEDED']);
    });

    it('recalculates the same subject, so findings of other subjects are untouched', async () => {
      const userId = await newUser();
      const event = await newEvent(userId, 'before');
      const definition = analysis();
      allow();
      const a = (await compute.compute(userId, definition.key, { findingType: 'event-count', subjectKey: 'subject-a' })) as { findingId: string };
      const b = (await compute.compute(userId, definition.key, { findingType: 'event-count', subjectKey: 'subject-b' })) as { findingId: string };
      expect((await finding(a.findingId)).status).toBe('CURRENT');
      await correct(userId, event.id, 'after');
      expect((await finding(a.findingId)).status).toBe('STALE');
      expect((await finding(b.findingId)).status).toBe('STALE');
      const outcome = await recalculation.recalculate(a.findingId);
      expect(outcome.status).toBe('RECALCULATED');
      const replacement = await prisma.finding.findUniqueOrThrow({ where: { id: (outcome as { findingId: string }).findingId } });
      expect(replacement.subjectKey).toBe('subject-a');
      expect((await finding(b.findingId)).status).toBe('STALE');
      expect((await finding(a.findingId)).supersededById).toBe(replacement.id);
    });

    it('keeps the finding stale, and never current, when consent is not active at recalculation (D9)', async () => {
      const userId = await newUser();
      const event = await newEvent(userId);
      const definition = analysis();
      const authorize = allow();
      const first = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };
      await correct(userId, event.id, 'changed');
      authorize.mockRestore();
      deny();
      expect(await recalculation.recalculate(first.findingId)).toMatchObject({ status: 'NOT_AUTHORIZED' });
      expect((await finding(first.findingId)).status).toBe('STALE');
      expect(await prisma.finding.count({ where: { userId, analysisKey: definition.key } })).toBe(1);
      expect((await reads.list(userId))[0]).toMatchObject({ status: 'STALE', current: false });
    });

    it('reports a stale finding whose analysis is no longer registered, and keeps it stale', async () => {
      const userId = await newUser();
      const event = await newEvent(userId);
      const definition = analysis();
      allow();
      const first = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };
      await correct(userId, event.id, 'changed');
      vi.spyOn(registry, 'latest').mockReturnValue(undefined);
      expect(await recalculation.recalculate(first.findingId)).toEqual({ status: 'ANALYSIS_NOT_REGISTERED' });
      expect((await finding(first.findingId)).status).toBe('STALE');
    });

    it('treats a removed finding as done', async () => {
      expect(await recalculation.recalculate('does-not-exist')).toEqual({ status: 'GONE' });
    });

    it('recomputes when an input changes during the calculation, so a stale result is never stored as current', async () => {
      const userId = await newUser();
      const event = await newEvent(userId, 'first');
      let interfered = false;
      const definition = analysis({
        collect: async (context) => {
          await context.readTable('HealthEvent');
          if (!interfered) {
            interfered = true;
            // A correction commits after the analysis read the table and before its finding commits.
            await correct(userId, event.id, 'changed meanwhile');
          }
        },
      });
      allow();
      const outcome = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };
      const view = await reads.get(userId, outcome.findingId);
      expect((await app.get(IntelligenceMetrics).snapshot()).counters.input_changed_retry).toBeGreaterThanOrEqual(1);
      expect(view.result).toEqual({ count: 1, titles: ['changed meanwhile'] });
      expect(view.status).toBe('CURRENT');
      expect(await prisma.finding.count({ where: { userId } })).toBe(1);
    });

    it('serialises two simultaneous calculations of one slot into one live finding', async () => {
      const userId = await newUser();
      await newEvent(userId);
      const definition = analysis();
      allow();
      const results = await Promise.allSettled([
        compute.compute(userId, definition.key, { findingType: 'event-count' }),
        compute.compute(userId, definition.key, { findingType: 'event-count' }),
      ]);
      expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
      expect(await prisma.finding.count({ where: { userId, status: { in: ['CURRENT', 'STALE'] } } })).toBe(1);
      expect(await prisma.finding.count({ where: { userId } })).toBe(2);
    });
  });

  describe('rule pins and start-up verification (CXI-046, INT-004, D7)', () => {
    const insertRule = async (status: 'APPROVED' | 'DRAFT' | 'RETIRED') => {
      const tag = randomUUID().replace(/-/g, '').slice(0, 12);
      const author = `m71a${tag}`;
      const reviewer = `m71r${tag}`;
      for (const id of [author, reviewer]) {
        await prisma.$executeRawUnsafe(`INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('${id}','${id}@findings.test','Synthetic','ACTIVE',NOW())`);
        registerTestStaff(id);
        staffIds.push(id);
      }
      const key = `synthetic-rule-${tag}`;
      await prisma.$executeRawUnsafe(`
        INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
          VALUES ('src${tag}','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'${reviewer}',NOW(),'HIGH','MODERATE','Synthetic applicability','${reviewer}',NOW(),CURRENT_DATE + 365);
        INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def${tag}','${key}','CALCULATION_METHOD','${author}');
        INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","authorId","updatedAt")
          VALUES ('ver${tag}','def${tag}',1,ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','${author}',NOW());
      `);
      if (status !== 'DRAFT') {
        await prisma.$executeRawUnsafe(`
          INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('ver${tag}','src${tag}');
          UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='ver${tag}';
          UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='${reviewer}',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='ver${tag}';
        `);
      }
      if (status === 'RETIRED') {
        await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='ver${tag}'`);
      }
      return { key, versionId: `ver${tag}` };
    };

    it('pins the exact rule version and indexes the analysis in the usage index (GOV-034)', async () => {
      const userId = await newUser();
      await newEvent(userId);
      const rule = await insertRule('APPROVED');
      const definition = analysis({ rules: [{ key: rule.key, version: 1 }] });
      allow();
      const outcome = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };
      const view = await reads.get(userId, outcome.findingId);
      expect(view.rules).toEqual([{ key: rule.key, kind: 'CALCULATION_METHOD', version: 1 }]);
      const usage = await prisma.ruleUsage.findMany({ where: { ruleVersionId: rule.versionId } });
      expect(usage.map((row) => [row.consumerType, row.consumerRef])).toEqual([['FINDING', `analysis:${definition.key}@1`]]);
      // The rule version is pinned: it cannot be removed while a finding uses it.
      await expect(prisma.$executeRawUnsafe(`DELETE FROM "RuleVersion" WHERE "id"='${rule.versionId}'`)).rejects.toThrow();
    });

    it('refuses to start when an analysis reads a rule that is not approved, or does not exist', async () => {
      const draft = await insertRule('DRAFT');
      const bad = analysis({ rules: [{ key: draft.key, version: 1 }] });
      await expect(registry.verify()).rejects.toThrow(/not approved|does not exist/);
      const stale = registry as unknown as { byKey: Map<string, unknown> };
      stale.byKey.delete(bad.key);
      const missing = analysis({ rules: [{ key: 'synthetic-rule-missing', version: 1 }] });
      await expect(registry.verify()).rejects.toThrow(/does not exist/);
      stale.byKey.delete(missing.key);
      await expect(registry.verify()).resolves.toBeUndefined();
    });

    it('refuses to start when a declared rule has been retired', async () => {
      const rule = await insertRule('RETIRED');
      const definition = analysis({ rules: [{ key: rule.key, version: 1 }] });
      await expect(registry.verify()).rejects.toThrow(/not approved/);
      (registry as unknown as { byKey: Map<string, unknown> }).byKey.delete(definition.key);
      await expect(registry.verify()).resolves.toBeUndefined();
    });

    it('refuses to calculate with a rule that was retired after the analysis was registered', async () => {
      const userId = await newUser();
      const rule = await insertRule('RETIRED');
      const definition = analysis({ rules: [{ key: rule.key, version: 1 }] });
      allow();
      await expect(compute.compute(userId, definition.key, { findingType: 'event-count' })).rejects.toMatchObject({ status: 400 });
      expect(await prisma.finding.count({ where: { userId } })).toBe(0);
      (registry as unknown as { byKey: Map<string, unknown> }).byKey.delete(definition.key);
    });
  });

  describe('the input reader stays inside one owner', () => {
    it('never returns another owner\'s record or rows', async () => {
      const her = await newUser();
      const other = await newUser();
      const event = await newEvent(her, 'hers');
      await newEvent(other, 'theirs');
      const reader = app.get(FindingInputReader);
      expect(await reader.readRecord(other, 'HealthEvent', event.id)).toBeNull();
      expect((await reader.readRecord(her, 'HealthEvent', event.id))?.values.title).toBe('hers');
      expect((await reader.readTable(her, 'HealthEvent')).rows.map((row) => row.title)).toEqual(['hers']);
      expect((await reader.readTable(other, 'HealthEvent')).rows.map((row) => row.title)).toEqual(['theirs']);
    });
  });

  describe('owner isolation of reads', () => {
    it('lets an owner read only her own findings', async () => {
      const her = await newUser();
      const other = await newUser();
      await newEvent(her);
      const definition = analysis();
      allow();
      const outcome = (await compute.compute(her, definition.key, { findingType: 'event-count' })) as { findingId: string };
      expect(await reads.list(other)).toEqual([]);
      await expect(reads.get(other, outcome.findingId)).rejects.toMatchObject({ status: 404 });
      await expect(reads.history(other, outcome.findingId)).rejects.toMatchObject({ status: 404 });
      expect((await reads.list(her)).map((row) => row.id)).toEqual([outcome.findingId]);
    });

    it('deletes findings, inputs and pins with her account', async () => {
      const userId = await newUser();
      await newEvent(userId);
      const definition = analysis();
      allow();
      const outcome = (await compute.compute(userId, definition.key, { findingType: 'event-count' })) as { findingId: string };
      await prisma.user.delete({ where: { id: userId } });
      expect(await prisma.finding.count({ where: { id: outcome.findingId } })).toBe(0);
      expect(await prisma.findingInput.count({ where: { findingId: outcome.findingId } })).toBe(0);
    });
  });

  describe('generic outbox relay (TD-22)', () => {
    const enqueue = (dedupeKey: string, extra: Record<string, unknown> = {}) =>
      prisma.outboxEvent.create({ data: { type: 'synthetic.unknown', dedupeKey, payload: { id: 'abc' }, ...extra } });

    it('retries an event with no publisher with backoff and dead-letters it after the attempt limit', async () => {
      const event = await enqueue(`noPublisher-${randomUUID()}`);
      await relay.runOnce();
      const retried = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
      expect(retried).toMatchObject({ status: 'PENDING', lastError: 'NO_PUBLISHER' });
      expect(retried.attempts).toBeGreaterThanOrEqual(1);
      expect(retried.availableAt.getTime()).toBeGreaterThan(Date.now());

      await prisma.outboxEvent.update({ where: { id: event.id }, data: { attempts: 11, availableAt: new Date() } });
      await relay.runOnce();
      const dead = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
      expect(dead).toMatchObject({ status: 'DEAD', lastError: 'NO_PUBLISHER', lockToken: null });
    });

    it('reclaims an event whose lease expired (a crashed relay) and does not touch a live lease', async () => {
      const lease = async (dedupeKey: string, lockedAt: Date, lockToken: string) => {
        const created = await enqueue(dedupeKey);
        return prisma.outboxEvent.update({ where: { id: created.id }, data: { status: 'PROCESSING', lockedAt, lockToken, attempts: 1 } });
      };
      const stuck = await lease(`stuck-${randomUUID()}`, new Date(Date.now() - 10 * 60_000), 'dead-relay');
      const live = await lease(`live-${randomUUID()}`, new Date(), 'live-relay');
      await relay.runOnce();
      const reclaimed = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: stuck.id } });
      expect(reclaimed.attempts).toBe(2);
      expect(reclaimed.lockToken).not.toBe('dead-relay');
      const untouched = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: live.id } });
      expect(untouched).toMatchObject({ status: 'PROCESSING', lockToken: 'live-relay', attempts: 1 });
    });

    it('does not claim an event that is not yet due', async () => {
      const event = await enqueue(`later-${randomUUID()}`, { availableAt: new Date(Date.now() + 3_600_000) });
      await relay.runOnce();
      expect(await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).toMatchObject({ status: 'PENDING', attempts: 0 });
    });

    it('does not wait for an event another relay holds (skip locked)', async () => {
      const event = await enqueue(`locked-${randomUUID()}`);
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => { release = resolve; });
      let locked: () => void = () => undefined;
      const lockedReady = new Promise<void>((resolve) => { locked = resolve; });
      const holder = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "OutboxEvent" WHERE "id" = ${event.id} FOR UPDATE`;
        locked();
        await held;
      });
      await lockedReady;
      try {
        const run = await Promise.race([relay.runOnce(), new Promise<'blocked'>((resolve) => setTimeout(() => resolve('blocked'), 4_000))]);
        expect(run).not.toBe('blocked');
      } finally {
        release();
        await holder;
      }
      expect(await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).toMatchObject({ status: 'PENDING', attempts: 0 });
    });

    it('a relay that lost its lease cannot mark the event delivered or failed (fencing)', async () => {
      const created = await enqueue(`fence-${randomUUID()}`);
      await prisma.outboxEvent.update({ where: { id: created.id }, data: { status: 'PROCESSING', lockedAt: new Date(), lockToken: 'new-owner', attempts: 2 } });
      const stale = { id: created.id, type: 'synthetic.unknown', dedupeKey: created.dedupeKey, payload: { id: 'abc' }, correlationId: null, attempts: 2, lockToken: 'old-owner' };
      const internals = relay as unknown as { markDelivered(e: typeof stale): Promise<void>; markFailed(e: typeof stale, error: unknown): Promise<string> };
      await internals.markDelivered(stale);
      await internals.markFailed(stale, new Error('x'));
      expect(await prisma.outboxEvent.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ status: 'PROCESSING', lockToken: 'new-owner', attempts: 2 });
    });

    it('does not let one hung publisher stall the relay or the events behind it (F2)', async () => {
      const publishers = (relay as unknown as { publishers: { register(type: string, fn: (event: { id: string }) => Promise<void>): void } }).publishers;
      const internals = relay as unknown as { publishTimeoutMs: number };
      const delivered: string[] = [];
      publishers.register('synthetic.hang', () => new Promise<void>(() => undefined));
      publishers.register('synthetic.after-hang', async (event) => {
        delivered.push(event.id);
      });
      const previous = internals.publishTimeoutMs;
      internals.publishTimeoutMs = 300;
      try {
        const hung = await prisma.outboxEvent.create({ data: { type: 'synthetic.hang', dedupeKey: `hang-${randomUUID()}`, payload: { id: 'abc' } } });
        const behind = await prisma.outboxEvent.create({ data: { type: 'synthetic.after-hang', dedupeKey: `behind-${randomUUID()}`, payload: { id: 'abc' }, availableAt: new Date(Date.now() + 1) } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        const finished = await Promise.race([relay.runOnce().then(() => 'finished'), new Promise((resolve) => setTimeout(() => resolve('stalled'), 6_000))]);
        expect(finished).toBe('finished');
        expect(await prisma.outboxEvent.findUniqueOrThrow({ where: { id: behind.id } })).toMatchObject({ status: 'DELIVERED' });
        expect(delivered).toContain(behind.id);
        const retried = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: hung.id } });
        expect(retried).toMatchObject({ status: 'PENDING', lastError: 'PUBLISH_TIMEOUT', lockToken: null });
        expect(retried.attempts).toBeGreaterThanOrEqual(1);
        // the next pass runs: the relay is not stuck
        await expect(Promise.race([relay.runOnce().then(() => 'finished'), new Promise((resolve) => setTimeout(() => resolve('stalled'), 6_000))])).resolves.toBe('finished');
      } finally {
        internals.publishTimeoutMs = previous;
      }
    });

    it('delivers each event once even when two relay passes run together', async () => {
      const registryOfPublishers = (relay as unknown as { publishers: { register(type: string, fn: (event: { id: string }) => Promise<void>): void } }).publishers;
      const seen: string[] = [];
      registryOfPublishers.register('synthetic.delivered', async (event) => {
        seen.push(event.id);
      });
      const events = await Promise.all(Array.from({ length: 5 }, (_, index) => prisma.outboxEvent.create({ data: { type: 'synthetic.delivered', dedupeKey: `d-${index}-${randomUUID()}`, payload: { id: 'abc' } } })));
      await Promise.all([relay.runOnce(), relay.runOnce()]);
      await waitFor(async () => (await prisma.outboxEvent.count({ where: { id: { in: events.map((e) => e.id) }, status: 'DELIVERED' } })) === 5);
      expect(seen.filter((id) => events.some((event) => event.id === id))).toHaveLength(5);
      await prisma.outboxEvent.deleteMany({ where: { type: 'synthetic.delivered' } });
    });
  });
});
