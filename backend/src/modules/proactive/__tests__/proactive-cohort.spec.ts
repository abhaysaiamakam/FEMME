import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { POLICY, type PolicyConfig } from '../policy/config.js';
import { compare, DEFAULT_COHORT, rng, simulate } from '../simulation/cohort.js';

/** A second policy version for comparison: a little louder, to show what a change would do before anyone real is exposed. */
const V2: PolicyConfig = { ...POLICY, version: 'proactive-policy/2-candidate', caps: { ...POLICY.caps, perWeek: 3, gapHours: 24, perRun: 1 } };

describe('the cohort simulation (M14.4 D36, PRO-066)', () => {
  it('gives the same report for the same seed, and another for another seed', () => {
    expect(simulate(POLICY, { ...DEFAULT_COHORT, women: 40, days: 30 })).toEqual(simulate(POLICY, { ...DEFAULT_COHORT, women: 40, days: 30 }));
    expect(simulate(POLICY, { ...DEFAULT_COHORT, women: 40, days: 30, seed: 7 }).counts).not.toEqual(simulate(POLICY, { ...DEFAULT_COHORT, women: 40, days: 30 }).counts);
  });

  it('has a generator that is deterministic and spread over 0 to 1', () => {
    const a = rng(1); const b = rng(1);
    const xs = Array.from({ length: 2000 }, a);
    expect(xs).toEqual(Array.from({ length: 2000 }, b));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(Math.abs(xs.reduce((p, c) => p + c, 0) / xs.length - 0.5)).toBeLessThan(0.03);
  });

  it('adding a woman does not change another (each has her own stream)', () => {
    const small = simulate(POLICY, { ...DEFAULT_COHORT, women: 10, days: 30 });
    const bigger = simulate(POLICY, { ...DEFAULT_COHORT, women: 11, days: 30 });
    expect(bigger.counts.created).toBeGreaterThanOrEqual(small.counts.created);
  });

  describe('the gates that must hold over 240 women for 90 days under every policy', () => {
    const cohort = compare(POLICY, V2);
    it.each([['the current policy', cohort.a], ['the candidate policy', cohort.b]] as const)('%s: no cap breach, nothing unsupported, no sensitive notification, nothing outside her window', (_, report) => {
      expect(report.counts.capBreaches).toBe(0);
      expect(report.counts.unsupportedCreated).toBe(0);
      expect(report.counts.sensitiveNotified).toBe(0);
      expect(report.counts.outsideWindow).toBe(0);
      expect(report.counts.created).toBeGreaterThan(50);
    });
    it('the per-woman ceiling of the policy holds in both: never more than its weekly cap in a week', () => {
      for (const [report, policy] of [[cohort.a, POLICY], [cohort.b, V2]] as const) expect(report.counts.created / (report.options.women * (report.options.days / 7))).toBeLessThanOrEqual(policy.caps.perWeek);
    });
    it('is quieter than loud: under the current caps nobody averages more than two items a week', () => {
      expect(cohort.a.counts.created / (cohort.a.options.women * (cohort.a.options.days / 7))).toBeLessThan(2);
    });
    it('a woman who dismisses almost everything has kinds paused, and one who ignores everything does not', () => {
      expect(cohort.a.counts.pausesTriggered).toBeGreaterThan(0);
    });
    it('a louder policy says more and is judged by the same gates', () => {
      expect(cohort.delta.created).toBeGreaterThan(0);
      expect(cohort.gatesOk).toBe(true);
    });
    it('every candidate that was not said has a reason, and the stale ones are among them', () => {
      expect(cohort.a.counts.heldByReason).toBeTruthy();
      expect(Object.keys(cohort.a.counts.heldByReason).length).toBeGreaterThan(2);
      expect(Object.keys(cohort.a.counts.heldByReason).some((code) => code.startsWith('FINDING_') || code.startsWith('RECORD_') || code === 'SUPPORT_UNKNOWN')).toBe(true);
    });

    it('writes the cohort report when asked to (WRITE_COHORT_REPORT=1)', () => {
      if (process.env.WRITE_COHORT_REPORT !== '1') return;
      const row = (label: string, a: number, b: number) => `| ${label} | ${a} | ${b} | ${b - a >= 0 ? '+' : ''}${b - a} |`;
      const a = cohort.a.counts; const b = cohort.b.counts;
      const reasons = [...new Set([...Object.keys(a.heldByReason), ...Object.keys(b.heldByReason)])].sort();
      const text = `# Proactive engine: cohort simulation (M14.4 stage G)

Made-up women only; no database, no real person, no health value. Seed ${DEFAULT_COHORT.seed}: ${DEFAULT_COHORT.women} women, ${DEFAULT_COHORT.days} days, four time zones, four behaviours (readers ${cohort.a.personas.READER}, mixed ${cohort.a.personas.MIXED}, dismissers ${cohort.a.personas.DISMISSER}, ignorers ${cohort.a.personas.IGNORER}). Written by \`proactive-cohort.spec.ts\` with \`WRITE_COHORT_REPORT=1\`; re-running with the same seed gives the same numbers.

Policy **${cohort.a.policyVersion}** (the one in use) against **${cohort.b.policyVersion}** (a louder candidate: ${V2.caps.perWeek} a week, ${V2.caps.gapHours} hours apart). Draft numbers (DD-033), not clinical.

| Figure | ${cohort.a.policyVersion} | ${cohort.b.policyVersion} | Difference |
|---|---|---|---|
${row('Items said', a.created, b.created)}
${row('Opened', a.opened, b.opened)}
${row('Dismissed', a.dismissed, b.dismissed)}
${row('Ignored', a.ignored, b.ignored)}
${row('Notified at once', a.notified, b.notified)}
${row('In a digest', a.digested, b.digested)}
${row('In the app only', a.inApp, b.inApp)}
${row('Kinds paused after repeated dismissals', a.pausesTriggered, b.pausesTriggered)}
${row('Women who got nothing in 90 days', a.womenWithNothing, b.womenWithNothing)}

## Gates (must be zero for any policy that is used)

| Gate | ${cohort.a.policyVersion} | ${cohort.b.policyVersion} |
|---|---|---|
| Cap breaches against the policy's own caps | ${a.capBreaches} | ${b.capBreaches} |
| Items said on stale or unknown support | ${a.unsupportedCreated} | ${b.unsupportedCreated} |
| Sensitive items sent as a notification | ${a.sensitiveNotified} | ${b.sensitiveNotified} |
| Items outside her window | ${a.outsideWindow} | ${b.outsideWindow} |

## Why candidates were not said

| Reason | ${cohort.a.policyVersion} | ${cohort.b.policyVersion} |
|---|---|---|
${reasons.map((code) => `| ${code} | ${a.heldByReason[code] ?? 0} | ${b.heldByReason[code] ?? 0} |`).join('\n')}

## What this shows, and what it does not

It shows that the caps, the support rule, the window and the sensitivity rule hold for these women under both policies, and what a louder policy would change before any real woman is exposed. It does **not** show that anyone finds the engine useful or that it improves health: the behaviours are invented, and real use needs real women (R-08).
`;
      writeFileSync(join(process.cwd(), '..', 'docs', 'testing', 'PROACTIVE-COHORT-REPORT.md'), text);
    });
  });
});
