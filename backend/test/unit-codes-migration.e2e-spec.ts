import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';
import { resolveUnit } from '../src/modules/units/unit-conversion.js';
import { UNITS } from '../src/modules/units/unit-registry.js';

const MIGRATION = '20261207100000_unit_codes';

const KIND_OF_TYPE: Record<string, string> = {
  WEIGHT: 'MASS',
  HEIGHT: 'LENGTH',
  BODY_TEMPERATURE: 'TEMPERATURE',
  BLOOD_GLUCOSE: 'GLUCOSE_CONCENTRATION',
  HEART_RATE: 'RATE_PER_MINUTE',
};

const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Every spelling the registry knows, in several shapes, plus text it must not guess at. */
function corpus(): string[] {
  const texts = new Set<string>();
  // the migration predates registry version 2, so its corpus is the version 1 units
  for (const unit of UNITS.filter((item) => item.since === 1)) {
    for (const spelling of [unit.code, ...unit.aliases, ...unit.scopedAliases]) {
      texts.add(spelling);
      texts.add(spelling.toUpperCase());
      texts.add(` ${spelling}  `);
      texts.add(spelling.replace(/ /g, '  '));
    }
  }
  for (const junk of ['', ' ', 'widgets', 'c', 'f', 'u', 'l', 'G', 'M', '°', 'kg/m2', 'mg/L', 'g/dL', 'µg', 'μg', 'ℓ', 'ＫＧ', 'mmol / L', 'x'.repeat(65), 'kg ', '％']) {
    texts.add(junk);
  }
  return [...texts];
}

/**
 * M2.3 stage B migration 1 through the real `prisma migrate deploy` on a scratch database: every existing unit text
 * is read exactly as the registry reads it (TypeScript is the oracle), the text is never changed, no revision or
 * timestamp moves, the consistency checks hold, and rollback restores the previous shape and re-applies to the same result.
 */
