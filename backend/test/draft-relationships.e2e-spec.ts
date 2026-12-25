import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { parseRelationship } from '../src/modules/cross-condition/relationship/relationship-contract.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M11.5 stage D: the draft relationships reach the registry **as drafts and nothing more**, through the same staff API
 * and permissions as anyone's. No draft can be seen by the engine, and none can be approved as it stands.
 */
describe('Draft relationships in the registry (e2e, M11.5 stage D)', () => {
  interface Draft {
    key: string;
    requiredInputs: string[];
    parameters: unknown;
    limitations: string;
    sources: string[];
    clinicianSets: string[];
  }
  let app: INestApplication;
  let prisma: PrismaService;
  let author: TestStaff;
  let approver: TestStaff;
  let base: string;
  let drafts: Draft[];
  let firstRun: { stdout: string; stderr: string };
  const prefix = `e2e-m115-${randomUUID().slice(0, 8)}-`;
  const http = () => request(app.getHttpServer());
  const reason = 'M11.5 stage D e2e';

  const load = (args: string[], token: string) =>
    promisify(execFile)(process.execPath, ['scripts/enter-draft-relationships.mjs', ...args], { env: { PATH: process.env.PATH, FEMME_STAFF_TOKEN: token } });
  const entered = () =>
    prisma.ruleDefinition.findMany({
      where: { key: { startsWith: prefix }, NOT: { key: { startsWith: `${prefix}again-` } } },
      include: { versions: { include: { evidence: { include: { evidenceSource: true } } } } },
      orderBy: { key: 'asc' },
    });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm115-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm115-approver');
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    drafts = (JSON.parse(await readFile('../docs/engineering/M11.5-DRAFT-RELATIONSHIPS.json', 'utf8')) as { relationships: Draft[] }).relationships;
    firstRun = await load(['--base-url', base, '--key-prefix', prefix], author.token);
  }, 180_000);

  afterAll(async () => {
    try {
      if (prisma) await removeTestStaff(prisma);
    } finally {
      await app?.close();
    }
  });

  it('enters all ten as drafts by the person who ran it, each one the engine can read, and prints no token', async () => {
    expect(drafts).toHaveLength(10);
    expect(firstRun.stdout).toContain('10 created, 0 already there.');
    expect(firstRun.stdout + firstRun.stderr).not.toContain(author.token);
    const rules = await entered();
    expect(rules.map((rule) => rule.key.slice(prefix.length))).toEqual(drafts.map((draft) => draft.key).sort());
    for (const rule of rules) {
      const draft = drafts.find((item) => `${prefix}${item.key}` === rule.key)!;
      expect(rule.kind).toBe('RELATIONSHIP');
      expect(rule.versions).toHaveLength(1);
      const [version] = rule.versions;
      expect([version.status, version.authorId === rule.createdById, version.reviewerId, version.approvedAt]).toEqual(['DRAFT', true, null, null]);
      expect(version.parameters).toEqual(draft.parameters);
      expect(parseRelationship(version.requiredInputs, version.parameters)).toMatchObject({ ok: true });
      expect(version.evidence).toHaveLength(draft.sources.length);
      // nobody has assessed a source: that is the reviewer's to do, and approval waits for it
      expect(version.evidence.every((item) => item.evidenceSource.reliability === 'NOT_ASSESSED')).toBe(true);
    }
    const seen = (await app.get(RuleRegistryService).approvedRelationships()).filter((item) => item.key.startsWith(prefix));
    expect(seen).toEqual([]);
  });

  it('running it again adds no rule and no source', async () => {
    const sources = await prisma.evidenceSource.count();
    const again = await load(['--base-url', base, '--key-prefix', prefix], author.token);
    expect(again.stdout).toContain('0 created, 10 already there.');
    expect(await entered()).toHaveLength(10);
    expect(await prisma.evidenceSource.count()).toBe(sources);
  });

  it('a source already registered is cited again, not registered twice', async () => {
    const sources = await prisma.evidenceSource.count();
    const other = await load(['--base-url', base, '--key-prefix', `${prefix}again-`], author.token);
    expect(other.stdout).toContain('10 created, 0 already there.');
    expect(await prisma.evidenceSource.count()).toBe(sources);
  });

  it('none can be approved as it stands: not by its author, and not by a second person while its source is unassessed or missing', async () => {
    for (const key of ['cycle-headache', 'headache-around-medicine-start']) {
      const rule = (await entered()).find((item) => item.key === `${prefix}${key}`)!;
      const path = `/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}`;
      await http().post(`${path}/submit`).set(staffBearer(author.token)).send({ reason }).expect(200);
      const approve = (who: TestStaff) => http().post(`${path}/approve`).set(staffBearer(who.token)).send({ reason, nextReviewDueOn: '2099-01-01' });
      await approve(author).expect(403);
      const refused = await approve(approver);
      expect([refused.status, (refused.body as { error?: string }).error]).toEqual([409, expect.any(String)]);
      expect((await prisma.ruleVersion.findUniqueOrThrow({ where: { id: rule.versions[0].id } })).status).toBe('IN_REVIEW');
    }
  });

  it('it is the unassessed source that holds it: once a reviewer assesses it, a second person can approve', async () => {
    const rule = (await entered()).find((item) => item.key === `${prefix}cycle-headache`)!;
    const [version] = rule.versions;
    await http().patch(`/staff/governance/evidence-sources/${version.evidence[0].evidenceSourceId}`).set(staffBearer(approver.token))
      .send({ reason, assessment: { reliability: 'HIGH', relevance: 'HIGH', applicability: 'Synthetic test assessment', nextAssessmentDue: '2099-01-01' } }).expect(200);
    const path = `/staff/governance/rules/${rule.id}/versions/${version.id}`;
    // nothing in the database looks at the placeholder numbers: setting them is the reviewer's duty (the reviewer pack)
    await http().post(`${path}/approve`).set(staffBearer(approver.token)).send({ reason, nextReviewDueOn: '2099-01-01' }).expect(200);
    await http().post(`${path}/retire`).set(staffBearer(approver.token)).send({ reason }).expect(200);
  });

  it('every number is either from a cited source or listed for the clinician, and said so in the limitations', () => {
    // the numbers the evidence notes give; anything else must be in "clinicianSets"
    const sourced: Record<string, string[]> = {
      'cycle-headache': ['minimumCycles', 'analyses.0.window.daysBefore', 'analyses.0.window.daysAfter', 'analyses.0.atLeast.cycles', 'analyses.0.atLeast.of', 'analyses.1.window.daysBefore', 'analyses.1.window.daysAfter'],
      'cycle-migraine-episodes': ['analyses.0.window.daysBefore', 'analyses.0.window.daysAfter', 'analyses.0.atLeast.cycles', 'analyses.0.atLeast.of'],
      'cycle-irritability': ['minimumCycles'],
      'headache-medicine-days': [],
      'pcos-cycle-lengths': ['analyses.0.shorterThan', 'analyses.0.longerThan'],
    };
    const numbers = (value: unknown, path: string[] = []): string[] =>
      typeof value === 'number' ? [path.join('.')] : value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => numbers(v, [...path, k])) : [];
    for (const draft of drafts) {
      expect(numbers(draft.parameters).sort(), draft.key).toEqual([...(sourced[draft.key] ?? []), ...draft.clinicianSets].sort());
      for (const path of draft.clinicianSets) expect(draft.limitations, draft.key).toContain(path);
    }
  });

  it('refuses to send a staff token over plain http to another machine', async () => {
    await expect(load(['--base-url', 'http://example.invalid'], author.token)).rejects.toMatchObject({ stderr: expect.stringContaining('only sent over https') });
  });
});
