import { describe, expect, it } from 'vitest';

import { ACCESS_PURPOSES } from '../../access-control/constants/access-purposes.js';
import {
  CONSENT_PURPOSES,
  CONSENT_PURPOSE_LIST,
  LEGACY_CONSENT_PURPOSE_KEY,
  LEGACY_PURPOSE_PREFIX,
  LEGACY_SHARE_PURPOSE_KEY,
  findConsentPurpose,
  isConsentPurposeKey,
} from '../consent-purposes.js';

describe('consent-purpose registry (M1.3)', () => {
  it('has unique keys and unique (type, key) pairs', () => {
    const keys = CONSENT_PURPOSE_LIST.map((purpose) => purpose.key);
    expect(new Set(keys).size).toBe(keys.length);

    const pairs = CONSENT_PURPOSE_LIST.map((purpose) => `${purpose.consentType}/${purpose.key}`);
    expect(new Set(pairs).size).toBe(pairs.length);

    for (const [name, purpose] of Object.entries(CONSENT_PURPOSES)) {
      expect(purpose.key).toBe(name);
    }
  });

  it('represents the current access purposes exactly, as CURRENT', () => {
    const current = CONSENT_PURPOSE_LIST.filter((purpose) => purpose.lifecycle === 'CURRENT');

    expect(current.map((purpose) => purpose.key).sort()).toEqual(Object.keys(ACCESS_PURPOSES).sort());

    for (const access of Object.values(ACCESS_PURPOSES)) {
      const purpose = findConsentPurpose(access.consentType, access.consentPurposeKey);
      expect(purpose?.lifecycle).toBe('CURRENT');
      expect(access.requiresOwnerConsent).toBe(purpose?.gatesAccess);
    }
  });

  it('keeps the planned wearable and device-usage purposes PLANNED (behaviour became CURRENT with M17.1)', () => {
    const planned = CONSENT_PURPOSE_LIST.filter((purpose) => purpose.lifecycle === 'PLANNED');

    expect(planned.map((purpose) => purpose.key).sort()).toEqual([
      'DEVICE_USAGE_DATA',
      'WEARABLE_DATA',
    ]);

    for (const purpose of planned) {
      expect(purpose.features.every((feature) => feature.status === 'NOT_YET_BUILT')).toBe(true);
    }
  });

  it('describes accurately what each purpose gates', () => {
    for (const purpose of CONSENT_PURPOSE_LIST) {
      expect(purpose.title.length).toBeGreaterThan(3);
      expect(purpose.description.length).toBeGreaterThan(10);

      if (purpose.gatesAccess) {
        expect(purpose.features.length).toBeGreaterThan(0);
      } else {
        // Non-gating purposes say so instead of listing features they would block.
        expect(purpose.features).toEqual([]);
        expect(purpose.accessNote?.length).toBeGreaterThan(10);
      }

      for (const requirement of purpose.requirements) {
        expect(requirement).toMatch(/^[A-Z]{2,4}-\d{3}$/);
      }
    }
  });

  it('reserves the LEGACY_ prefix: no registered or access purpose can match a legacy key', () => {
    for (const purpose of CONSENT_PURPOSE_LIST) {
      expect(purpose.key.startsWith(LEGACY_PURPOSE_PREFIX)).toBe(false);
    }

    for (const key of [LEGACY_CONSENT_PURPOSE_KEY, LEGACY_SHARE_PURPOSE_KEY]) {
      expect(key.startsWith(LEGACY_PURPOSE_PREFIX)).toBe(true);
      expect(isConsentPurposeKey(key)).toBe(false);
      expect(Object.keys(ACCESS_PURPOSES)).not.toContain(key);
    }
  });
});
