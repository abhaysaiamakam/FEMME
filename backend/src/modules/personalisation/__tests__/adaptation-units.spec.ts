import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { composeTemplate, DEFAULT_WIDGETS, MODULE_WIDGETS } from '../../experience/context-templates.js';
import { PINNED, resolveExperience } from '../../experience/experience-resolver.js';
import { addDays, infer, shareOf, type DayCount } from '../inference.js';
import { INPUT_METHODS, PREFERENCES, SECTIONS } from '../../experience/preference-registry.js';
import { confidenceBand, decide, STABILITY } from '../stability.js';

const days = (from: string, n: number, kind: DayCount['kind'], key: string, count = 1): DayCount[] => Array.from({ length: n }, (_, i) => ({ day: addDays(from, i), kind, key, count }));
const now = new Date('2026-04-01T09:00:00Z');
const ago = (n: number) => new Date(now.getTime() - n * 86_400_000);
const candidate = { key: 'input.preferred', value: 'VOICE', evidenceDays: 16, evidenceShare: 0.8 };
const base = { candidate, currentShare: null, now, lastAutoChangeAt: null, lastHerNoAt: null };

describe('stability rule (M14.2 D3, draft DD-032 numbers)', () => {
  it('applies only with enough days, and never for a minor variation', () => {
    expect(decide(base)).toBe('APPLY');
    expect(decide({ ...base, candidate: { ...candidate, evidenceDays: 13 } })).toBe('TOO_LITTLE_EVIDENCE');
    expect(decide({ ...base, candidate: { ...candidate, evidenceDays: STABILITY.minDays } })).toBe('APPLY');
  });

  it('needs a clear margin over what she has now', () => {
    expect(decide({ ...base, currentShare: 0.7 })).toBe('NO_MARGIN');
    expect(decide({ ...base, currentShare: 0.66 })).toBe('NO_MARGIN');
    expect(decide({ ...base, currentShare: 0.6 })).toBe('APPLY');
    expect(decide({ ...base, currentShare: 0 })).toBe('APPLY');
  });

  it('changes at most one thing in 14 days', () => {
    expect(decide({ ...base, lastAutoChangeAt: ago(13) })).toBe('PERIOD_LIMIT');
    expect(decide({ ...base, lastAutoChangeAt: ago(14) })).toBe('APPLY');
  });

  it('leaves a key alone for 30 days after she said no, and that comes first', () => {
    expect(decide({ ...base, lastHerNoAt: ago(29) })).toBe('QUIET_PERIOD');
    expect(decide({ ...base, lastHerNoAt: ago(30) })).toBe('APPLY');
    expect(decide({ ...base, lastHerNoAt: ago(1), lastAutoChangeAt: ago(1), candidate: { ...candidate, evidenceDays: 1 } })).toBe('QUIET_PERIOD');
  });

  it('labels confidence with a band, never a percentage', () => {
    expect(confidenceBand(7, 0.9)).toBe('LOW');
    expect(confidenceBand(null, null)).toBe('LOW');
    expect(confidenceBand(14, 0.7)).toBe('MEDIUM');
    expect(confidenceBand(21, 0.8)).toBe('HIGH');
    expect(confidenceBand(21, 0.79)).toBe('MEDIUM');
  });
});

describe('what the counts say about density, simplified entry and layout', () => {
  it('suggests simplified entry from quick logging and a detailed view from detailed use', () => {
    const quick = infer([...days('2026-03-01', 9, 'INPUT_METHOD_USED', 'QUICK', 3), ...days('2026-03-01', 9, 'INPUT_METHOD_USED', 'MANUAL', 1), ...days('2026-03-01', 9, 'INPUT_METHOD_USED', 'VOICE', 9)]);
    expect(quick.find((s) => s.key === 'entry.simplified')).toMatchObject({ value: 'ON', evidenceDays: 9 });
    const detail = infer([...days('2026-03-01', 8, 'FEATURE_OPENED', 'insights', 2), ...days('2026-03-01', 8, 'FEATURE_OPENED', 'labs'), ...days('2026-03-01', 8, 'FEATURE_OPENED', 'today')]);
    expect(detail.find((s) => s.key === 'view.density')).toMatchObject({ value: 'DETAILED' });
  });

  it('orders a suggested layout by the days each section was used', () => {
    const counts = [...days('2026-03-01', 12, 'FEATURE_OPENED', 'ai'), ...days('2026-03-01', 9, 'FEATURE_OPENED', 'cycle'), ...days('2026-03-01', 7, 'FEATURE_OPENED', 'labs'), ...days('2026-03-01', 3, 'FEATURE_OPENED', 'wellness')];
    expect(infer(counts).find((s) => s.key === 'dashboard.layout')!.value).toEqual(['ai', 'cycle', 'labs']);
  });

  it('measures what a current choice is worth, for the margin', () => {
    const counts = [...days('2026-03-01', 10, 'INPUT_METHOD_USED', 'VOICE', 3), ...days('2026-03-01', 10, 'INPUT_METHOD_USED', 'MANUAL', 1)];
    expect(shareOf(counts, 'input.preferred', 'VOICE')).toBe(0.75);
    expect(shareOf(counts, 'input.preferred', 'MANUAL')).toBe(0.25);
    expect(shareOf(counts, 'quickActions', ['ask-ai'])).toBe(0);
    expect(shareOf(counts, 'adaptation.mode', 'AUTO')).toBe(0);
  });

  it('never makes the engine able to set the adaptation mode itself', () => {
    expect(PREFERENCES['adaptation.mode'].inferFrom).toBeNull();
    expect(infer(days('2026-03-01', 30, 'FEATURE_OPENED', 'today')).map((s) => s.key)).not.toContain('adaptation.mode');
  });
});

