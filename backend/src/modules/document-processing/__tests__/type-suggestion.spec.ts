import { describe, expect, it } from 'vitest';

import { readTypeSuggestion } from '../type-suggestion.js';

const good = { type: 'LAB_REPORT', level: 'WEAK', rulesVersion: 'document-type-rules/1' };

describe('readTypeSuggestion (M5.2)', () => {
  it('takes a whole suggestion, and only its three parts', () => {
    expect(readTypeSuggestion({ ...good, type: 'MEDICAL_CERTIFICATE', extra: 'ignored' })).toEqual({ ...good, type: 'MEDICAL_CERTIFICATE' });
  });

  it.each([
    ['nothing', null],
    ['absent', undefined],
    ['text', 'LAB_REPORT'],
    ['an unknown type', { ...good, type: 'SECRET' }],
    ['OTHER', { ...good, type: 'OTHER' }],
    ['a percentage', { ...good, level: 0.9 }],
    ['an unknown level', { ...good, level: 'CERTAIN' }],
    ['no rules version', { ...good, rulesVersion: undefined }],
    ['a long rules version', { ...good, rulesVersion: 'x'.repeat(65) }],
    ['free text as the version', { ...good, rulesVersion: 'patient has x' }],
  ])('ignores %s', (_case, value) => {
    expect(readTypeSuggestion(value)).toBeNull();
  });
});
