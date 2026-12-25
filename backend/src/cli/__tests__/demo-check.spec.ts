import { describe, expect, it } from 'vitest';

import { allOpen, checkDemoReadiness } from '../demo-check.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RuleRegistryService } from '../../modules/governance/rules/rule-registry.service.js';
import { HelpResourcesService } from '../../modules/safety/help-resources.service.js';

const ENV = { FEMME_DEMO: 'on', NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@h:5434/femme_demo', FEMME_CONTENT_PUBLISHING: 'enabled', FEMME_CONTENT_SERVING: 'enabled', FEMME_CONDITION_MODULES: 'preview', FEMME_INTELLIGENCE_URL: 'http://i.test' };

/** A stand-in for the application holding only what the check reads. */
const app = (over: { reviewers?: number; policies?: number; relationships?: number; safety?: number; education?: number; missing?: readonly string[]; help?: boolean } = {}) => {
  const o = { reviewers: 3, policies: 9, relationships: 27, safety: 15, education: 56, missing: [] as readonly string[], help: true, ...over };
  const services = new Map<unknown, unknown>([
    [PrismaService, { staffAccount: { count: async () => o.reviewers }, consentPolicy: { count: async () => o.policies }, contentItem: { count: async () => o.education } }],
    [RuleRegistryService, { approvedRelationships: async () => Array.from({ length: o.relationships }), approvedSafetyRules: async () => Array.from({ length: o.safety }), latestApproved: async (key: string) => { if (o.missing.includes(key)) throw new Error('none'); return { key }; } }],
    [HelpResourcesService, { hasVerified: async () => o.help }],
  ]);
  return { get: (token: unknown) => services.get(token) } as never;
};
const closed = async (over: Parameters<typeof app>[0], env: Record<string, string | undefined> = ENV) => (await checkDemoReadiness(app(over), env, async () => true)).filter((gate) => !gate.ok).map((gate) => gate.name);

describe('the demonstration readiness check (H0, D6)', () => {
  it('is open when everything is in place', async () => expect(allOpen(await checkDemoReadiness(app(), ENV, async () => true))).toBe(true));
  it.each([
    ['fewer than twenty-seven relationships', { relationships: 26 }, 'Relationships approved'],
    ['fewer than fifteen safety rules', { safety: 14 }, 'Safety rules approved'],
    ['no reviewers', { reviewers: 2 }, 'Made-up reviewers exist'],
    ['no active consent policy', { policies: 3 }, 'Consent policies are active'],
    ['a missing parameter rule', { missing: ['fertility-method-parameters'] }, 'Rule fertility-method-parameters approved'],
    ['a missing contraction rule', { missing: ['contraction-guidance-threshold'] }, 'Rule contraction-guidance-threshold approved'],
    ['fewer than fifty-six pregnancy education items', { education: 55 }, 'Pregnancy education published'],
    ['no verified help listing', { help: false }, 'A help listing is verified'],
  ] as const)('is closed with %s', async (_, over, name) => expect(await closed(over)).toEqual([name]));
  it.each([
    ['publishing off', { ...ENV, FEMME_CONTENT_PUBLISHING: undefined }, 'FEMME_CONTENT_PUBLISHING is enabled'],
    ['serving off', { ...ENV, FEMME_CONTENT_SERVING: 'off' }, 'FEMME_CONTENT_SERVING is enabled'],
    ['preview off', { ...ENV, FEMME_CONDITION_MODULES: undefined }, 'Condition modules open in preview'],
    ['production', { ...ENV, NODE_ENV: 'production' }, 'Environment is development or test'],
    ['demonstration mode off', { ...ENV, FEMME_DEMO: undefined }, 'Demonstration mode and database'],
  ] as const)('is closed with %s', async (_, env, name) => expect(await closed({}, env)).toEqual([name]));
  it('stops at once for a database that is not a demonstration one', async () => {
    const gates = await checkDemoReadiness(app(), { ...ENV, DATABASE_URL: 'postgresql://u:p@h:5433/femme' }, async () => true);
    expect(gates).toHaveLength(1);
    expect(allOpen(gates)).toBe(false);
  });
  it('is closed when the intelligence service does not answer or is not configured', async () => {
    expect((await checkDemoReadiness(app(), ENV, async () => false)).filter((g) => !g.ok).map((g) => g.name)).toEqual(['Intelligence service answers']);
    expect((await checkDemoReadiness(app(), { ...ENV, FEMME_INTELLIGENCE_URL: undefined }, async () => true)).filter((g) => !g.ok).map((g) => g.name)).toEqual(['Intelligence service answers']);
  });
  it('reports the AI provider without ever naming a key, and a provider without its key as missing', async () => {
    const detail = async (env: Record<string, string | undefined>) => (await checkDemoReadiness(app(), { ...ENV, ...env }, async () => true)).find((g) => g.name === 'FEMME AI provider')!.detail;
    expect(await detail({})).toBe('disabled');
    expect(await detail({ FEMME_AI_PROVIDER: 'claude', FEMME_AI_API_KEY: 'sk-secret' })).toBe('claude, key set');
    expect(await detail({ FEMME_AI_PROVIDER: 'claude' })).toBe('claude, KEY MISSING');
  });
});
