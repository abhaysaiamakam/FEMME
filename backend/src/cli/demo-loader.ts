import { readFile } from 'node:fs/promises';
import { hostname, userInfo } from 'node:os';
import { join } from 'node:path';

import type { INestApplicationContext } from '@nestjs/common';

import { PrismaService } from '../database/prisma/prisma.service.js';
import { StaffAccountStatus, StaffRole } from '../generated/prisma/client.js';
import { ConsentPolicyAdministrationService } from '../modules/consent/consent-policy-administration.service.js';
import { assertDemoDatabase, assertDemoRuntime, demoEnabled } from '../modules/demo/demo-mode.js';
import { ContentPublicationService } from '../modules/governance/content-publication.service.js';
import { ContentReviewService } from '../modules/governance/content-review.service.js';
import { ContentService } from '../modules/governance/content.service.js';
import { EvidenceSourcesService } from '../modules/governance/evidence-sources.service.js';
import { RuleAdminService } from '../modules/governance/rules/rule-admin.service.js';
import { permissionsFor } from '../modules/staff/staff-permissions.js';
import type { StaffPrincipal } from '../modules/staff/staff-auth.guard.js';
import { EDUCATION_SOURCES, PREGNANCY_EDUCATION, type EducationSourceKey } from './demo-data/pregnancy-education.js';
import { HOME_SOURCES, PREGNANCY_HOME, type HomeSourceKey } from './demo-data/pregnancy-home.js';
import { WELLNESS_CONTENT, WELLNESS_SOURCES, type WellnessSourceKey } from './demo-data/wellness-content.js';
import { DEMO_HELP_RESOURCE, DISCOVERY_DEFINITION, CONTRACTION_PARAMETERS, FERTILITY_PARAMETERS, GENERAL_SAFETY_RULES, POSTPARTUM_SAFETY_RULES, PREGNANCY_GUIDANCE, SAFETY_SOURCES, VARIABILITY_PARAMETERS } from './demo-data/demo-rule-parameters.js';

/**
 * Loads the governed foundation of a demonstration database (H0): made-up reviewers, assessed evidence sources, the ten draft relationships,
 * the six draft safety rules and their guidance texts, the three parameter rules and one clearly fake help listing, all **through the real
 * governance services** so validation, the two-person rule and the audit trail are the real ones. Idempotent: whatever exists is left as it is.
 * Refuses to run unless demonstration mode is on, the environment is development or test, and the database is a demonstration, test or scratch one.
 */
const DOCS = join(import.meta.dirname, '../../../docs');
const REASON = 'Demonstration: draft approved by a made-up reviewer for a demonstration database; not clinically reviewed.';
const YEAR = 365 * 86_400_000;
const dayAfter = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 10);

export const REVIEWERS = [
  { key: 'author', email: 'demo.author@staff.femme.test', displayName: 'Demo author (not a clinician)' },
  { key: 'reviewer1', email: 'demo.reviewer1@staff.femme.test', displayName: 'Demo reviewer 1 (not a clinician)' },
  { key: 'reviewer2', email: 'demo.reviewer2@staff.femme.test', displayName: 'Demo reviewer 2 (not a clinician)' },
] as const;

export interface LoadReport {
  database: string;
  reviewers: number;
  consentPolicies: 'BOOTSTRAPPED' | 'ALREADY_ACTIVE';
  evidenceSources: { created: number; existing: number };
  rules: { created: number; approved: number; alreadyApproved: number };
  content: { published: number; alreadyPublished: number };
  helpResource: 'PUBLISHED' | 'ALREADY_PUBLISHED';
}

interface Actors { author: StaffPrincipal; reviewer1: StaffPrincipal; reviewer2: StaffPrincipal }

function principal(id: string, email: string, roles: StaffRole[]): StaffPrincipal {
  return { staffId: id, sessionId: 'demo-loader', email, roles, permissions: permissionsFor(roles) };
}

