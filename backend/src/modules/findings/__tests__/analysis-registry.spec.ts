import { describe, expect, it, vi } from 'vitest';

import type { RuleRegistryService } from '../../governance/rules/rule-registry.service.js';
import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput } from '../analysis-definition.js';
import { AnalysisRegistrationError, AnalysisRegistry } from '../analysis-registry.js';
import { computeInputHash } from '../input-hash.js';
import { AnalysisOutputError, assertValidOutput } from '../output-validation.js';

const input: AnalysisRunInput = { evaluationDate: '2026-01-01', findingType: 'a-type', subjectKey: '', rules: [], records: [], tables: [] };
const result = (): AnalysisRunOutput => ({ outcome: 'RESULT', result: { v: 1 }, dataQuality: {}, missingInformation: [], limitations: ['Synthetic'], uncertainty: { level: 'LOW' } });

const definition = (over: Partial<AnalysisDefinition> = {}): AnalysisDefinition => {
  const run = () => result();
  return {
    key: 'synthetic-analysis', version: 1, contentClass: 'VALIDATED_CALCULATION', findingTypes: ['a-type'], purpose: 'CYCLE_PREDICTION',
    scopes: ['INTELLIGENCE_INSIGHTS'], rules: [], collect: async () => undefined, run,
    golden: [{ name: 'g', input, expected: run(), expectedInputHash: computeInputHash({ key: 'synthetic-analysis', version: 1 }, input) }],
    ...over,
  };
};
const rules = (status: 'APPROVED' | 'RETIRED' | 'MISSING' = 'APPROVED') =>
  ({ get: vi.fn(async () => { if (status === 'MISSING') throw new Error('nf'); return { status }; }) }) as unknown as RuleRegistryService;

describe('analysis registry (plan D7)', () => {
  it('ships empty', () => {
    expect(new AnalysisRegistry(rules()).size).toBe(0);
  });

  it('registers a valid analysis, finds it by version and returns the newest as latest', () => {
    const registry = new AnalysisRegistry(rules());
    registry.register(definition());
    registry.register(definition({ version: 2, golden: [{ name: 'g', input, expected: result(), expectedInputHash: computeInputHash({ key: 'synthetic-analysis', version: 2 }, input) }] }));
    expect(registry.get('synthetic-analysis', 1)?.version).toBe(1);
    expect(registry.latest('synthetic-analysis')?.version).toBe(2);
    expect(registry.latest('other')).toBeUndefined();
    expect(registry.size).toBe(2);
  });

  it('refuses a duplicate registration and every malformed definition', () => {
    const registry = new AnalysisRegistry(rules());
    registry.register(definition());
    expect(() => registry.register(definition())).toThrow(/registered twice/);
    const bad: Array<[string, Partial<AnalysisDefinition>, RegExp]> = [
      ['key', { key: 'Bad Key' }, /malformed key/],
      ['version zero', { version: 0 }, /malformed version/],
      ['fractional version', { version: 1.5 }, /malformed version/],
      ['clinical class', { contentClass: 'CLINICAL_CONCLUSION' as never }, /content class/],
      ['no finding types', { findingTypes: [] }, /finding types/],
      ['bad finding type', { findingTypes: ['Bad Type'] }, /finding types/],
      ['repeated finding type', { findingTypes: ['a-type', 'a-type'] }, /repeated/],
      ['purpose', { purpose: 'MARKETING' as never }, /access purpose/],
      ['no scopes', { scopes: [] }, /permission scopes/],
      ['unknown scope', { scopes: ['EVERYTHING' as never] }, /permission scopes/],
      ['bad rule key', { rules: [{ key: 'Bad Key', version: 1 }] }, /./],
      ['bad rule version', { rules: [{ key: 'rule-a', version: 0 }] }, /./],
      ['rule twice', { rules: [{ key: 'rule-a', version: 1 }, { key: 'rule-a', version: 1 }] }, /twice/],
      ['no golden', { golden: [] }, /golden fixtures are required/],
      ['no run', { run: undefined as never }, /run is required/],
    ];
    for (const [label, over, pattern] of bad) {
      expect(() => new AnalysisRegistry(rules()).register(definition(over)), label).toThrow(pattern);
    }
  });

  it('refuses an analysis that is not deterministic or does not reproduce its golden case (INT-007)', () => {
    let calls = 0;
    expect(() => new AnalysisRegistry(rules()).register(definition({ run: () => ({ ...result(), result: { v: ++calls } }) }))).toThrow(/not deterministic/);
    expect(() => new AnalysisRegistry(rules()).register(definition({ run: () => ({ ...result(), result: { v: 2 } }) }))).toThrow(/no longer reproduces/);
    const wrongHash = definition();
    wrongHash.golden = [{ ...wrongHash.golden[0], expectedInputHash: 'a'.repeat(64) }];
    expect(() => new AnalysisRegistry(rules()).register(wrongHash)).toThrow(/input hash changed/);
  });

  it('refuses to start when a declared rule is not approved or does not exist, and starts when it is', async () => {
    const withRule = definition({ rules: [{ key: 'rule-a', version: 1 }] });
    const make = (status: 'APPROVED' | 'RETIRED' | 'MISSING') => {
      const registry = new AnalysisRegistry(rules(status));
      registry.register(withRule);
      return registry;
    };
    await expect(make('APPROVED').verify()).resolves.toBeUndefined();
    await expect(make('RETIRED').verify()).rejects.toThrow(AnalysisRegistrationError);
    await expect(make('RETIRED').verify()).rejects.toThrow(/not approved/);
    await expect(make('MISSING').verify()).rejects.toThrow(/does not exist/);
    await expect(new AnalysisRegistry(rules()).onApplicationBootstrap()).resolves.toBeUndefined();
  });
});

