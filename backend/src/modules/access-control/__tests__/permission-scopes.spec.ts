
import { describe, expect, it } from 'vitest';

import {
  PERMISSION_SCOPES,
  PERMISSION_SCOPE_VALUES,
  arePermissionScopes,
  getPermissionScopeDescription,
  isPermissionScope,
} from '../constants/permission-scopes.js';

describe('Permission scope registry', () => {
  it('defines all initial FEMME health-data scopes', () => {
    expect(PERMISSION_SCOPE_VALUES).toEqual([
      'PROFILE',
      'REPRODUCTIVE_HEALTH',
      'CONDITIONS',
      'SYMPTOMS',
      'MEDICATIONS',
'MEASUREMENTS',
'LAB_RESULTS',
      'MEDICAL_DOCUMENTS',
      'PREGNANCY',
      'HEALTH_TIMELINE',
      'INTELLIGENCE_INSIGHTS',
      'ALLERGIES',
      'FAMILY_HISTORY',
      'LIFESTYLE',
      'WELLBEING',
    ]);
  });

  it('recognizes valid permission scopes', () => {
    expect(isPermissionScope('PROFILE')).toBe(true);
    expect(isPermissionScope('MEDICAL_DOCUMENTS')).toBe(true);
    expect(isPermissionScope('MEASUREMENTS')).toBe(true);
  });

  it('rejects invalid and non-string scopes', () => {
    expect(isPermissionScope('ADMIN')).toBe(false);
    expect(isPermissionScope('profile')).toBe(false);
    expect(isPermissionScope('')).toBe(false);
    expect(isPermissionScope(null)).toBe(false);
    expect(isPermissionScope(123)).toBe(false);
  });

  it('accepts non-empty arrays of unique valid scopes', () => {
    expect(
      arePermissionScopes(['PROFILE', 'SYMPTOMS']),
    ).toBe(true);
  });

  it('rejects empty scope arrays', () => {
    expect(arePermissionScopes([])).toBe(false);
  });

  it('rejects duplicate scopes', () => {
    expect(
      arePermissionScopes(['PROFILE', 'PROFILE']),
    ).toBe(false);
  });

  it('rejects arrays containing unknown scopes', () => {
    expect(
      arePermissionScopes(['PROFILE', 'ADMIN']),
    ).toBe(false);
  });

  it('rejects non-array inputs', () => {
    expect(arePermissionScopes('PROFILE')).toBe(false);
    expect(arePermissionScopes(null)).toBe(false);
  });

  it('provides descriptions for registered scopes', () => {
    expect(
      getPermissionScopeDescription('REPRODUCTIVE_HEALTH'),
    ).toBe(PERMISSION_SCOPES.REPRODUCTIVE_HEALTH.description);
  });
});