describe('Unit codes migration (e2e)', () => {
  let db: ScratchDatabase;
  const texts = corpus();

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;

  const insertMeasurement = (id: string, type: string, unit: string) =>
    `INSERT INTO "Measurement" ("id","userId","type","value","unit","measuredAt","updatedAt","source","verification","inputChannel")
       VALUES (${literal(id)},'u1','${type}',60,${literal(unit)},'2020-01-01 00:00:00','2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','FORM');`;
  const insertLab = (id: string, unit: string | null) =>
    `INSERT INTO "LaboratoryResult" ("id","userId","testName","value","unit","updatedAt","source","verification","inputChannel")
       VALUES (${literal(id)},'u1','Test',1,${unit === null ? 'NULL' : literal(unit)},'2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','FORM');`;

  const seed = async () => {
    const statements = [`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());`];
    texts.forEach((text, index) => {
      statements.push(insertLab(`l${index}`, text));
      statements.push(insertMeasurement(`o${index}`, 'OTHER', text.slice(0, 32)));
      for (const type of Object.keys(KIND_OF_TYPE)) statements.push(insertMeasurement(`${type}-${index}`, type, text.slice(0, 32)));
    });
    statements.push(insertLab('lnull', null));
    await db.exec(statements.join('\n'));
  };

  const expected = (text: string, kind?: string) => {
    const { status, unit } = resolveUnit(text, kind === undefined ? {} : { kind });
    return { unitCode: unit ? unit.code : null, unitMapping: status };
  };

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m23b_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('Measurement', 'unitCode')).toBe(false);
    await seed();
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('reads every legacy laboratory unit exactly as the registry does, and keeps the text', async () => {
    const rows = await db.query<{ id: string; unit: string | null; unitCode: string | null; unitMapping: string | null }>(
      `SELECT "id","unit","unitCode","unitMapping"::text AS "unitMapping" FROM "LaboratoryResult"`,
    );
    expect(rows).toHaveLength(texts.length + 1);
    for (const row of rows) {
      if (row.id === 'lnull') {
        expect(row).toMatchObject({ unit: null, unitCode: null, unitMapping: null });
        continue;
      }
      const text = texts[Number(row.id.slice(1))];
      expect(row.unit).toBe(text);
      expect({ unitCode: row.unitCode, unitMapping: row.unitMapping }, `laboratory unit ${JSON.stringify(text)}`).toEqual(expected(text));
    }
  });

  it('reads every legacy measurement unit inside the kind of its type (OTHER has none), and keeps the text', async () => {
    const rows = await db.query<{ id: string; type: string; unit: string; unitCode: string | null; unitMapping: string | null }>(
      `SELECT "id","type"::text AS type,"unit","unitCode","unitMapping"::text AS "unitMapping" FROM "Measurement"`,
    );
    expect(rows).toHaveLength(texts.length * 6);
    for (const row of rows) {
      const text = texts[Number(row.id.split('-').pop()!.replace(/^o/, ''))];
      expect(row.unit).toBe(text.slice(0, 32));
      expect({ unitCode: row.unitCode, unitMapping: row.unitMapping }, `${row.type} unit ${JSON.stringify(row.unit)}`).toEqual(
        expected(row.unit, KIND_OF_TYPE[row.type]),
      );
    }
  });

  it('is a schema change, not an edit of her record: no revision, no moved timestamp or revision number, triggers restored', async () => {
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await db.query(`SELECT DISTINCT "revision", "updatedAt"::text AS u FROM "Measurement"`)).toEqual([{ revision: 1, u: '2020-01-02 00:00:00' }]);
    expect(await db.query(`SELECT DISTINCT "revision", "updatedAt"::text AS u FROM "LaboratoryResult"`)).toEqual([{ revision: 1, u: '2020-01-02 00:00:00' }]);
    const triggers = await db.query<{ tgname: string; tgenabled: string }>(
      `SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('Measurement_revision_capture', 'LaboratoryResult_revision_capture')`,
    );
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) expect(trigger.tgenabled).toBe('O');
    expect(await db.query(`SELECT 1 FROM "OutboxEvent"`)).toEqual([]);
  });

  it('keeps a code and its mapping status consistent', async () => {
    const check = /unit_mapping_check/;
    // The revision trigger would refuse a bare update first; switch it off for this test only (it is restored below).
    await db.exec(`ALTER TABLE "Measurement" DISABLE TRIGGER "Measurement_revision_capture"; ALTER TABLE "LaboratoryResult" DISABLE TRIGGER "LaboratoryResult_revision_capture";`);
    await expectDbError(db.exec(`UPDATE "Measurement" SET "unitMapping" = 'EXACT', "unitCode" = NULL WHERE "id" = 'o0'`), check);
    await expectDbError(db.exec(`UPDATE "Measurement" SET "unitMapping" = 'UNMAPPED', "unitCode" = 'kg' WHERE "id" = 'o0'`), check);
    await expectDbError(db.exec(`UPDATE "Measurement" SET "unitMapping" = NULL, "unitCode" = 'kg' WHERE "id" = 'o0'`), check);
    await expectDbError(db.exec(`UPDATE "LaboratoryResult" SET "unitMapping" = 'EXACT', "unitCode" = 'kg' WHERE "id" = 'lnull'`), check);
    await expectDbError(db.exec(`UPDATE "LaboratoryResult" SET "unitMapping" = 'UNMAPPED' WHERE "id" = 'lnull'`), check);
    await db.exec(`ALTER TABLE "Measurement" ENABLE TRIGGER "Measurement_revision_capture"; ALTER TABLE "LaboratoryResult" ENABLE TRIGGER "LaboratoryResult_revision_capture";`);
  });

  it('rolls back to the previous shape without touching a unit text, and re-applies to the same result', async () => {
    const before = await db.query(`SELECT "id","unit" FROM "Measurement" UNION ALL SELECT "id","unit" FROM "LaboratoryResult" ORDER BY 1`);
    const coded = await db.query(`SELECT "id","unitCode","unitMapping"::text FROM "Measurement" UNION ALL SELECT "id","unitCode","unitMapping"::text FROM "LaboratoryResult" ORDER BY 1`);

    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('Measurement', 'unitCode')).toBe(false);
    expect(await columnExists('LaboratoryResult', 'unitMapping')).toBe(false);
    expect((await db.query(`SELECT 1 FROM pg_type WHERE typname = 'UnitMapping'`)).length).toBe(0);
    expect(await db.query(`SELECT "id","unit" FROM "Measurement" UNION ALL SELECT "id","unit" FROM "LaboratoryResult" ORDER BY 1`)).toEqual(before);

    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await db.query(`SELECT "id","unitCode","unitMapping"::text FROM "Measurement" UNION ALL SELECT "id","unitCode","unitMapping"::text FROM "LaboratoryResult" ORDER BY 1`)).toEqual(coded);
  }, 240_000);
});