describe('analysis output validation', () => {
  const check = (output: unknown, type = 'a-type') => assertValidOutput(definition(), type, output as AnalysisRunOutput);

  it('accepts a result and an insufficient-data outcome', () => {
    expect(() => check(result())).not.toThrow();
    expect(() => check({ outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'], dataQuality: {}, missingInformation: ['x'], limitations: ['l'], uncertainty: {} })).not.toThrow();
  });

  it('refuses text the database cannot store, and output nested deeper than the store accepts (F3)', () => {
    const wrap = (result: unknown) => ({ ...result0(), result }) as unknown;
    const result0 = () => result();
    const deep = (levels: number) => {
      let value: Record<string, unknown> = {};
      for (let i = 0; i < levels; i += 1) value = { a: value };
      return value;
    };
    for (const bad of [{ a: '\ud800' }, { a: 'x\udc00' }, { a: 'x\ud800y' }, { ['k\ud800']: 1 }, { a: ['ok', { b: '\udfff' }] }]) {
      expect(() => check(wrap(bad)), JSON.stringify(bad)).toThrow(/not well-formed Unicode/);
    }
    // a valid surrogate pair (an emoji) and ordinary non-ASCII text are fine
    expect(() => check(wrap({ a: '\ud83d\ude00 ünï ✓' }))).not.toThrow();
    expect(() => check(wrap(deep(18)))).not.toThrow(); // the result sits two levels below the output
    expect(() => check(wrap(deep(19)))).toThrow(/nested too deeply/);
    expect(() => check(wrap(deep(60_000)))).toThrow(AnalysisOutputError); // refused cleanly, no stack overflow
  });

  it('refuses a defective output, one defect at a time', () => {
    const base = result();
    const bad: Array<[string, unknown, string?]> = [
      ['undeclared type', base, 'other-type'],
      ['unknown outcome', { ...base, outcome: 'GUESS' }],
      ['no quality', { ...base, dataQuality: undefined }],
      ['no uncertainty', { ...base, uncertainty: [] }],
      ['no limitations list', { ...base, limitations: undefined }],
      ['empty limitations', { ...base, limitations: [] }],
      ['blank limitation', { ...base, limitations: ['  '] }],
      ['too many limitations', { ...base, limitations: Array.from({ length: 101 }, () => 'x') }],
      ['limitations too large', { ...base, limitations: ['x'.repeat(20_001)] }],
      ['result missing', { ...base, result: undefined }],
      ['result not an object', { ...base, result: [1] }],
      ['result too large', { ...base, result: { a: 'x'.repeat(66_000) } }],
      ['quality too large', { ...base, dataQuality: { a: 'x'.repeat(17_000) } }],
      ['NUL in the result', { ...base, result: { a: 'x\u0000' } }],
      ['reasons on a result', { ...base, reasons: ['NOT_ENOUGH_RECORDS'] }],
      ['no reasons', { outcome: 'INSUFFICIENT_DATA', reasons: [], dataQuality: {}, missingInformation: [], limitations: ['l'], uncertainty: {} }],
      ['unknown reason', { outcome: 'INSUFFICIENT_DATA', reasons: ['BECAUSE'], dataQuality: {}, missingInformation: [], limitations: ['l'], uncertainty: {} }],
      ['result on insufficient data', { outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'], result: {}, dataQuality: {}, missingInformation: [], limitations: ['l'], uncertainty: {} }],
      ['not an object', 'text'],
    ];
    for (const [label, output, type] of bad) {
      expect(() => check(output, type), label).toThrow(AnalysisOutputError);
    }
  });
});
