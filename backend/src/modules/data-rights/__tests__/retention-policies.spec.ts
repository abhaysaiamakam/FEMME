import { describe, expect, it } from 'vitest';

import { DATA_RIGHTS_REGISTRY, NOT_COLLECTED_YET } from '../data-rights.registry.js';
import { LEGAL_BASIS, RETENTION_POLICIES, policy } from '../retention/retention.policies.js';
import { RetentionService } from '../retention/retention.service.js';

const DAY = 86_400_000;

describe('retention policies (M2.7 stage E; DAT-030, DAT-031)', () => {
  it('gives every table a policy, and names no table that does not exist', () => {
    const named = new Set(RETENTION_POLICIES.flatMap((value) => value.tables));
    expect([...named].sort()).toEqual(Object.keys(DATA_RIGHTS_REGISTRY).sort());
  });

  it('has a purge for exactly the policies with a period', () => {
    const service = new RetentionService(null as never, null as never);
    expect(service.purging().sort()).toEqual(RETENTION_POLICIES.filter((value) => value.keepFor !== null).map((value) => value.id).sort());
  });

  it('holds the periods the owner approved, labelled as not legally reviewed', () => {
    expect(LEGAL_BASIS).toBe('PLACEHOLDER_NOT_LEGALLY_REVIEWED');
    const days = Object.fromEntries(RETENTION_POLICIES.map((value) => [value.id, value.keepFor === null ? null : value.keepFor / DAY]));
    expect(days).toEqual({ R1: null, R2: null, R3: null, R4: 0, R5: 360, R6: 30, R7: 7, R8: 0, R9: 7, R10: 30, R11: 1, R12: 720, R13: 360, R14: 1080, R15: 720, R16: 360, R17: null, R18: null, R21: 360, R22: 90, R23: null, R24: 90, R25: 180, R26: 400, R27: 180, R28: 90, R29: 400, R30: 30, R31: null });
    // notification history became collected with M8.1 (owner-approved 12 months, D7)
    expect(policy('R21').category).toBe('NOTIFICATION_HISTORY');
    expect(policy('R12').category).toBe('AUDIT_LOGS');
  });

  it('never purges health records or documents, and every retention category has a policy', () => {
    for (const value of RETENTION_POLICIES) {
      if (value.keepFor === null) continue;
      for (const table of value.tables) expect(['MEDICAL_RECORDS', 'MEDICAL_DOCUMENTS'], `${value.id} ${table}`).not.toContain(DATA_RIGHTS_REGISTRY[table].retention);
    }
    const covered = new Set(RETENTION_POLICIES.map((value) => value.category));
    for (const category of new Set(Object.values(DATA_RIGHTS_REGISTRY).map((entry) => entry.retention))) expect(covered, category).toContain(category);
    expect(NOT_COLLECTED_YET).toHaveLength(4);
  });
});
