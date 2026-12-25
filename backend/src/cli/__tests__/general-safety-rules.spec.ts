import { describe, expect, it } from 'vitest';

import { evaluateSafety, type SafetyRecord } from '../../modules/safety/safety-evaluator.js';
import { GENERAL_SAFETY_RULES, POSTPARTUM_SAFETY_RULES, PREGNANCY_GUIDANCE } from '../demo-data/demo-rule-parameters.js';

const rules = [...GENERAL_SAFETY_RULES, ...POSTPARTUM_SAFETY_RULES].map((rule) => ({ ...rule, version: 1 }));
const symptom = (termCode: string): SafetyRecord => ({ subject: 'symptom', termCode, severity: null, painScore: null, painLocations: null });

describe('the demonstration rule for every woman', () => {
  it.each(['CHEST_PAIN', 'BREATHLESSNESS'])('%s leads to urgent help outside pregnancy and birth, even with no strength given', (code) => {
    const result = evaluateSafety(symptom(code), rules, { pregnancyRecorded: false, daysSinceBirth: 'NONE' });
    expect(result).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW' });
    expect(result.matches.map((match) => match.guidanceContentKey)).toEqual(['safety-chest-breathing']);
  });
  it('still leads there when it is not known whether she is pregnant', () => {
    expect(evaluateSafety(symptom('CHEST_PAIN'), rules, { pregnancyRecorded: null }).level).toBe('EMERGENCY_NOW');
  });
  it('says nothing about other symptoms and points to a text that exists', () => {
    expect(evaluateSafety(symptom('ACNE'), rules, { pregnancyRecorded: false, daysSinceBirth: 'NONE' }).matches).toEqual([]);
    for (const rule of GENERAL_SAFETY_RULES) expect(PREGNANCY_GUIDANCE).toHaveProperty([rule.parameters.guidanceContentKey as string]);
  });
});
