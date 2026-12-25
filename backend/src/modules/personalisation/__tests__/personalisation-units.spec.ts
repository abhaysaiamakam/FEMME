import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveExperience, PINNED } from '../../experience/experience-resolver.js';
import { addDays, dayInZone, infer, type DayCount } from '../inference.js';
import { ENGAGEMENT_KEYS, isEngagementEvent, normaliseValue, PreferenceValueError, PREFERENCES, SECTIONS } from '../../experience/preference-registry.js';

const days = (from: string, n: number, kind: DayCount['kind'], key: string, count = 1): DayCount[] => Array.from({ length: n }, (_, i) => ({ day: addDays(from, i), kind, key, count }));

describe('preference registry (M14.1 D1)', () => {
  it('accepts a good value and keeps her order', () => {
    expect(normaliseValue('quickActions', ['ask-ai', 'log-symptom'])).toEqual(['ask-ai', 'log-symptom']);
    expect(normaliseValue('input.preferred', 'VOICE')).toBe('VOICE');
    expect(normaliseValue('content.emphasis', [])).toEqual([]);
  });

  it.each([
    ['quickActions', ['nope']],
    ['quickActions', []],
    ['quickActions', ['ask-ai', 'ask-ai']],
    ['quickActions', 'ask-ai'],
    ['quickActions', ['log-symptom', 'log-period', 'log-mood', 'log-medication', 'log-sleep', 'log-pain', 'ask-ai']],
    ['input.preferred', 'TELEPATHY'],
    ['input.preferred', ['VOICE']],
    ['dashboard.layout', []],
    ['not.a.key', 'x'],
  ])('refuses %s = %j', (key, value) => {
    expect(() => normaliseValue(key, value)).toThrow(PreferenceValueError);
  });

  it('counts only a controlled list of uses: there is no free text to count', () => {
    expect(isEngagementEvent('FEATURE_OPENED', 'today')).toBe(true);
    expect(isEngagementEvent('FEATURE_OPENED', 'my private note about my period')).toBe(false);
    expect(isEngagementEvent('SYMPTOM_LOGGED', 'headache')).toBe(false);
    for (const keys of Object.values(ENGAGEMENT_KEYS)) for (const key of keys) expect(key).toMatch(/^[a-z-]+$|^[A-Z]+$/);
  });

  it('names no health thing as a preference or as a counted use', () => {
    const all = [...Object.keys(PREFERENCES), ...Object.values(ENGAGEMENT_KEYS).flat()].join(' ').toLowerCase();
    for (const word of ['diagnos', 'risk', 'severity', 'pcos', 'migraine', 'thyroid', 'endometriosis', 'pmdd', 'lab-result']) expect(all.includes(word), word).toBe(false);
  });
});

describe('suggestions from use (M14.1 D4, draft DD-032 numbers)', () => {
  it('suggests nothing before 7 distinct days', () => {
    expect(infer(days('2026-03-01', 6, 'INPUT_METHOD_USED', 'VOICE'))).toEqual([]);
  });

  it('suggests a single choice at 7 days and 60% share, and shows its evidence', () => {
    const counts = [...days('2026-03-01', 8, 'INPUT_METHOD_USED', 'VOICE', 3), ...days('2026-03-01', 3, 'INPUT_METHOD_USED', 'MANUAL')];
    const [suggestion] = infer(counts);
    expect(suggestion).toMatchObject({ key: 'input.preferred', value: 'VOICE', evidenceDays: 8 });
    expect(suggestion.evidenceShare).toBeCloseTo(24 / 27, 2);
  });

  it('suggests nothing when the top choice has less than 60%, or when two tie', () => {
    const single = (counts: DayCount[]) => infer(counts).filter((s) => s.key === 'input.preferred');
    expect(single([...days('2026-03-01', 8, 'INPUT_METHOD_USED', 'VOICE', 1), ...days('2026-03-01', 8, 'INPUT_METHOD_USED', 'MANUAL', 1)])).toEqual([]);
    expect(single([...days('2026-03-01', 8, 'INPUT_METHOD_USED', 'VOICE', 2), ...days('2026-03-01', 8, 'INPUT_METHOD_USED', 'MANUAL', 1), ...days('2026-03-01', 8, 'INPUT_METHOD_USED', 'QUICK', 1)])).toEqual([]);
  });

  it('suggests a list of at most four quick actions, each used on 7 or more days', () => {
    const keys = ['log-symptom', 'log-period', 'log-mood', 'log-medication', 'log-sleep'];
    const counts = [...keys.flatMap((key) => days('2026-03-01', 9, 'QUICK_ACTION_USED', key)), ...days('2026-03-01', 3, 'QUICK_ACTION_USED', 'ask-ai')];
    const quick = infer(counts).find((s) => s.key === 'quickActions')!;
    expect(quick.value).toHaveLength(PREFERENCES.quickActions.listSize!);
    expect(quick.value).not.toContain('ask-ai');
  });

  it('never puts a key used on fewer than 7 days into a suggested list', () => {
    const counts = [...days('2026-03-01', 9, 'QUICK_ACTION_USED', 'log-symptom'), ...days('2026-03-01', 8, 'QUICK_ACTION_USED', 'ask-ai'), ...days('2026-03-01', 3, 'QUICK_ACTION_USED', 'log-mood')];
    expect(infer(counts).find((s) => s.key === 'quickActions')!.value).toEqual(['log-symptom', 'ask-ai']);
  });

  it('is deterministic and reads nothing but the counts it is given', () => {
    const counts = days('2026-03-01', 9, 'FEATURE_OPENED', 'cycle');
    expect(infer(counts)).toEqual(infer([...counts].reverse()));
  });

  it('finds her calendar day in her own zone', () => {
    const at = new Date('2026-03-10T20:00:00Z');
    expect(dayInZone(at, 'Asia/Kolkata')).toBe('2026-03-11');
    expect(dayInZone(at, 'America/Los_Angeles')).toBe('2026-03-10');
    expect(dayInZone(at, 'Pacific/Auckland')).toBe('2026-03-11');
    expect(dayInZone(at, 'Not/AZone')).toBe('2026-03-10');
  });
});

