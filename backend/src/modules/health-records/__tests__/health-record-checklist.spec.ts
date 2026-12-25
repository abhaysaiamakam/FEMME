import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DATE_REGISTRY } from '../date-registry.js';
import { HEALTH_RECORD_TABLES } from '../health-record-registry.js';

/**
 * What every health-record table must have (M10.1 stage A), so that a new table cannot be added with one of them missing.
 * Revision triggers, writers, scopes, correction policy and quantities are checked in `health-record-registry.spec.ts`;
 * this adds the rest. Each exception names its reason and must still be needed.
 */
const ROOT = join(import.meta.dirname, '../../../..');
const SCHEMA = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
const SQL = readdirSync(join(ROOT, 'prisma/migrations'))
  .filter((name) => /^\d/.test(name))
  .sort()
  .map((name) => readFileSync(join(ROOT, 'prisma/migrations', name, 'migration.sql'), 'utf8'))
  .join('\n');
const IDEMPOTENCY = readFileSync(join(ROOT, 'src/modules/idempotency/idempotency.service.ts'), 'utf8');

const model = (table: string) => SCHEMA.match(new RegExp(`^model ${table} \\{([\\s\\S]*?)^\\}`, 'm'))![1];
/** The newest definition of a list function: a later migration replaces an earlier one. */
const listed = (name: string) => [...SQL.matchAll(new RegExp(`FUNCTION "${name}"\\(\\) RETURNS text\\[\\] AS \\$\\$([\\s\\S]*?)\\$\\$`, 'g'))].at(-1)![1];

const NOT_A_FINDINGS_INPUT: Record<string, string> = {
  CyclePrediction: 'a system estimate: an output of analysis, never its input',
  JournalEntry: 'her private journal is excluded from findings by the approved M10.1 plan',
  PainDetailMedicine: 'no analysis may total whether a medicine helped (M10.6/M10.7 plan D5)',
  SkinHairDetail: 'where on her body is not counted or analysed (M10.4)',
  TryingPeriod: 'no analysis reads conception records (M7.5, R1)',
  PregnancyPhoto: 'no analysis reads her photographs (M12.2)',
  Appointment: 'no analysis reads her appointments (H3)',
  MovementSession: 'no analysis reads her baby-movement counts: a count is never judged (H3)',
  Contraction: 'no analysis reads her contractions; the timer shows them only (H3)',
  PlanItem: 'no analysis reads her checklist or birth plan (H3)',
  AppointmentNote: 'no analysis reads her notes about her visits (H4)',
  FeedingEntry: 'no analysis reads her feeding log: a feed is never judged enough or not (H3 stage C)',
  PregnancyBodyChange: 'no analysis reads her notes on how her body is changing (M12.2)',
  PregnancyMilestone: 'no analysis reads her own pregnancy milestones (M12.2)',
  PregnancyDating: 'no analysis reads a dating basis; the week is worked out on request from it (M12.2)',
  LifeStageEntry: 'no analysis reads her stage; nothing is inferred from or into it (M12.1)',
  PregnancyTest: 'no analysis reads conception records (M7.5, R2)',
  AttemptDay: 'no calculation or analysis reads the attempts log (M7.5, R7)',
  PmddDay: 'no analysis reads it: the monthly summary is worked out on request and never stored (M10.8, E6)',
  BleedingDay: 'no analysis may read daily bleeding until a later decision (M7.4 plan, section 12)',
  MigraineEpisodeMedicine: 'no analysis may total whether a medicine helped (M10.3 plan D7)',
};
const NO_IDEMPOTENT_CREATE: Record<string, string> = {
  CyclePrediction: 'written by the system, not created by a request',
  LaboratoryResult: 'created only by confirming a document observation, which is itself single-use',
  HealthProfile: 'one row per woman, written by PUT',
  ReproductiveHistory: 'one row per woman, written by PUT',
  LifestyleProfile: 'one row per woman, written by PUT',
  ProfileSectionAssertion: 'one statement per section, written by PUT',
  PeriodsStoppedStatement: 'one row per woman, written by PUT',
  NoHormonalMedicinesStatement: 'one row per woman, written by PUT',
};

describe('every health-record table (M10.1 checklist)', () => {
  const tables = HEALTH_RECORD_TABLES.map((entry) => entry.table);

  it('belongs to one account and is deleted with it', () => {
    for (const table of tables) {
      expect(model(table), table).toMatch(/user\s+User\??\s+@relation\([^)]*fields: \[userId\][^)]*onDelete: Cascade/);
    }
  });

  it('records provenance and has the database guard for it', () => {
    for (const table of tables) {
      for (const column of ['source', 'verification', 'inputChannel']) expect(model(table), `${table}.${column}`).toMatch(new RegExp(`^\\s+${column}\\s`, 'm'));
      expect(SQL, table).toContain(`"${table}_provenance_guard"`);
    }
  });

  it('tells findings when it changes, unless it can never be an input', () => {
    const revisioned = listed('femme_finding_revisioned_tables');
    const other = listed('femme_finding_unrevisioned_tables');
    for (const table of tables) {
      const known = revisioned.includes(`'${table}'`) || other.includes(`'${table}'`);
      expect(known, table).toBe(NOT_A_FINDINGS_INPUT[table] === undefined);
    }
  });

  it('creates idempotently, unless a retry cannot make a second record', () => {
    for (const table of tables) {
      const covered = new RegExp(`^  ${table}: \\(db, id\\)`, 'm').test(IDEMPOTENCY);
      expect(covered, table).toBe(NO_IDEMPOTENT_CREATE[table] === undefined);
    }
  });

  it('says what every one of its dates is', () => {
    for (const table of tables) expect(DATE_REGISTRY, table).toHaveProperty(table);
  });

  it('keeps no exception for a table that no longer exists', () => {
    for (const table of [...Object.keys(NOT_A_FINDINGS_INPUT), ...Object.keys(NO_IDEMPOTENT_CREATE)]) expect(tables).toContain(table);
  });
});
