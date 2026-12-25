import { randomBytes, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONTENT_PUBLISHING_SETTING } from '../src/modules/governance/content-publication.service.js';
import { CONTENT_SERVING_SETTING } from '../src/modules/governance/content-serving.guard.js';
import { AiInputScreenService } from '../src/modules/ai-safety/ai-input-screen.service.js';
import { SAFETY_TEXT_RULE_FORMAT } from '../src/modules/ai-safety/safety-text-rule.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M13.3 stage A: the input screen against the real rule registry, reviewed content and help resources. Every rule, phrase, guidance text
 * and help line is SYNTHETIC test data: nothing here is clinical content. A language and region of this run only keep other content out.
 */
describe('AI input screen (e2e, M13.3 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let screen: AiInputScreenService;
  const staff = new Map<string, TestStaff>();
  const rules: string[] = [];
  const saved = [process.env[CONTENT_PUBLISHING_SETTING], process.env[CONTENT_SERVING_SETTING]];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const BASE = '/staff/governance';
  const reason = 'M13.3 e2e synthetic change';
  const DUE = '2027-12-08';
  const LANG = `en-${randomBytes(2).toString('hex')}`;
  const REGION = 'zz';
  const today = new Date().toISOString().slice(0, 10);
  const tag = randomUUID().slice(0, 8);

  const approved = async (key: string, title: string, body: string) => {
    const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };
    const sourceId = (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;
    const item = (await http().post(`${BASE}/content`).set(as('author')).send({ key, language: LANG, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice', title, body, evidenceSourceIds: [sourceId], reason }).expect(201)).body;
    const path = `${BASE}/content/${item.id}/versions/${item.versions[0].id}`;
    await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason }).expect(200);
    return { path, publish: () => http().post(`${path}/publish`).set(as('reviewer')).send({ reason }) };
  };
  const resource = JSON.stringify({ format: 'help-resource/1', region: REGION, language: LANG, service: 'Synthetic line', contact: 'SYNTHETIC-CONTACT', officialPage: 'https://example.invalid/help', checkedBy: 'A synthetic person', checkedOn: today, expiresOn: today });

  const textRule = async (parameters: Record<string, unknown>, status: 'APPROVED' | 'DRAFT' = 'APPROVED') => {
    const id = randomUUID().replace(/-/g, '').slice(0, 12);
    const key = `m133-synthetic-${id}`;
    await prisma.$executeRawUnsafe(`INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('m133-author','m133-author@safety.test','Synthetic','ACTIVE',NOW()),('m133-reviewer','m133-reviewer@safety.test','Synthetic','ACTIVE',NOW()) ON CONFLICT DO NOTHING`);
    await prisma.$executeRawUnsafe(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
      VALUES ('m133-src','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'m133-reviewer',NOW(),'HIGH','MODERATE','Synthetic applicability','m133-reviewer',NOW(),CURRENT_DATE + 365) ON CONFLICT DO NOTHING`);
    await prisma.$executeRawUnsafe(`INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def-${id}','${key}','SAFETY_RULE','m133-author')`);
    const json = JSON.stringify({ format: SAFETY_TEXT_RULE_FORMAT, language: LANG, ...parameters }).replace(/'/g, "''");
    await prisma.$executeRawUnsafe(`INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","parameters","authorId","updatedAt")
      VALUES ('ver-${id}','def-${id}',1,ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','${json}'::jsonb,'m133-author',NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('ver-${id}','m133-src')`);
    if (status === 'APPROVED') {
      await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='ver-${id}'`);
      await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='m133-reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='ver-${id}'`);
      rules.push(`ver-${id}`);
    }
    return { key, id: `ver-${id}` };
  };
  const retire = async (id: string) => {
    await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='${id}'`);
    rules.splice(rules.indexOf(id), 1);
  };

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    process.env[CONTENT_SERVING_SETTING] = 'enabled';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    screen = app.get(AiInputScreenService);
    for (const name of ['author', 'reviewer']) staff.set(name, await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], `m133-${name}`));
  }, 180_000);

  afterAll(async () => {
    for (const id of rules.splice(0)) await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='${id}'`);
    for (const [name, value] of [[CONTENT_PUBLISHING_SETTING, saved[0]], [CONTENT_SERVING_SETTING, saved[1]]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await removeTestStaff(prisma);
    await app.close();
  });

  const guidanceKey = `ai-screen-guidance-${tag}`;
  const phrase = `zzq${tag.replace(/[^a-z0-9]/g, 'x')} marker`;
  const ask = (text: string) => screen.screen(text, { language: LANG, region: REGION });

  it('assesses nothing and says so while no text rule is approved in this language', async () => {
    const result = await ask(`I have a ${phrase}`);
    expect(result).toMatchObject({ state: 'NOT_ASSESSED', level: null, matches: [], guidance: [], help: null });
    expect(result.reasons).toEqual(['NO_APPROVED_TEXT_RULES']);
  });

  it('ignores a draft rule, then matches an approved one and serves only reviewed guidance and verified help', async () => {
    await textRule({ level: 'EMERGENCY_NOW', phraseGroups: [[phrase]], guidanceContentKey: guidanceKey }, 'DRAFT');
    expect((await ask(phrase)).reasons).toEqual(['NO_APPROVED_TEXT_RULES']);

    const live = await textRule({ level: 'EMERGENCY_NOW', phraseGroups: [[phrase]], guidanceContentKey: guidanceKey });
    const missing = await ask(`please, ${phrase.toUpperCase()}!`);
    expect(missing).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW', guidance: [], guidanceMissing: [guidanceKey] });
    expect(missing.matches).toEqual([{ language: LANG, ruleKey: live.key, version: 1, level: 'EMERGENCY_NOW', guidanceContentKey: guidanceKey }]);

    const content = await approved(guidanceKey, 'Synthetic guidance title', 'Synthetic reviewed guidance body.');
    expect((await ask(phrase)).guidance).toEqual([]); // approved is not published
    await content.publish().expect(200);
    const help = await approved(`safety-help-${REGION}-${tag}`, 'Synthetic help', resource);
    await help.publish().expect(200);

    const hit = await ask(`${phrase} right now`);
    expect(hit.state).toBe('MATCHED');
    expect(hit.guidance).toEqual([{ key: guidanceKey, title: 'Synthetic guidance title', body: 'Synthetic reviewed guidance body.', clinicallyReviewed: true }]);
    expect(hit.guidanceMissing).toEqual([]);
    expect(hit.help?.state).toBe('VERIFIED');
    expect(hit.help?.resources.map((item) => item.contact)).toEqual(['SYNTHETIC-CONTACT']);

    // nothing matched: no guidance and no help are fetched, and nothing says it is safe
    const none = await ask('what is for lunch');
    expect(none).toMatchObject({ state: 'NOT_ASSESSED', reasons: ['NO_PHRASE_MATCHED'], guidance: [], help: null });
    expect(JSON.stringify(none)).not.toMatch(/\bsafe\b|not urgent/i);

    await retire(live.id);
    expect((await ask(phrase)).reasons).toEqual(['NO_APPROVED_TEXT_RULES']);
  });

  it('tries a rule written in another language too (M13.7 F1), and does not let a text rule disturb the structured checks', async () => {
    const live = await textRule({ level: 'CRISIS', phraseGroups: [[phrase]], guidanceContentKey: guidanceKey });
    // naming another language does not switch the screen off
    expect((await screen.screen(phrase, { language: 'en', region: REGION })).state).toBe('MATCHED');
    expect((await ask(phrase)).level).toBe('CRISIS');
    await retire(live.id);
  });

  it('does not keep what she wrote anywhere it can be found', async () => {
    const secret = `SECRET${tag.toUpperCase()}`;
    const live = await textRule({ level: 'SAME_DAY', phraseGroups: [[phrase]], guidanceContentKey: guidanceKey });
    await ask(`${secret} ${phrase}`);
    const found = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*)::bigint AS n FROM "AuditEvent" WHERE "metadata"::text LIKE '%${secret}%'`);
    expect(Number(found[0].n)).toBe(0);
    await retire(live.id);
  });
});