async function ensureReviewers(prisma: PrismaService): Promise<Actors> {
  const ids: Record<string, string> = {};
  for (const reviewer of REVIEWERS) {
    const account = await prisma.staffAccount.upsert({ where: { email: reviewer.email }, update: {}, create: { email: reviewer.email, displayName: reviewer.displayName, status: StaffAccountStatus.ACTIVE } });
    const has = await prisma.staffRoleAssignment.count({ where: { staffId: account.id, role: StaffRole.CLINICAL_REVIEWER, revokedAt: null } });
    if (has === 0) await prisma.staffRoleAssignment.create({ data: { staffId: account.id, role: StaffRole.CLINICAL_REVIEWER, reason: 'Demonstration reviewer (made-up identity, not a clinician)' } });
    ids[reviewer.key] = account.id;
  }
  const roles = [StaffRole.CLINICAL_REVIEWER];
  return { author: principal(ids.author!, REVIEWERS[0].email, roles), reviewer1: principal(ids.reviewer1!, REVIEWERS[1].email, roles), reviewer2: principal(ids.reviewer2!, REVIEWERS[2].email, roles) };
}

export async function loadDemoFoundation(app: INestApplicationContext, log: (line: string) => void = () => undefined): Promise<LoadReport> {
  if (!demoEnabled()) throw new Error('DEMO_REFUSED: set FEMME_DEMO=on (with a demonstration database) to load the demonstration foundation');
  assertDemoRuntime();
  const database = assertDemoDatabase(process.env.DATABASE_URL);

  const prisma = app.get(PrismaService, { strict: false });
  const sources = app.get(EvidenceSourcesService, { strict: false });
  const rules = app.get(RuleAdminService, { strict: false });
  const contentItems = app.get(ContentService, { strict: false });
  const review = app.get(ContentReviewService, { strict: false });
  const publication = app.get(ContentPublicationService, { strict: false });
  const consent = app.get(ConsentPolicyAdministrationService, { strict: false });
  const actors = await ensureReviewers(prisma);
  const report: LoadReport = { database, reviewers: REVIEWERS.length, consentPolicies: 'ALREADY_ACTIVE', evidenceSources: { created: 0, existing: 0 }, rules: { created: 0, approved: 0, alreadyApproved: 0 }, content: { published: 0, alreadyPublished: 0 }, helpResource: 'ALREADY_PUBLISHED' };

  // consent policies (placeholder text, development bootstrap): only when none is active
  if ((await prisma.consentPolicy.count({ where: { status: 'ACTIVE' } })) === 0) {
    await consent.bootstrap({ channel: 'cli', operator: 'demo-loader', osUser: userInfo().username, host: hostname(), reason: REASON, environment: process.env.NODE_ENV ?? 'development' });
    report.consentPolicies = 'BOOTSTRAPPED';
  }

  // evidence sources, each assessed by the made-up reviewer 1
  const sourceId = async (type: 'CLINICAL_GUIDELINE' | 'GOVERNMENT_AUTHORITY' | 'PEER_REVIEWED_LITERATURE' | 'MEDICAL_ORGANISATION' | 'OFFICIAL_MEDICINE_SAFETY' | 'PROFESSIONAL_CONTRIBUTION', def: { title: string; publisher: string; publicationYear: number; reference?: string }): Promise<string> => {
    const existing = await prisma.evidenceSource.findFirst({ where: { title: def.title, publicationYear: def.publicationYear }, select: { id: true } });
    if (existing) { report.evidenceSources.existing += 1; return existing.id; }
    const created = await sources.create(actors.reviewer1.staffId, { type, title: def.title, publisher: def.publisher, publicationYear: def.publicationYear, reference: def.reference, reason: REASON, assessment: { reliability: 'MODERATE', relevance: 'MODERATE', applicability: 'Demonstration assessment by a made-up reviewer: not a clinical assessment.', nextAssessmentDue: dayAfter(YEAR) } } as never);
    report.evidenceSources.created += 1;
    return (created as { id: string }).id;
  };

  /** A rule that is approved by the end of this call: created, submitted by the author, approved by reviewer 1. */
  const ensureRule = async (key: string, kind: 'RELATIONSHIP' | 'SAFETY_RULE' | 'THRESHOLD' | 'CALCULATION_METHOD', content: { healthDomains: string[]; analyticalPurpose: string; requiredInputs: string[]; method: string; rationale: string; limitations: string; parameters: Record<string, unknown>; evidenceSourceIds: string[] }): Promise<void> => {
    // only the rule registry's own services read the rule tables; the loader asks them (a demonstration database holds a few dozen rules)
    const existing = ((await rules.list({ limit: 200 } as never)) as Array<{ id: string; key: string; versions: Array<{ id: string; status: string; number: number }> }>).find((rule) => rule.key === key);
    if (existing) existing.versions.sort((a, b) => b.number - a.number);
    if (existing?.versions.some((version) => version.status === 'APPROVED')) { report.rules.alreadyApproved += 1; return; }
    let ruleId = existing?.id;
    let version: { id: string; status: string } | undefined = existing?.versions[0];
    if (!existing) {
      const created = (await rules.create(actors.author, { key, kind, ...content, reason: REASON } as never)) as { id: string; versions: Array<{ id: string; status: string }> };
      ruleId = created.id;
      version = created.versions[0] as never;
      report.rules.created += 1;
    }
    if (!ruleId || !version) throw new Error(`DEMO_STEP_FAILED: rule ${key} has no version`);
    if (version.status === 'DRAFT') await rules.submit(actors.author, ruleId, version.id, REASON);
    await rules.approve(actors.reviewer1, ruleId, version.id, { reason: REASON, nextReviewDueOn: dayAfter(YEAR) } as never);
    report.rules.approved += 1;
    log(`approved: ${key}`);
  };

  // a source that says plainly it is a demonstration value: cited where a draft names none, and by the rules that carry only numbers
  const demoSource = await sourceId('PROFESSIONAL_CONTRIBUTION', { title: 'Demonstration values (synthetic, set by the test suite; no clinical source)', publisher: 'FEMME demonstration', publicationYear: new Date().getUTCFullYear(), reference: 'https://example.test/demonstration-only' });

  // the relationships: the ten M11.5 drafts and the fourteen of H1 (both stay DRAFT in the repository; only this database approves them)
  type Draft = { key: string; healthDomains: string[]; analyticalPurpose: string; requiredInputs: string[]; method: string; rationale: string; limitations: string; parameters: Record<string, unknown>; sources: string[] };
  type DraftSource = { type: never; title: string; publisher: string; publicationYear: number; reference?: string };
  const sourceIds = new Map<string, string>();
  const allDrafts: Draft[] = [];
  for (const file of ['M11.5-DRAFT-RELATIONSHIPS.json', 'H1-DRAFT-RELATIONSHIPS.json', 'H5-DRAFT-RELATIONSHIPS.json']) {
    const drafts = JSON.parse(await readFile(join(DOCS, 'engineering', file), 'utf8')) as { sources: Record<string, DraftSource>; relationships: Draft[] };
    for (const [name, def] of Object.entries(drafts.sources)) if (!sourceIds.has(name)) sourceIds.set(name, await sourceId(def.type, def));
    allDrafts.push(...drafts.relationships);
  }
  for (const draft of allDrafts) {
    await ensureRule(draft.key, 'RELATIONSHIP', { ...draft, evidenceSourceIds: draft.sources.length > 0 ? draft.sources.map((name) => sourceIds.get(name)!) : [demoSource] });
  }

  // six safety rules (M3.4 drafts) and the three guidance texts they point to
  const safety = JSON.parse(await readFile(join(DOCS, 'clinical-governance/M3.4-draft-rules.json'), 'utf8')) as { rules: Array<{ key: string; sources: string; parameters: Record<string, unknown> }>; wording: Record<string, { title: string; body: string }> };
  const safetySourceIds = new Map<string, string>();
  for (const [name, def] of Object.entries(SAFETY_SOURCES)) safetySourceIds.set(name, await sourceId('GOVERNMENT_AUTHORITY', def));
  for (const rule of safety.rules) {
    const ids = rule.sources.split(',').map((name) => safetySourceIds.get(name.trim())).filter((id): id is string => !!id);
    await ensureRule(rule.key, 'SAFETY_RULE', { healthDomains: ['general-womens-health'], analyticalPurpose: 'Say, at once, when a record she has just saved matches a warning sign, that she should get help; it never says what is wrong.', requiredInputs: [typeof rule.parameters.subject === 'string' ? rule.parameters.subject : 'symptom'], method: 'The written rule matches the record she has just saved against its terms and level; the guidance text is shown, nothing else is decided.', rationale: 'Demonstration draft of the M3.4 safety rule; its sources are listed with it.', limitations: 'Draft, not clinically reviewed. It cannot tell what is wrong and it never reassures.', parameters: rule.parameters, evidenceSourceIds: ids });
  }

  // H3 stage C: two postpartum safety rules (the days of the window are the rules' own); they add to the six above
  for (const rule of POSTPARTUM_SAFETY_RULES) {
    await ensureRule(rule.key, 'SAFETY_RULE', { healthDomains: ['pregnancy'], analyticalPurpose: 'Say, at once, within the weeks after a birth she recorded, that she should get help; it never says what is wrong.', requiredInputs: [typeof rule.parameters.subject === 'string' ? rule.parameters.subject : 'symptom'], method: 'The written rule matches the record she has just saved against its terms, level and the days since her recorded birth; the guidance text is shown, nothing else is decided.', rationale: 'Demonstration draft for the weeks after a birth; made-up window, not clinically reviewed.', limitations: 'Draft, not clinically reviewed. It cannot tell what is wrong and it never reassures.', parameters: rule.parameters, evidenceSourceIds: [safetySourceIds.get('S3') ?? [...safetySourceIds.values()][0]] });
  }

  // one rule for every woman, whatever her stage
  for (const rule of GENERAL_SAFETY_RULES) {
    await ensureRule(rule.key, 'SAFETY_RULE', { healthDomains: ['general-womens-health'], analyticalPurpose: 'Say, at once, when she has just saved chest pain or trouble breathing, that she should get help; it never says what is wrong.', requiredInputs: ['symptom'], method: 'The written rule matches the symptom she has just saved against its terms; the guidance text is shown, nothing else is decided.', rationale: 'Demonstration draft: the NHS names chest pain and trouble breathing that need immediate help, and FEMME cannot tell those apart from milder ones, so it always says to get help.', limitations: 'Draft, not clinically reviewed. It is wider than its sources, it cannot tell what is wrong and it never reassures.', parameters: rule.parameters, evidenceSourceIds: ['S8', 'S9'].map((name) => safetySourceIds.get(name)!) });
  }

  // the three rules that carry numbers: synthetic demonstration values, with a source that says so
  await ensureRule('fertility-method-parameters', 'CALCULATION_METHOD', { healthDomains: ['fertility', 'cycle-and-reproductive-health'], analyticalPurpose: 'The numbers of the fertile-window and ovulation methods, so estimates can be made from her own records.', requiredInputs: ['cycles', 'observations.basal_body_temperature', 'observations.lh_test'], method: 'Calendar, temperature and LH methods use these numbers; nothing is estimated without them.', rationale: 'Demonstration values only.', limitations: 'Synthetic numbers, set by nobody qualified. Estimates are never a guarantee.', parameters: { ...FERTILITY_PARAMETERS }, evidenceSourceIds: [demoSource] });
  await ensureRule('cycle-variability-threshold', 'THRESHOLD', { healthDomains: ['cycle-and-reproductive-health'], analyticalPurpose: 'When her recorded cycles vary by more than this, say so as an observation.', requiredInputs: ['cycles'], method: 'The range of her last cycle lengths is compared with the limit.', rationale: 'Demonstration values only.', limitations: 'Synthetic numbers, set by nobody qualified. It is an observation, never a diagnosis.', parameters: { ...VARIABILITY_PARAMETERS }, evidenceSourceIds: [demoSource] });
  await ensureRule('contraction-guidance-threshold', 'THRESHOLD', { healthDomains: ['pregnancy'], analyticalPurpose: 'When the contractions she timed are this close and this long for this long, tell her to contact her maternity unit.', requiredInputs: ['contractions'], method: 'The intervals and durations of the contractions she timed are compared with the three limits.', rationale: 'Demonstration values only.', limitations: 'Synthetic numbers, set by nobody qualified. It never tells her she can wait, and she should contact her unit whenever she is worried.', parameters: { ...CONTRACTION_PARAMETERS }, evidenceSourceIds: [demoSource] });
  await ensureRule('pattern-discovery', 'CALCULATION_METHOD', { healthDomains: ['general-womens-health'], analyticalPurpose: 'The pairs of her own records FEMME may look at for a repeating order, and every number of that search.', requiredInputs: ['cycles', 'symptoms.night_sweats', 'symptoms.headache'], method: 'A permutation search over her own symptom entries, with the stated windows and minimums.', rationale: 'Demonstration values only.', limitations: 'Synthetic numbers, set by nobody qualified. A repeating order is not a cause.', parameters: JSON.parse(JSON.stringify(DISCOVERY_DEFINITION)) as Record<string, unknown>, evidenceSourceIds: [demoSource] });

  // governed content: a draft by the author, approved by reviewer 1, published by reviewer 2
  const ensureContent = async (key: string, title: string, body: string, healthDomain: string, specialty: string, evidenceIds: string[]): Promise<void> => {
    const existing = await prisma.contentItem.findFirst({ where: { key }, include: { versions: true } });
    if (existing?.versions.some((version) => version.status === 'PUBLISHED')) { report.content.alreadyPublished += 1; return; }
    const created = existing ?? ((await contentItems.create(actors.author.staffId, { key, contentClass: 'GENERAL_EDUCATION', language: 'en', healthDomain, specialty, title, body, evidenceSourceIds: evidenceIds, reason: REASON } as never)) as never as { id: string; versions: Array<{ id: string }> });
    const itemId = (created as { id: string }).id;
    const versionId = ((created as { versions: Array<{ id: string }> }).versions[0] as { id: string }).id;
    await review.submit(actors.author, itemId, versionId, REASON);
    await review.approve(actors.reviewer1, itemId, versionId, { reason: REASON, nextReviewDueOn: dayAfter(YEAR), reviewRound: 1 } as never);
    await publication.publish(actors.reviewer2, itemId, versionId, REASON);
    report.content.published += 1;
    log(`published: ${key}`);
  };
  const guidanceSources = [...safetySourceIds.values()].slice(0, 1);
  for (const [key, text] of Object.entries(safety.wording)) await ensureContent(key, text.title, text.body, 'general-womens-health', 'general-practice', guidanceSources);

  for (const [key, text] of Object.entries(PREGNANCY_GUIDANCE)) await ensureContent(key, text.title, text.body, 'general-womens-health', 'general-practice', guidanceSources);

  // H3 stage B: 56 short pregnancy education items (weeks 4 to 40, the three trimesters, sixteen topics), drafted from public pages, approved only here
  const educationSources = new Map<EducationSourceKey, string>();
  for (const [name, def] of Object.entries(EDUCATION_SOURCES) as Array<[EducationSourceKey, (typeof EDUCATION_SOURCES)[EducationSourceKey]]>) educationSources.set(name, await sourceId(def.type, def));
  for (const item of PREGNANCY_EDUCATION) await ensureContent(item.key, item.title, item.body, 'pregnancy', item.specialty, item.sources.map((name) => educationSources.get(name)!));

  // W4: what the Pregnancy home screen reads (36 weeks, food ideas for three stages, foods to take care with)
  const homeSources = new Map<HomeSourceKey, string>();
  for (const [name, def] of Object.entries(HOME_SOURCES) as Array<[HomeSourceKey, (typeof HOME_SOURCES)[HomeSourceKey]]>) homeSources.set(name, educationSources.get(name as EducationSourceKey) ?? (await sourceId(def.type, def)));
  for (const item of PREGNANCY_HOME) await ensureContent(item.key, item.title, item.body, 'pregnancy', item.specialty, item.sources.map((name) => homeSources.get(name)!));

  // H4 stage B: 42 short wellness items (breathing, meditation, relaxation, sleep, mental wellbeing, eating and movement by phase and life stage)
  const wellnessSources = new Map<WellnessSourceKey, string>();
  for (const [name, def] of Object.entries(WELLNESS_SOURCES) as Array<[WellnessSourceKey, (typeof WELLNESS_SOURCES)[WellnessSourceKey]]>) wellnessSources.set(name, await sourceId(def.type, def));
  for (const item of WELLNESS_CONTENT) await ensureContent(item.key, item.title, item.body, item.healthDomain, item.specialty, item.sources.map((name) => wellnessSources.get(name)!));

  // one help listing that cannot be mistaken for a real service
  const help = JSON.stringify({ format: 'help-resource/1', region: 'in', language: DEMO_HELP_RESOURCE.language, ...DEMO_HELP_RESOURCE.fields, checkedBy: 'Demo reviewer 1 (not a clinician)', checkedOn: dayAfter(0), expiresOn: dayAfter(170 * 86_400_000) });
  const before = report.content.published;
  await ensureContent(DEMO_HELP_RESOURCE.key, DEMO_HELP_RESOURCE.title, help, 'general-womens-health', 'general-practice', guidanceSources);
  report.helpResource = report.content.published > before ? 'PUBLISHED' : 'ALREADY_PUBLISHED';
  return report;
}