describe('context templates (M14.2 D6)', () => {
  const api = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', '..', 'docs', 'api', 'openapi.json'), 'utf8')) as { paths: Record<string, unknown> };
  const everyWidget = [...DEFAULT_WIDGETS, ...Object.values(MODULE_WIDGETS).flatMap((module) => module.widgets)];

  it('points every widget at a route that exists', () => {
    for (const widget of everyWidget) expect(Object.keys(api.paths), widget.key).toContain(widget.source);
  });

  it('puts every widget in a section the home has, with unique keys within a template', () => {
    for (const widget of everyWidget) expect(SECTIONS).toContain(widget.section);
    for (const modules of [[], ...Object.keys(MODULE_WIDGETS).map((key) => [key]), Object.keys(MODULE_WIDGETS)]) {
      const keys = composeTemplate(modules).widgets.map((widget) => widget.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('comes only from the modules she switched on: nothing for a condition she did not choose', () => {
    expect(composeTemplate([]).contexts).toEqual([]);
    expect(composeTemplate(['cycle-tracking']).widgets.map((w) => w.key)).not.toContain('pcos-summary');
    const both = composeTemplate(['pcos', 'migraine']);
    expect(both.contexts.map((c) => c.key)).toEqual(['pcos', 'migraine']);
    expect(both.widgets.map((w) => w.key)).toEqual(expect.arrayContaining(['pcos-summary', 'migraine-summary', 'timeline']));
  });

  it('keeps no health data and no engagement in a template: descriptors only', () => {
    expect(JSON.stringify(composeTemplate(Object.keys(MODULE_WIDGETS)))).not.toMatch(/engagement|score|risk|diagnos/i);
  });
});

describe('what no adaptation can take away (M14.2 D4, D5; PAH-033, FND-038, INP-103, INP-105)', () => {
  const modulesCases = [[], ['cycle-tracking'], ['pcos', 'migraine', 'thyroid'], ['pregnancy-journey', 'documents'], Object.keys(MODULE_WIDGETS)];
  const stages = ['UNSET', 'TRACKING', 'CONCEIVING', 'PREGNANT', 'POSTPARTUM', 'PERIMENOPAUSE', 'MENOPAUSE'];
  const saves = [
    {},
    { 'dashboard.layout': ['ai'] },
    { 'dashboard.layout': ['wellness', 'today'], quickActions: ['log-mood'] },
    { 'input.preferred': 'VOICE', 'entry.simplified': 'ON', 'view.density': 'COMPACT' },
    { 'input.preferred': 'DOCUMENT', 'view.density': 'DETAILED', 'adaptation.mode': 'AUTO', 'features.prominent': ['labs'] },
  ];

  it('always carries the same pinned safety components, whatever the layout, stage, modules or preferences', () => {
    for (const enabledModules of modulesCases) for (const stage of stages) for (const saved of saves) {
      const out = resolveExperience({ enabledModules, stage, saved, journeyCount: 1 });
      expect(out.pinned).toBe(PINNED);
      expect(out.pinned.map((item) => item.key)).toEqual(['urgent-help', 'emergency-guidance', 'safety-notices', 'care-contacts']);
      expect(out.pinned.every((item) => item.removable === false)).toBe(true);
      // no section, quick action or widget can be or stand for a safety component
      const named = JSON.stringify([out.layout.sections, out.layout.more, out.quickActions, Object.values(out.layout.widgets)]);
      for (const item of PINNED) expect(named).not.toContain(item.key);
    }
  });

  it('never loses an input method, a section, or a full form or detailed view', () => {
    for (const enabledModules of modulesCases) for (const stage of stages) for (const saved of saves) {
      const out = resolveExperience({ enabledModules, stage, saved, journeyCount: 0 });
      expect([...out.inputMethods.order].sort()).toEqual([...INPUT_METHODS].sort());
      expect(out.inputMethods.all).toEqual([...INPUT_METHODS]);
      expect([...out.layout.sections, ...out.layout.more].sort()).toEqual([...SECTIONS].sort());
      expect(out.entry.fullFormsAvailable).toBe(true);
      expect(out.view.detailedViewsAvailable).toBe(true);
      // every widget of her template shows up exactly once, under a section she sees or under more
      const shown = Object.values(out.layout.widgets).flat().map((widget) => widget.key).sort();
      expect(shown).toEqual(composeTemplate(enabledModules).widgets.map((widget) => widget.key).sort());
    }
  });

  it('makes the preferred input easier to reach without removing another', () => {
    const out = resolveExperience({ enabledModules: [], stage: 'UNSET', saved: { 'input.preferred': 'VOICE' }, journeyCount: 0 });
    expect(out.inputMethods.order[0]).toBe('VOICE');
    expect(out.inputMethods.order).toHaveLength(INPUT_METHODS.length);
    expect(resolveExperience({ enabledModules: [], stage: 'UNSET', saved: {}, journeyCount: 0 }).inputMethods.order).toEqual([...INPUT_METHODS]);
  });

  it('shows simplified entry and density only as presentation, with the defaults when nothing is saved', () => {
    const plain = resolveExperience({ enabledModules: [], stage: 'UNSET', saved: {}, journeyCount: 0 });
    expect(plain.entry.simplified).toBe(false);
    expect(plain.view.density).toBe('COMPACT');
    expect(plain.adaptation.mode).toBe('SUGGEST');
    expect(resolveExperience({ enabledModules: [], stage: 'UNSET', saved: { 'entry.simplified': 'ON', 'view.density': 'DETAILED', 'adaptation.mode': 'AUTO' }, journeyCount: 0 })).toMatchObject({ entry: { simplified: true }, view: { density: 'DETAILED' }, adaptation: { mode: 'AUTO' } });
  });
});
