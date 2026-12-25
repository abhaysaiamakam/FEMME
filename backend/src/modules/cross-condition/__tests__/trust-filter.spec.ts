import { describe, expect, it } from 'vitest';

import type { PermissionScope } from '../../access-control/constants/permission-scopes.js';
import { exclusionFor } from '../trust-filter.js';

const NONE = new Set<PermissionScope>();
const WITH_REPRODUCTIVE = new Set<PermissionScope>(['REPRODUCTIVE_HEALTH']);
const row = (extra: Record<string, unknown> = {}) => ({ id: 'r1', source: 'USER_ENTERED', verification: 'UNVERIFIED', ...extra }) as never;

describe('trust filter (plan D6)', () => {
  it('keeps what she entered, a clinician entered, a device sent or the system made, with its label', () => {
    for (const source of ['USER_ENTERED', 'CLINICIAN_ENTERED', 'DEVICE_IMPORTED', 'SYSTEM_GENERATED']) {
      for (const verification of ['UNVERIFIED', 'USER_CONFIRMED', 'CLINICIAN_CONFIRMED']) {
        expect(exclusionFor('SymptomEntry', row({ source, verification }), NONE), `${source} ${verification}`).toBeNull();
      }
    }
  });

  it('leaves out a rejected record, whoever entered it', () => {
    for (const source of ['USER_ENTERED', 'CLINICIAN_ENTERED', 'AI_EXTRACTED']) {
      expect(exclusionFor('Measurement', row({ source, verification: 'REJECTED' }), NONE)).toBe('REJECTED');
    }
  });

  it('leaves out an extracted value she has not confirmed, and keeps it once she or a clinician has', () => {
    expect(exclusionFor('LaboratoryResult', row({ source: 'AI_EXTRACTED', verification: 'UNVERIFIED' }), NONE)).toBe('UNCONFIRMED_EXTRACTION');
    expect(exclusionFor('LaboratoryResult', row({ source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED' }), NONE)).toBeNull();
    expect(exclusionFor('LaboratoryResult', row({ source: 'AI_EXTRACTED', verification: 'CLINICIAN_CONFIRMED' }), NONE)).toBeNull();
  });

  it('leaves out a refuted allergy, only for allergies', () => {
    expect(exclusionFor('Allergy', row({ assessment: 'REFUTED' }), NONE)).toBe('REFUTED');
    expect(exclusionFor('Allergy', row({ assessment: 'CONFIRMED' }), NONE)).toBeNull();
    expect(exclusionFor('Allergy', row({ assessment: null }), NONE)).toBeNull();
    expect(exclusionFor('SymptomEntry', row({ assessment: 'REFUTED' }), NONE)).toBeNull();
  });

  it('leaves out lifestyle events, and reproductive-category events unless that scope was granted', () => {
    expect(exclusionFor('HealthEvent', row({ type: 'LIFESTYLE', category: null }), WITH_REPRODUCTIVE)).toBe('LIFESTYLE_POLICY');
    expect(exclusionFor('HealthEvent', row({ type: 'SYMPTOM', category: 'FERTILITY' }), NONE)).toBe('SCOPE_DENIED');
    expect(exclusionFor('HealthEvent', row({ type: 'SYMPTOM', category: 'FERTILITY' }), WITH_REPRODUCTIVE)).toBeNull();
    expect(exclusionFor('HealthEvent', row({ type: 'SYMPTOM', category: null }), NONE)).toBeNull();
    expect(exclusionFor('SymptomEntry', row({ type: 'LIFESTYLE', category: 'FERTILITY' }), NONE)).toBeNull();
  });

  it('gives one reason, the first that applies', () => {
    expect(exclusionFor('HealthEvent', row({ verification: 'REJECTED', type: 'LIFESTYLE' }), NONE)).toBe('REJECTED');
  });
});
