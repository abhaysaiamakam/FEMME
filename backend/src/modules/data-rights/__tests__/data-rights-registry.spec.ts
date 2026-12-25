import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { Prisma } from '../../../generated/prisma/client.js';
import { TABLE_REGISTRY } from '../../health-records/health-record-registry.js';
import { renderDataInventory } from '../data-inventory.js';
import { DATA_RIGHTS_REGISTRY, NOT_COLLECTED_YET } from '../data-rights.registry.js';

/** M2.7 stage A: every table is classified; the inventory is what the registry says. The database side is e2e. */
const INVENTORY = join(import.meta.dirname, '../../../../../docs/governance/DATA-INVENTORY.md');

describe('data-rights registry (M2.7)', () => {
  it('classifies every table, and no table that does not exist', () => {
    expect(Object.keys(DATA_RIGHTS_REGISTRY).sort()).toEqual(Object.values(Prisma.ModelName).sort());
  });

  it('puts everything that is health information about her into her export and her erasure', () => {
    const hers = Object.entries(TABLE_REGISTRY).filter(([, entry]) =>
      ['HEALTH_RECORD', 'DERIVED_FINDING', 'REVISION_HISTORY', 'LEGACY_UNREVIEWED', 'OWNER_CONTEXT', 'EXTRACTION_EVIDENCE', 'PROFILE'].includes(entry.role));
    expect(hers.length).toBeGreaterThan(30);
    for (const [table] of hers) {
      expect(DATA_RIGHTS_REGISTRY[table], table).toMatchObject({ export: 'INCLUDED', erasure: 'CASCADE' });
    }
  });

  it('never exports credentials, tokens or sessions', () => {
    for (const table of ['AuthSession', 'EmailVerificationToken', 'PasswordResetToken', 'MfaTotpFactor', 'MfaRecoveryCode', 'MfaLoginChallenge', 'StaffSession', 'StaffInvitation']) {
      expect(DATA_RIGHTS_REGISTRY[table].export, table).not.toBe('INCLUDED');
    }
  });

  it('gives a reason for every table left out of the export', () => {
    for (const [table, entry] of Object.entries(DATA_RIGHTS_REGISTRY)) {
      if (entry.export !== 'INCLUDED') expect(entry.export.excluded.length, table).toBeGreaterThan(5);
    }
  });

  it('names every DAT-031 category, collected or not', () => {
    const used = new Set(Object.values(DATA_RIGHTS_REGISTRY).map((entry) => entry.retention));
    for (const category of ['MEDICAL_RECORDS', 'MEDICAL_DOCUMENTS', 'AUDIT_LOGS', 'TEMPORARY_PROCESSING', 'NOTIFICATION_HISTORY'] as const) expect(used).toContain(category);
    expect([...NOT_COLLECTED_YET]).toEqual(['VOICE_RECORDINGS', 'TRANSCRIPTS', 'AI_CONVERSATIONS', 'BEHAVIOURAL_TELEMETRY']);
  });

  it('the data inventory is the one generated from the registry', () => {
    if (process.env.WRITE_DATA_INVENTORY === '1') writeFileSync(INVENTORY, renderDataInventory());
    expect(existsSync(INVENTORY), 'run with WRITE_DATA_INVENTORY=1').toBe(true);
    expect(readFileSync(INVENTORY, 'utf8')).toBe(renderDataInventory());
  });
});
