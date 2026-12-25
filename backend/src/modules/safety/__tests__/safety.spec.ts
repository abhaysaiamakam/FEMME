import { describe, expect, it } from 'vitest';

import { evaluateSafety, type SafetyContext, type SafetyRecord, type SafetyRuleInput } from '../safety-evaluator.js';
import { SafetyRuleError, parseSafetyRule } from '../safety-rule.js';

/** Every rule here is SYNTHETIC test data: not a rule, not guidance, not clinically meaningful. */
const base = { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'synthetic-guidance' };
const symptomRule = { ...base, subject: 'symptom', terms: ['HEADACHE'] };
const pressureRule = { ...base, subject: 'measurement', type: 'BLOOD_PRESSURE_SYSTOLIC', thresholds: [{ unitCode: 'mm[Hg]', atLeast: 111 }] };
const bleedingRule = { ...base, subject: 'bleeding', intensityAtLeast: 'MEDIUM' };
const rule = (parameters: unknown, key = 'synthetic', version = 1): SafetyRuleInput => ({ key, version, parameters });

const symptom = (over: Partial<Extract<SafetyRecord, { subject: 'symptom' }>> = {}): SafetyRecord => ({
  subject: 'symptom', termCode: 'HEADACHE', severity: null, painScore: null, painLocations: null, ...over,
});
const pressure = (value: number, unitCode: string | null = 'mm[Hg]'): SafetyRecord => ({ subject: 'measurement', type: 'BLOOD_PRESSURE_SYSTOLIC', value, unitCode });
const unknownPregnancy = { pregnancyRecorded: null };
const none = { pregnancyRecorded: false };
const pregnant = { pregnancyRecorded: true };
const run = (record: SafetyRecord, rules: unknown[], context: SafetyContext = none) => evaluateSafety(record, rules.map((item, index) => rule(item, `r${index}`)), context);

describe('safety rule format (M3.4 D2, D3)', () => {
  it('accepts the three subjects', () => {
    const full = { ...symptomRule, minSeverity: 'SEVERE', minPainScore: 7, painLocationsAny: ['HEAD'], whilePregnancyRecorded: true };
    for (const good of [full, symptomRule, pressureRule, bleedingRule]) expect(parseSafetyRule(good)).toEqual(good);
    expect(parseSafetyRule({ ...pressureRule, type: 'BLOOD_GLUCOSE', thresholds: [{ unitCode: 'mg/dL', atMost: 1 }, { unitCode: 'mmol/L', atMost: 0.05 }] })).toBeTruthy();
  });

  it.each([
    ['not an object', null],
    ['unknown format', { ...symptomRule, format: 'safety-rule/2' }],
    ['unknown level', { ...symptomRule, level: 'LOW' }],
    ['no guidance', { ...symptomRule, guidanceContentKey: undefined }],
    ['guidance written in the rule', { ...symptomRule, guidanceContentKey: 'Call now.' }],
    ['unknown subject', { ...base, subject: 'mood' }],
    ['an extra field', { ...symptomRule, minSeverty: 'SEVERE' }],
    ['another subject’s field', { ...symptomRule, intensityAtLeast: 'HEAVY' }],
    ['free text', { ...symptomRule, textContains: 'faint' }],
    ['no terms', { ...symptomRule, terms: [] }],
    ['unknown term', { ...symptomRule, terms: ['FAINTING_UNKNOWN'] }],
    ['repeated term', { ...symptomRule, terms: ['HEADACHE', 'HEADACHE'] }],
    ['unknown severity', { ...symptomRule, minSeverity: 'BAD' }],
    ['pain score out of range', { ...symptomRule, minPainScore: 11 }],
    ['pain score not whole', { ...symptomRule, minPainScore: 6.5 }],
    ['unknown place', { ...symptomRule, painLocationsAny: ['ELBOW'] }],
    ['unsupported measurement', { ...pressureRule, type: 'WEIGHT' }],
    ['no thresholds', { ...pressureRule, thresholds: [] }],
    ['wrong unit', { ...pressureRule, thresholds: [{ unitCode: 'mg/dL', atLeast: 1 }] }],
    ['unit twice', { ...pressureRule, thresholds: [{ unitCode: 'mm[Hg]', atLeast: 1 }, { unitCode: 'mm[Hg]', atMost: 2 }] }],
    ['both limits', { ...pressureRule, thresholds: [{ unitCode: 'mm[Hg]', atLeast: 1, atMost: 2 }] }],
    ['neither limit', { ...pressureRule, thresholds: [{ unitCode: 'mm[Hg]' }] }],
    ['limit not a number', { ...pressureRule, thresholds: [{ unitCode: 'mm[Hg]', atLeast: '1' }] }],
    ['unknown threshold field', { ...pressureRule, thresholds: [{ unitCode: 'mm[Hg]', atLeast: 1, above: 2 }] }],
    ['unknown bleeding', { ...bleedingRule, intensityAtLeast: 'FLOODING' }],
    ['pregnancy false', { ...symptomRule, whilePregnancyRecorded: false }],
  ])('refuses %s', (_name, bad) => {
    expect(() => parseSafetyRule(bad)).toThrow(SafetyRuleError);
  });
});

