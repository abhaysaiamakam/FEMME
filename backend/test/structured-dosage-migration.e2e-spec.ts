import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';
import { readLegacyDose } from '../src/modules/medications/dose-coding.js';
import { UNITS } from '../src/modules/units/unit-registry.js';
import { VOCABULARY_BY_KEY, matchWholeText } from '../src/modules/vocabularies/vocabulary-registry.js';

const MIGRATION = '20261207120000_structured_dosage';
const literal = (text: string | null) => (text === null ? 'NULL' : `'${text.replace(/'/g, "''")}'`);

function unitTexts(): string[] {
  const texts = new Set<string>();
  // the migration predates registry version 2, so its corpus is the version 1 units
  for (const unit of UNITS.filter((item) => item.since === 1)) {
    for (const spelling of [unit.code, ...unit.aliases, ...unit.scopedAliases]) {
      texts.add(spelling);
      texts.add(spelling.toUpperCase());
      texts.add(` ${spelling} `);
    }
  }
  for (const junk of ['', 'furlongs', 'c', 'l', 'G', 'tablet(s)', 'x'.repeat(65), 'ｍｇ', 'mg ', '％']) texts.add(junk);
  return [...texts];
}

const AMOUNTS = ['1', '0.5', '2.50', '500', '12345678', '0.000001', '1.123456', '', ' 5', '5 ', '0', '0.0', '-5', '1e3', '1,5', '2 tablets', 'half', '123456789', '1.1234567', '５'];

function routeTexts(): string[] {
  const texts = new Set<string>(['', 'by mouth tonight', 'under the tongue', 'Other ', '%']);
  for (const term of VOCABULARY_BY_KEY.get('route')!.terms) {
    for (const spelling of [term.display, ...(term.synonyms ?? [])]) {
      texts.add(spelling);
      texts.add(spelling.toUpperCase());
      texts.add(`  ${spelling}   `);
    }
  }
  return [...texts];
}

/**
 * M2.3 stage D migration 3 through the real `prisma migrate deploy` on a scratch database with legacy rows: every legacy
 * dose is read exactly as the code reads it (`readLegacyDose`), a dose that cannot be read keeps its text as UNMAPPED, a route
 * equal to a term gets its code, nothing is rewritten, no revision or timestamp moves, and rollback restores the shape.
 */
