import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const FOLDER = join(process.cwd(), 'src/modules/medication-reminders');
const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return path.endsWith('.ts') ? [path] : [];
  });

/** MED-035: the reminder service has no write path to a schedule, nor to a medication. */
describe('reminders never change a schedule or a medication (M8.2, MED-035)', () => {
  const code = sources(FOLDER).map((file) => readFileSync(file, 'utf8')).join('\n');
  const WRITES = /\.(medication|medicationSchedule)\.(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\b/;
  const SQL_WRITES = /(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+"Medication(Schedule)?"(?!Reminder)/i;
  const NESTED = /\b(medication|schedule|schedules)\s*:\s*\{\s*(create|connectOrCreate|update|upsert|delete|updateMany|deleteMany)\b/;

  it('has no such write, direct, raw or nested', () => {
    expect(code).not.toMatch(WRITES);
    expect(code).not.toMatch(SQL_WRITES);
    expect(code).not.toMatch(NESTED);
  });

  it('uses only the dose log service from medications, which itself writes no schedule', () => {
    const imported = [...new Set([...code.matchAll(/from '\.\.\/medications\/([^']+)'/g)].map((match) => match[1]))].sort();
    expect(imported).toEqual(['medication-doses.service.js', 'medications.module.js']);
    // the module is imported for the dose log service; no other provider of it is named
    expect(code).not.toMatch(/MedicationSchedulesService|MedicationsService\b|MedicationReactionsService/);
    const doses = readFileSync(join(process.cwd(), 'src/modules/medications/medication-doses.service.ts'), 'utf8');
    expect(doses).not.toMatch(WRITES);
    expect(doses).not.toMatch(SQL_WRITES);
  });

  it('would find one if there were', () => {
    expect('tx.medicationSchedule.update({})').toMatch(WRITES);
    expect('UPDATE "MedicationSchedule" SET x').toMatch(SQL_WRITES);
    expect('data: { schedule: { update: {} } }').toMatch(NESTED);
  });

  it('is also true of the database rules the migration adds', () => {
    const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261209040000_medication_reminders/migration.sql'), 'utf8');
    expect(sql).not.toMatch(SQL_WRITES);
  });
});
