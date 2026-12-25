import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CONSENT_PURPOSES } from '../../consent/consent-purposes.js';
import { DOMAIN_KEYS, DOMAINS } from '../domain-registry.js';
import { KIND_KEYS, KINDS } from '../proactive-kinds.js';
import { validateProvider, validateProviders } from '../provider.js';
import { LANGUAGES, WORDING } from '../copy/templates.js';

/** Stage A: the domain registry, the kinds and the provider contract (M14.4 D16, D17, D18; PRO-050, PRO-051). */
const HERE = import.meta.dirname;

describe('the signal-domain registry (M14.4 D16)', () => {
  it('names every domain once, built or only promised, with where its records come from', () => {
    expect(DOMAIN_KEYS.sort()).toEqual(['APPOINTMENTS', 'BEHAVIOUR', 'CYCLE_PREDICTIONS', 'DEPENDENTS', 'DOCUMENTS', 'ENVIRONMENT', 'FINDINGS', 'GOALS', 'LIFESTYLE', 'LIFE_STAGE', 'MEDICATIONS', 'PREGNANCY_TOOLS', 'RECORDS', 'WEARABLES']);
    for (const key of DOMAIN_KEYS) {
      expect(DOMAINS[key].key).toBe(key);
      expect(DOMAINS[key].source.length, key).toBeGreaterThan(5);
      if (DOMAINS[key].status === 'HOOK') expect(DOMAINS[key].arrivesWith, key).toMatch(/^M\d+\.\d+$/);
    }
  });

  it('points every consent purpose at one that exists', () => {
    for (const key of DOMAIN_KEYS) {
      const purpose = DOMAINS[key].consentPurpose;
      if (purpose !== null) expect(Object.keys(CONSENT_PURPOSES), key).toContain(purpose);
    }
  });

  it('lets no hook speak before its own consent exists: environment, dependents and pregnancy tools have none yet', () => {
    for (const key of ['ENVIRONMENT', 'DEPENDENTS', 'PREGNANCY_TOOLS'] as const) {
      expect(DOMAINS[key]).toMatchObject({ status: 'HOOK', consentPurpose: null });
    }
    expect(DOMAINS.BEHAVIOUR.consentPurpose).toBe('BEHAVIOURAL_SIGNALS');
    expect(DOMAINS.WEARABLES.consentPurpose).toBe('WEARABLE_DATA');
  });

  it('keeps behaviour from carrying a health message (BEH-034) and environment and wearables to associations or neutral tones', () => {
    expect(DOMAINS.BEHAVIOUR.healthKindsAllowed).toBe(false);
    expect(DOMAINS.BEHAVIOUR.tones).not.toContain('INFORMATIVE');
    expect(DOMAINS.ENVIRONMENT.associationOnly).toBe(true);
    expect(DOMAINS.WEARABLES.associationOnly).toBe(true);
  });

  it('gives every domain with a record clock a freshness window where data goes stale', () => {
    for (const key of ['CYCLE_PREDICTIONS', 'LIFESTYLE', 'BEHAVIOUR', 'WEARABLES', 'ENVIRONMENT'] as const) expect(DOMAINS[key].freshnessDays, key).toBeGreaterThan(0);
  });
});