describe('Structured dosage migration (e2e)', () => {
  let db: ScratchDatabase;
  const units = unitTexts();
  const routes = routeTexts();
  const cases: Array<{ id: string; dosage: string | null; unit: string | null }> = [];

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;
  const insert = (id: string, dosage: string | null, unit: string | null, route: string | null) =>
    `INSERT INTO "Medication" ("id","userId","name","dosage","dosageUnit","route","updatedAt","source","verification","inputChannel")
       VALUES (${literal(id)},'u1','Drug',${literal(dosage)},${literal(unit)},${literal(route)},'2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','FORM');`;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m23d_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('Medication', 'doseAmount')).toBe(false);

    const statements = [`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());`];
    let n = 0;
    for (const unit of units) {
      const dosage = AMOUNTS[n % AMOUNTS.length];
      cases.push({ id: `m${n}`, dosage, unit });
      statements.push(insert(`m${n}`, dosage, unit, null));
      n += 1;
    }
    for (const amount of AMOUNTS) {
      cases.push({ id: `m${n}`, dosage: amount, unit: 'mg' });
      statements.push(insert(`m${n}`, amount, 'mg', null));
      n += 1;
    }
    for (const [dosage, unit] of [[null, null], ['5', null], [null, 'mg']] as const) {
      cases.push({ id: `m${n}`, dosage, unit });
      statements.push(insert(`m${n}`, dosage, unit, null));
      n += 1;
    }
    routes.forEach((route, index) => statements.push(insert(`r${index}`, null, null, route)));
    statements.push(`INSERT INTO "MedicationDoseLog" ("id","userId","medicationId","status","takenAt","source","verification","inputChannel")
      VALUES ('d1','u1','m0','TAKEN','2020-01-01 08:00:00','USER_ENTERED','UNVERIFIED','FORM');`);
    await db.exec(statements.join('\n'));

    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('reads every legacy dose exactly as the code does, keeps every text, and flags what it cannot read', async () => {
    const rows = await db.query<{ id: string; dosage: string | null; dosageUnit: string | null; doseAmount: string | null; doseUnitCode: string | null; doseMapping: string | null }>(
      `SELECT "id","dosage","dosageUnit","doseAmount"::text AS "doseAmount","doseUnitCode","doseMapping"::text AS "doseMapping" FROM "Medication" WHERE "id" LIKE 'm%'`,
    );
    expect(rows).toHaveLength(cases.length);
    let structured = 0;
    let unmapped = 0;
    for (const row of rows) {
      const wanted = cases.find((item) => item.id === row.id)!;
      expect({ dosage: row.dosage, dosageUnit: row.dosageUnit }, row.id).toEqual({ dosage: wanted.dosage, dosageUnit: wanted.unit });
      const read = readLegacyDose(wanted.dosage, wanted.unit);
      const label = `${JSON.stringify(wanted.dosage)} ${JSON.stringify(wanted.unit)}`;
      if (read) {
        structured += 1;
        expect(row.doseMapping, label).toBe('STRUCTURED');
        expect(row.doseUnitCode, label).toBe(read.unit.code);
        expect(Number(row.doseAmount), label).toBe(Number(read.amount));
      } else if (wanted.dosage !== null || wanted.unit !== null) {
        unmapped += 1;
        expect(row, label).toMatchObject({ doseMapping: 'UNMAPPED', doseAmount: null, doseUnitCode: null });
      } else {
        expect(row, label).toMatchObject({ doseMapping: null, doseAmount: null, doseUnitCode: null });
      }
    }
    expect(structured).toBeGreaterThan(40);
    expect(unmapped).toBeGreaterThan(20);
  });

  it('gives a route its code only on an exact whole-text match, and leaves the text', async () => {
    const rows = await db.query<{ id: string; route: string; routeCode: string | null; routeVersion: number | null }>(
      `SELECT "id","route","routeCode","routeVersion" FROM "Medication" WHERE "id" LIKE 'r%'`,
    );
    expect(rows).toHaveLength(routes.length);
    let coded = 0;
    for (const row of rows) {
      const text = routes[Number(row.id.slice(1))];
      expect(row.route).toBe(text);
      const term = matchWholeText('route', text);
      if (term) {
        coded += 1;
        expect(row, JSON.stringify(text)).toMatchObject({ routeCode: term.code, routeVersion: 1 });
      } else {
        expect(row, JSON.stringify(text)).toMatchObject({ routeCode: null, routeVersion: null });
      }
    }
    expect(coded).toBeGreaterThan(8);
  });

  it('is a schema change, not an edit of her record: no revision, no moved timestamp or revision number, triggers restored', async () => {
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await db.query(`SELECT DISTINCT "revision", "updatedAt"::text AS u FROM "Medication"`)).toEqual([{ revision: 1, u: '2020-01-02 00:00:00' }]);
    const triggers = await db.query<{ tgenabled: string }>(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'Medication_revision_capture'`);
    expect(triggers.map((item) => item.tgenabled)).toEqual(['O']);
    expect(await db.query(`SELECT 1 FROM "OutboxEvent"`)).toEqual([]);
    expect(await db.query(`SELECT "reportedDoseAmount","reportedDoseUnitCode" FROM "MedicationDoseLog"`)).toEqual([{ reportedDoseAmount: null, reportedDoseUnitCode: null }]);
    expect(await db.query(`SELECT COUNT(*)::int AS n FROM "Medication" WHERE "reasonText" IS NOT NULL OR "formCode" IS NOT NULL`)).toEqual([{ n: 0 }]);
  });

  it('keeps a dose whole, a code with its version, and a reported dose with a taken dose', async () => {
    await db.exec(`ALTER TABLE "Medication" DISABLE TRIGGER "Medication_revision_capture"; ALTER TABLE "MedicationDoseLog" DISABLE TRIGGER "MedicationDoseLog_revision_capture";`);
    const dose = /Medication_dose_check/;
    await expectDbError(db.exec(`UPDATE "Medication" SET "doseMapping" = 'STRUCTURED', "doseAmount" = NULL WHERE "id" = 'm0'`), dose);
    await expectDbError(db.exec(`UPDATE "Medication" SET "doseMapping" = 'STRUCTURED', "doseAmount" = 0, "doseUnitCode" = 'mg' WHERE "id" = 'm0'`), dose);
    await expectDbError(db.exec(`UPDATE "Medication" SET "doseMapping" = NULL, "doseAmount" = 5, "doseUnitCode" = 'mg' WHERE "id" = 'm0'`), dose);
    await expectDbError(db.exec(`UPDATE "Medication" SET "doseMapping" = 'UNMAPPED', "doseAmount" = 5, "doseUnitCode" = 'mg' WHERE "id" = 'm0'`), dose);
    await expectDbError(db.exec(`UPDATE "Medication" SET "routeCode" = 'ORAL' WHERE "id" = 'm0'`), /Medication_route_check/);
    await expectDbError(db.exec(`UPDATE "Medication" SET "formVersion" = 1 WHERE "id" = 'm0'`), /Medication_form_check/);
    const reported = /reported_dose_check/;
    await expectDbError(db.exec(`UPDATE "MedicationDoseLog" SET "reportedDoseAmount" = 5 WHERE "id" = 'd1'`), reported);
    await expectDbError(db.exec(`UPDATE "MedicationDoseLog" SET "reportedDoseAmount" = 0, "reportedDoseUnitCode" = 'mg' WHERE "id" = 'd1'`), reported);
    await expectDbError(db.exec(`UPDATE "MedicationDoseLog" SET "status" = 'SKIPPED', "takenAt" = NULL, "reportedDoseAmount" = 5, "reportedDoseUnitCode" = 'mg' WHERE "id" = 'd1'`), reported);
    await db.exec(`UPDATE "MedicationDoseLog" SET "reportedDoseAmount" = 5, "reportedDoseUnitCode" = 'mg' WHERE "id" = 'd1'`);
    await db.exec(`UPDATE "MedicationDoseLog" SET "reportedDoseAmount" = NULL, "reportedDoseUnitCode" = NULL WHERE "id" = 'd1'`);
    await db.exec(`ALTER TABLE "Medication" ENABLE TRIGGER "Medication_revision_capture"; ALTER TABLE "MedicationDoseLog" ENABLE TRIGGER "MedicationDoseLog_revision_capture";`);
  });

  it('rolls back to the previous shape without touching a legacy text, refuses once something it cannot hold exists, and re-applies to the same result', async () => {
    const texts = `SELECT "id","dosage","dosageUnit","frequency","route" FROM "Medication" ORDER BY 1`;
    const reading = `SELECT "id","doseUnitCode","doseMapping"::text,"routeCode" FROM "Medication" ORDER BY 1`;
    const before = await db.query(texts);
    const coded = await db.query(reading);

    await db.exec(`ALTER TABLE "Medication" DISABLE TRIGGER "Medication_revision_capture"; UPDATE "Medication" SET "reasonText" = 'for my cycles' WHERE "id" = 'm0'; ALTER TABLE "Medication" ENABLE TRIGGER "Medication_revision_capture";`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await columnExists('Medication', 'doseAmount')).toBe(true);
    await db.exec(`ALTER TABLE "Medication" DISABLE TRIGGER "Medication_revision_capture"; UPDATE "Medication" SET "reasonText" = NULL WHERE "id" = 'm0'; ALTER TABLE "Medication" ENABLE TRIGGER "Medication_revision_capture";`);

    await rollbackThrough(db, MIGRATION);
    for (const column of ['doseAmount', 'doseUnitCode', 'doseMapping', 'routeCode', 'routeVersion', 'formCode', 'formVersion', 'reasonText']) {
      expect(await columnExists('Medication', column), column).toBe(false);
    }
    expect(await columnExists('MedicationDoseLog', 'reportedDoseAmount')).toBe(false);
    expect((await db.query(`SELECT 1 FROM pg_type WHERE typname = 'DoseMapping'`)).length).toBe(0);
    expect(await db.query(texts)).toEqual(before);

    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await db.query(reading)).toEqual(coded);
  }, 240_000);
});
