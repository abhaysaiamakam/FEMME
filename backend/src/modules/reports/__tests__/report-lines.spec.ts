import { describe, expect, it } from 'vitest';

import { Prisma } from '../../../generated/prisma/client.js';
import { familyText, measurementText } from '../report-assembly.service.js';

describe('the lines a doctor reads', () => {
  it('prints a measurement with its number, whether it comes as an exact decimal, a number or text', () => {
    expect(measurementText({ value: new Prisma.Decimal('68.8'), unit: 'kg' })).toBe('68.8 kg');
    expect(measurementText({ value: new Prisma.Decimal('0'), unit: 'kg' })).toBe('0 kg');
    expect(measurementText({ value: 114, unit: 'mmHg' })).toBe('114 mmHg');
    expect(measurementText({ value: '5.4', unit: null })).toBe('5.4');
    expect(measurementText({ systolic: 114, diastolic: 74, unit: 'mmHg' })).toBe('114/74 mmHg');
  });
  it('names the illness with the relative, and never her note', () => {
    expect(familyText({ relative: 'FATHER', conditionText: 'High blood pressure', onsetAgeYears: 52, notes: 'private' })).toBe('father: High blood pressure, from age 52');
    expect(familyText({ relative: 'MATERNAL_GRANDMOTHER', conditionText: 'Diabetes', onsetAgeYears: null })).toBe('maternal grandmother: Diabetes');
    expect(familyText({ relative: 'AUNT', relativeDetail: 'Mother’s sister', conditionText: 'PCOS' })).toBe('Mother’s sister: PCOS');
  });
});