describe('experience resolver (M14.1 D6)', () => {
  const base = { enabledModules: ['profile', 'health-records', 'documents', 'cycle-tracking'], stage: 'UNSET', saved: {}, journeyCount: 1 };

  it('gives a cold start the default set and assumes nothing', () => {
    const cold = resolveExperience({ enabledModules: [], stage: 'UNSET', saved: {}, journeyCount: 0 });
    expect(cold.coldStart).toBe(true);
    expect(cold.layout.origin).toBe('DEFAULT');
    expect(cold.layout.sections).not.toContain('pregnancy');
    expect(cold.layout.sections).not.toContain('conditions');
    expect(cold.quickActions.items).toEqual(['log-symptom', 'ask-ai']);
  });

  it('never loses a section: what is left out of her layout is listed as more', () => {
    const saved = resolveExperience({ ...base, saved: { 'dashboard.layout': ['ai', 'today'] } });
    expect(saved.layout.origin).toBe('SAVED');
    expect([...saved.layout.sections, ...saved.layout.more].sort()).toEqual([...SECTIONS].sort());
  });

  it('always pins the way to urgent help, whatever she customises', () => {
    const custom = resolveExperience({ ...base, saved: { quickActions: ['log-mood'], 'dashboard.layout': ['wellness'] } });
    expect(custom.pinned).toEqual(PINNED);
    expect(custom.pinned[0].removable).toBe(false);
  });

  it('uses the stage only to order the default among sections her own modules give her', () => {
    const noPregnancyModule = resolveExperience({ ...base, stage: 'PREGNANT' });
    expect(noPregnancyModule.layout.sections).toEqual(resolveExperience(base).layout.sections.filter(() => true));
    const withModule = resolveExperience({ ...base, enabledModules: [...base.enabledModules, 'pregnancy-journey'], stage: 'PREGNANT' });
    expect(withModule.layout.sections.slice(0, 2)).toEqual(['today', 'pregnancy']);
    expect(resolveExperience({ ...base, stage: 'UNSET' }).layout.sections).toEqual(resolveExperience(base).layout.sections);
  });

  it('puts voice first only when she prefers it and has not chosen her quick actions', () => {
    expect(resolveExperience({ ...base, saved: { 'input.preferred': 'VOICE' } }).quickActions.items[0]).toBe('speak-to-ai');
    expect(resolveExperience({ ...base, saved: { 'input.preferred': 'VOICE', quickActions: ['log-mood'] } }).quickActions.items).toEqual(['log-mood']);
  });
});

describe('isolation (M14.1, PAH-007 and PAH-012)', () => {
  const root = join(import.meta.dirname, '..', '..', '..');
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') && !path.includes('/generated/') ? [path] : []; });
  const sources = files(root);

  it('is imported by nothing but the application module', () => {
    const importers = sources.filter((file) => !file.includes('/modules/personalisation/') && /from '[^']*personalisation\//.test(readFileSync(file, 'utf8')));
    // M14.4 D28: two pure files of the proactive engine reuse the stability rule and the report floor so that one rule governs both; they import numbers and
    // functions without a database or a service, and nothing else of personalisation is reachable from the proactive module
    expect(importers.map((file) => file.slice(root.length + 1))).toEqual(['app.module.ts', 'modules/proactive/insights-math.ts', 'modules/proactive/learning-math.ts']);
  });

  it('reads no health, findings, intelligence, AI or document code (staff only for the aggregate evaluation route, M14.3)', () => {
    const own = sources.filter((file) => file.includes('/modules/personalisation/') && !file.includes('__tests__'));
    const imported = own.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/from '\.\.\/([a-z-]+)\//g)].map((match) => match[1]));
    const allowed = new Set(['audit', 'authentication', 'consent', 'experience', 'health-profile', 'life-stage', 'onboarding', 'staff']);
    expect([...new Set(imported)].filter((module) => !allowed.has(module))).toEqual([]);
  });

  it('is never named in code that feeds findings, the AI or the timeline', () => {
    const feeders = sources.filter((file) => /modules\/(ai-[a-z-]+|findings|intelligence|cross-condition|timeline|health-records)\//.test(file) && !file.includes('__tests__'));
    for (const file of feeders) expect(readFileSync(file, 'utf8'), file).not.toMatch(/engagementDay|preferenceEntry|PersonalisationService/);
  });
});