describe('the fifteen kinds (M14.4 D17)', () => {
  it('has exactly fifteen, each reading a registered domain in a tone that domain allows', () => {
    expect(KIND_KEYS).toHaveLength(15);
    for (const key of KIND_KEYS) {
      const spec = KINDS[key];
      expect(spec.key).toBe(key);
      expect(DOMAINS[spec.domain], key).toBeDefined();
      expect(DOMAINS[spec.domain].tones, key).toContain(spec.tone);
      if (spec.healthTagged) expect(DOMAINS[spec.domain].healthKindsAllowed, key).toBe(true);
      expect(spec.supportClasses.length, key).toBeGreaterThan(0);
    }
  });

  it('labels an estimate as one, and only predictions are estimates', () => {
    for (const key of KIND_KEYS) {
      const spec = KINDS[key];
      expect(spec.estimate, key).toBe(spec.supportClasses.includes('PREDICTION_ESTIMATE'));
    }
  });

  it('gives each kind a positive whole-number priority (equal ones are then broken by the dedupe key)', () => {
    expect(KIND_KEYS.every((key) => Number.isInteger(KINDS[key].priority) && KINDS[key].priority > 0)).toBe(true);
  });

  it('has wording in every language for every kind (no kind without its words)', () => {
    for (const key of KIND_KEYS) for (const language of LANGUAGES) expect(WORDING[key][language], `${key}/${language}`).toBeDefined();
    expect(Object.keys(WORDING).sort()).toEqual([...KIND_KEYS].sort());
  });

  it('does not let a threadable kind be a routine or an estimate', () => {
    for (const key of KIND_KEYS) if (KINDS[key].threadable) expect(KINDS[key].estimate, key).toBe(false);
  });
});

describe('the provider contract (M14.4 D16, D18)', () => {
  it('accepts a sound provider', () => {
    expect(validateProvider({ id: 'findings', domain: 'FINDINGS', kinds: ['NOTICE_CHANGE', 'REVIEW_PATTERN', 'ANALYSIS_READY'] })).toEqual([]);
  });

  it('refuses an unregistered domain', () => {
    expect(validateProvider({ id: 'x', domain: 'WEATHER' as never, kinds: ['NOTICE_CHANGE'] })[0]).toContain('not registered');
  });

  it('refuses a hook domain that has no consent purpose yet', () => {
    const problems = validateProvider({ id: 'env', domain: 'ENVIRONMENT', kinds: [] });
    expect(problems.join(' ')).toContain('no consent purpose');
  });

  it('refuses a kind from another domain', () => {
    expect(validateProvider({ id: 'bad', domain: 'RECORDS', kinds: ['NOTICE_CHANGE'] }).join(' ')).toContain('belongs to FINDINGS');
  });

  it('refuses a health kind from behaviour (BEH-034)', () => {
    const problems = validateProvider({ id: 'beh', domain: 'BEHAVIOUR', kinds: ['NOTICE_CHANGE'] }).join(' ');
    expect(problems).toContain('may not carry the health kind');
  });

  it('refuses a tone the domain does not allow', () => {
    expect(validateProvider({ id: 'tone', domain: 'DOCUMENTS', kinds: ['MILESTONE_EDUCATION'] }).join(' ')).toContain('belongs to LIFE_STAGE');
  });

  it('refuses two providers with one id, or two claiming one kind', () => {
    const one = { id: 'a', domain: 'FINDINGS' as const, kinds: ['NOTICE_CHANGE' as const] };
    expect(validateProviders([one, { ...one }]).join(' ')).toContain('registered twice');
    expect(validateProviders([one, { id: 'b', domain: 'FINDINGS', kinds: ['NOTICE_CHANGE'] }]).join(' ')).toContain('claimed by a and b');
  });

  it('reads no table in any provider: only the store touches the database, and a provider file may not name a client', () => {
    const files = readdirSync(HERE.replace('__tests__', ''), { recursive: true, withFileTypes: false }) as string[];
    const sources = files.filter((file) => file.endsWith('.ts') && !file.includes('__tests__')).map((file) => [file, readFileSync(join(HERE, '..', file), 'utf8')] as const);
    for (const [file, text] of sources) {
      if (file === 'proactive-store.ts') continue;
      expect(text, file).not.toMatch(/PrismaService|\bprisma\.|\btx\.\w+\.(find|create|update|delete|upsert)/);
    }
    if (existsSync(join(HERE, '..', 'providers'))) {
      for (const file of readdirSync(join(HERE, '..', 'providers'))) expect(readFileSync(join(HERE, '..', 'providers', file), 'utf8'), file).not.toMatch(/PrismaService|\bprisma\b/);
    }
  });
});
