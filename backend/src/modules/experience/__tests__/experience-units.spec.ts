import { describe, expect, it } from 'vitest';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { composeTemplate, DEFAULT_WIDGETS, MODULE_WIDGETS } from '../context-templates.js';
import { versionOf } from '../experience-context.service.js';
import { resolveExperience } from '../experience-resolver.js';
import { QUICK_ACTION_ROUTES, QUICK_ACTIONS, SECTIONS } from '../preference-registry.js';

const input = { language: 'en', timeZone: 'UTC', interactionMode: null, explanationDetail: null, modules: ['cycle-tracking', 'pcos'], journeys: ['pcos'], stage: 'TRACKING', chosen: {} as Record<string, string | string[]> };

describe('the experience context version (M14.5 D14, D20)', () => {
  it('is stable for the same settings whatever the order they are listed in', () => {
    expect(versionOf(input)).toBe(versionOf({ ...input, modules: ['pcos', 'cycle-tracking'] }));
    expect(versionOf(input)).toMatch(/^[0-9a-f]{16}$/);
  });
  it('changes with her modules, her confirmed stage, her language and each preference she chose, and not with her time zone', () => {
    const seen = new Set([versionOf(input)]);
    for (const changed of [{ modules: ['cycle-tracking'] }, { stage: 'PREGNANT' }, { language: 'hi' }, { journeys: [] }, { interactionMode: 'VOICE' }, { explanationDetail: 'BRIEF' }, { chosen: { 'view.density': 'COMPACT' } }, { chosen: { 'view.density': 'DETAILED' } }]) seen.add(versionOf({ ...input, ...changed }));
    expect(seen.size).toBe(9);
    expect(versionOf({ ...input, timeZone: 'Asia/Kolkata' })).toBe(versionOf(input));
  });
});

describe('the experience resolver reaches every surface and hides nothing (M14.5 D12, D19)', () => {
  const base = { enabledModules: ['cycle-tracking', 'pcos'], stage: 'TRACKING', saved: {}, journeyCount: 1 };

  it('keeps every section, every quick action and every input method available whatever she chose', () => {
    for (const saved of [{}, { 'dashboard.layout': ['wellness'] }, { quickActions: ['ask-ai'] }, { 'view.density': 'COMPACT' }, { 'content.emphasis': ['labs'] }, { 'input.preferred': 'VOICE' }] as const) {
      const out = resolveExperience({ ...base, saved: saved as never });
      expect([...out.layout.sections, ...out.layout.more].sort()).toEqual([...SECTIONS].sort());
      expect([...out.quickActions.items, ...out.quickActions.more].sort()).toEqual([...QUICK_ACTIONS].sort());
      expect(out.pinned.every((item) => item.removable === false)).toBe(true);
      expect(out.surfaces.timeline.everyGroupAvailable).toBe(true);
      expect(out.surfaces.education.everyTopicAvailable).toBe(true);
      expect(out.surfaces.reports.everySectionAvailable).toBe(true);
    }
  });

  it('gives wellness its own widgets, so the section is never empty', () => {
    expect(resolveExperience(base).surfaces.wellness.widgets.length).toBeGreaterThanOrEqual(4);
  });

  it('puts what she emphasised first in the timeline, education and reports, and nothing else changes', () => {
    const plain = resolveExperience(base);
    const chosen = resolveExperience({ ...base, saved: { 'content.emphasis': ['labs', 'wellness'] } });
    expect(chosen.surfaces.education.topicsFirst).toEqual(['labs', 'wellness']);
    expect(chosen.surfaces.timeline.groupsFirst.slice(0, 2)).toEqual(['laboratory', 'lifestyle']);
    expect(chosen.surfaces.reports.status).toBe('READY_FOR_M9_3');
    expect(chosen.layout.sections).toEqual(plain.layout.sections);
  });

  it('follows her confirmed stage and modules in the same way on every surface', () => {
    const pregnant = resolveExperience({ ...base, stage: 'PREGNANT', enabledModules: ['cycle-tracking', 'pregnancy-journey'] });
    expect(pregnant.layout.sections[1]).toBe('pregnancy');
    expect(pregnant.surfaces.timeline.groupsFirst).toContain('milestones');
    // stage never hides anything
    expect(pregnant.layout.more.concat(pregnant.layout.sections)).toHaveLength(SECTIONS.length);
  });
});

describe('every surface points at a route that exists (M14.5 D12, D16)', () => {
  const api = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', '..', 'docs', 'api', 'openapi.json'), 'utf8')) as { paths: Record<string, Record<string, unknown>> };

  it('opens a real route for every quick action, and has one for each', () => {
    expect(Object.keys(QUICK_ACTION_ROUTES).sort()).toEqual([...QUICK_ACTIONS].sort());
    for (const [action, route] of Object.entries(QUICK_ACTION_ROUTES)) expect(api.paths[route.path]?.[route.method], action).toBeTruthy();
  });

  it('gives every section of the home at least one widget once every module is on, and each widget a real route', () => {
    const all = composeTemplate(Object.keys(MODULE_WIDGETS));
    for (const section of SECTIONS) expect(all.widgets.some((widget) => widget.section === section), `section ${section} has no widget`).toBe(true);
    for (const widget of [...DEFAULT_WIDGETS, ...Object.values(MODULE_WIDGETS).flatMap((entry) => entry.widgets)]) {
      const path = widget.source.replace(/\{[^}]+\}/g, (match) => match);
      expect(api.paths[path], `${widget.key} -> ${widget.source}`).toBeTruthy();
    }
  });
});