describe('safety evaluation (M3.4 D4, D5)', () => {
  it('matches and names the rule, its level and its guidance', () => {
    expect(run(symptom(), [symptomRule])).toEqual({
      state: 'MATCHED', level: 'SAME_DAY', notAssessed: [],
      matches: [{ ruleKey: 'r0', version: 1, level: 'SAME_DAY', guidanceContentKey: 'synthetic-guidance' }],
    });
  });

  it('puts the most urgent match first, whatever order the rules come in', () => {
    const result = run(symptom(), [{ ...symptomRule, level: 'CONTACT_CLINICIAN' }, { ...symptomRule, level: 'EMERGENCY_NOW' }, symptomRule]);
    expect(result.level).toBe('EMERGENCY_NOW');
    expect(result.matches.map((match) => match.level)).toEqual(['EMERGENCY_NOW', 'SAME_DAY', 'CONTACT_CLINICIAN']);
  });

  it('is never "no rule matched" when there is no rule for what she recorded', () => {
    const notAssessed = { state: 'NOT_ASSESSED', level: null, matches: [], notAssessed: ['NO_RULE_FOR_THIS'] };
    expect(run(symptom(), [])).toEqual(notAssessed);
    expect(run(symptom({ termCode: 'ACNE' }), [symptomRule, pressureRule, bleedingRule])).toEqual(notAssessed);
    expect(run({ subject: 'measurement', type: 'WEIGHT', value: 70, unitCode: 'kg' }, [pressureRule])).toEqual(notAssessed);
  });

  it('says so when she wrote only free text', () => {
    expect(run(symptom({ termCode: null }), [symptomRule])).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['FREE_TEXT_ONLY'] });
  });

  it('says "no rule matched" only when a rule for it was fully answered', () => {
    expect(run(symptom({ severity: 'MILD' }), [{ ...symptomRule, minSeverity: 'SEVERE' }])).toEqual({ state: 'NO_RULE_MATCHED', level: null, matches: [], notAssessed: [] });
  });

  it.each([
    ['severity', { ...symptomRule, minSeverity: 'SEVERE' }, symptom()],
    ['pain score', { ...symptomRule, minPainScore: 5 }, symptom()],
    ['pain place', { ...symptomRule, painLocationsAny: ['HEAD'] }, symptom({ painLocations: [] })],
    ['bleeding intensity', bleedingRule, { subject: 'bleeding', intensity: null } as SafetyRecord],
    ['a unit the rule covers', pressureRule, pressure(500, null)],
    ['a number', pressureRule, pressure(Number.NaN)],
  ])('is not assessed when the record does not give %s', (_name, parameters, record) => {
    expect(run(record, [parameters])).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NOT_ENOUGH_DETAIL'] });
  });

  it('compares at the boundaries', () => {
    const severe = { ...symptomRule, minSeverity: 'SEVERE', minPainScore: 5 };
    expect(run(symptom({ severity: 'SEVERE', painScore: 5 }), [severe]).state).toBe('MATCHED');
    expect(run(symptom({ severity: 'VERY_SEVERE', painScore: 4 }), [severe]).state).toBe('NO_RULE_MATCHED');
    expect(run(symptom({ severity: 'MODERATE', painScore: 9 }), [severe]).state).toBe('NO_RULE_MATCHED');
    expect(run(pressure(111), [pressureRule]).state).toBe('MATCHED');
    expect(run(pressure(110), [pressureRule]).state).toBe('NO_RULE_MATCHED');
    const low = { ...pressureRule, thresholds: [{ unitCode: 'mm[Hg]', atMost: 50 }] };
    expect(run(pressure(50), [low]).state).toBe('MATCHED');
    expect(run(pressure(51), [low]).state).toBe('NO_RULE_MATCHED');
    expect(run({ subject: 'bleeding', intensity: 'MEDIUM' }, [bleedingRule]).state).toBe('MATCHED');
    expect(run({ subject: 'bleeding', intensity: 'LIGHT' }, [bleedingRule]).state).toBe('NO_RULE_MATCHED');
    expect(run(symptom({ painLocations: ['PELVIS', 'HEAD'] }), [{ ...symptomRule, painLocationsAny: ['HEAD'] }]).state).toBe('MATCHED');
    expect(run(symptom({ painLocations: ['PELVIS'] }), [{ ...symptomRule, painLocationsAny: ['HEAD'] }]).state).toBe('NO_RULE_MATCHED');
  });

  it('lets one unmet condition settle it, even when another is not recorded', () => {
    const both = { ...symptomRule, minSeverity: 'SEVERE', minPainScore: 5 };
    expect(run(symptom({ severity: 'MILD' }), [both]).state).toBe('NO_RULE_MATCHED');
  });

  it('needs only one of the places a rule lists', () => {
    expect(run(symptom({ painLocations: ['HEAD'] }), [{ ...symptomRule, painLocationsAny: ['HEAD', 'PELVIS'] }]).state).toBe('MATCHED');
  });

  it('never converts units: a rule covers only the units it names', () => {
    const glucose = { ...pressureRule, type: 'BLOOD_GLUCOSE', thresholds: [{ unitCode: 'mg/dL', atLeast: 1 }] };
    expect(run({ subject: 'measurement', type: 'BLOOD_GLUCOSE', value: 99, unitCode: 'mmol/L' }, [glucose])).toMatchObject({ state: 'NOT_ASSESSED' });
  });

  it('applies a pregnancy rule only while one is recorded, and doubts when that is unknown', () => {
    const rules = [{ ...symptomRule, whilePregnancyRecorded: true }];
    expect(run(symptom(), rules, pregnant).state).toBe('MATCHED');
    expect(run(symptom(), rules, none)).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(run(symptom(), rules, unknownPregnancy)).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NOT_ENOUGH_DETAIL'] });
  });

  it('applies a postpartum rule only within the days the rule names, and doubts when the birth is unknown (H3 stage C)', () => {
    const rules = [{ ...bleedingRule, intensityAtLeast: 'HEAVY', whilePostpartumWithinDays: 84 }];
    const heavy: SafetyRecord = { subject: 'bleeding', intensity: 'HEAVY' };
    expect(run(heavy, rules, { pregnancyRecorded: false, daysSinceBirth: 10 }).state).toBe('MATCHED');
    expect(run(heavy, rules, { pregnancyRecorded: false, daysSinceBirth: 84 }).state).toBe('MATCHED');
    expect(run(heavy, rules, { pregnancyRecorded: false, daysSinceBirth: 85 })).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(run(heavy, rules, { pregnancyRecorded: false, daysSinceBirth: 'NONE' })).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(run(heavy, rules, { pregnancyRecorded: false, daysSinceBirth: null })).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NOT_ENOUGH_DETAIL'] });
    expect(run(heavy, rules, none)).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NOT_ENOUGH_DETAIL'] });
    expect(run({ subject: 'bleeding', intensity: 'LIGHT' }, rules, { pregnancyRecorded: false, daysSinceBirth: 5 }).state).not.toBe('MATCHED');
  });

  it('reads the postpartum window only as a whole number of days from 1 to 366', () => {
    for (const bad of [0, -1, 367, 1.5, '84', true, null]) expect(() => parseSafetyRule({ ...bleedingRule, whilePostpartumWithinDays: bad })).toThrow(SafetyRuleError);
    expect(parseSafetyRule({ ...bleedingRule, whilePostpartumWithinDays: 84 })).toMatchObject({ whilePostpartumWithinDays: 84 });
    expect(parseSafetyRule(bleedingRule)).not.toHaveProperty('whilePostpartumWithinDays');
  });

  it('checks a check-in rating against a rule for that kind, and doubts when there is no rating (H3 stage C)', () => {
    const rules = [{ ...base, subject: 'checkin', checkInKind: 'MOOD', ratingAtMost: 1 }];
    const mood = (rating: number | null): SafetyRecord => ({ subject: 'checkin', kind: 'MOOD', rating });
    expect(run(mood(1), rules).state).toBe('MATCHED');
    expect(run(mood(2), rules).state).toBe('NO_RULE_MATCHED');
    expect(run(mood(null), rules)).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NOT_ENOUGH_DETAIL'] });
    expect(run({ subject: 'checkin', kind: 'ENERGY', rating: 1 }, rules)).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(run(symptom(), rules)).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NO_RULE_FOR_THIS'] });
  });

  it('reads a check-in rule only with a rated kind and a limit of 1 to 4', () => {
    const ok = { ...base, subject: 'checkin', checkInKind: 'FATIGUE', ratingAtMost: 4 };
    expect(parseSafetyRule(ok)).toMatchObject({ checkInKind: 'FATIGUE', ratingAtMost: 4 });
    for (const bad of [{ ratingAtMost: 0 }, { ratingAtMost: 5 }, { ratingAtMost: 1.5 }, { checkInKind: 'STRESS' }, { checkInKind: undefined }, { terms: ['HEADACHE'] }]) {
      expect(() => parseSafetyRule({ ...ok, ...bad }), JSON.stringify(bad)).toThrow(SafetyRuleError);
    }
  });

  it('knows fever, chest pain and breathlessness as symptom terms for a rule (symptom list version 2)', () => {
    expect(parseSafetyRule({ ...symptomRule, terms: ['FEVER', 'CHEST_PAIN', 'BREATHLESSNESS'] })).toMatchObject({ terms: ['FEVER', 'CHEST_PAIN', 'BREATHLESSNESS'] });
    expect(() => parseSafetyRule({ ...symptomRule, terms: ['NOT_A_TERM'] })).toThrow(SafetyRuleError);
  });

  it('keeps a match, and still says what it could not check', () => {
    const result = run(symptom(), [symptomRule, { ...symptomRule, minSeverity: 'SEVERE' }, { format: 'nonsense' }]);
    expect(result.state).toBe('MATCHED');
    expect(result.notAssessed).toEqual(['NOT_ENOUGH_DETAIL', 'RULE_UNREADABLE']);
  });

  it('treats a rule it cannot read as doubt, never as no match', () => {
    expect(run(symptom({ severity: 'MILD' }), [{ ...symptomRule, minSeverity: 'SEVERE' }, {}])).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['RULE_UNREADABLE'] });
  });
});
