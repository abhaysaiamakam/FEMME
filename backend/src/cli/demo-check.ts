import type { INestApplicationContext } from '@nestjs/common';

import { PrismaService } from '../database/prisma/prisma.service.js';
import { assertDemoDatabase, demoEnabled } from '../modules/demo/demo-mode.js';
import { RuleRegistryService } from '../modules/governance/rules/rule-registry.service.js';
import { HelpResourcesService } from '../modules/safety/help-resources.service.js';
import { REVIEWERS } from './demo-loader.js';

/**
 * The readiness check of a demonstration (H0, D6): every gate that has to be open for FEMME to show what it can do, each with a plain answer.
 * It reads, it never writes, and it prints no secret (the AI provider is reported as configured or not, never its key).
 */
export interface Gate { name: string; ok: boolean; detail: string; info?: boolean }

export async function checkDemoReadiness(app: INestApplicationContext, env: Record<string, string | undefined> = process.env, probe: (url: string) => Promise<boolean> = defaultProbe): Promise<Gate[]> {
  const gates: Gate[] = [];
  const gate = (name: string, ok: boolean, detail: string, info = false) => gates.push({ name, ok, detail, ...(info ? { info } : {}) });
  let database = '';
  try { database = assertDemoDatabase(env.DATABASE_URL); gate('Demonstration mode and database', demoEnabled(env), `${database}${demoEnabled(env) ? '' : ' (FEMME_DEMO is not on)'}`); } catch (error) { gate('Demonstration mode and database', false, error instanceof Error ? error.message : 'refused'); return gates; }
  gate('Environment is development or test', env.NODE_ENV === 'development' || env.NODE_ENV === 'test', String(env.NODE_ENV));
  for (const name of ['FEMME_CONTENT_PUBLISHING', 'FEMME_CONTENT_SERVING']) gate(`${name} is enabled`, env[name] === 'enabled', env[name] ?? 'not set');
  gate('Condition modules open in preview', env.FEMME_CONDITION_MODULES === 'preview', env.FEMME_CONDITION_MODULES ?? 'not set');

  const prisma = app.get(PrismaService, { strict: false });
  const rules = app.get(RuleRegistryService, { strict: false });
  const help = app.get(HelpResourcesService, { strict: false });
  gate('Made-up reviewers exist', (await prisma.staffAccount.count({ where: { email: { in: REVIEWERS.map((r) => r.email) } } })) === REVIEWERS.length, `${REVIEWERS.length} expected`);
  gate('Consent policies are active', (await prisma.consentPolicy.count({ where: { status: 'ACTIVE' } })) >= 6, 'placeholder text, not legally reviewed');
  const relationships = (await rules.approvedRelationships()).length;
  gate('Relationships approved', relationships >= 27, `${relationships} (27 expected)`);
  const safety = (await rules.approvedSafetyRules()).length;
  gate('Safety rules approved', safety >= 15, `${safety} (15 expected)`);
  for (const key of ['fertility-method-parameters', 'cycle-variability-threshold', 'pattern-discovery', 'contraction-guidance-threshold']) {
    const ok = await rules.latestApproved(key).then(() => true, () => false);
    gate(`Rule ${key} approved`, ok, ok ? 'approved' : 'missing');
  }
  const education = await prisma.contentItem.count({ where: { key: { startsWith: 'pregnancy-' }, versions: { some: { status: 'PUBLISHED' } } } });
  gate('Pregnancy education published', education >= 56, `${education} (56 expected; demonstration content, not clinically reviewed)`);
  const wellness = await prisma.contentItem.count({ where: { key: { startsWith: 'wellness-' }, versions: { some: { status: 'PUBLISHED' } } } });
  gate('Wellness content published', wellness >= 42, `${wellness} (42 expected; demonstration content, not clinically reviewed)`);
  gate('A help listing is verified', await help.hasVerified('in'), 'a demonstration listing, not a real service');
  const url = env.FEMME_INTELLIGENCE_URL;
  gate('Intelligence service answers', url ? await probe(`${url.replace(/\/$/, '')}/health`) : false, url ? 'needed for findings, cycles and fertility' : 'FEMME_INTELLIGENCE_URL is not set');
  gate('FEMME AI provider', true, `${(env.FEMME_AI_PROVIDER ?? 'disabled').trim().toLowerCase() || 'disabled'}${env.FEMME_AI_PROVIDER === 'claude' ? (env.FEMME_AI_API_KEY ? ', key set' : ', KEY MISSING') : ''}`, true);
  return gates;
}

async function defaultProbe(url: string): Promise<boolean> {
  try { return (await fetch(url, { signal: AbortSignal.timeout(2500) })).ok; } catch { return false; }
}

export const allOpen = (gates: readonly Gate[]): boolean => gates.every((gate) => gate.ok || gate.info);
