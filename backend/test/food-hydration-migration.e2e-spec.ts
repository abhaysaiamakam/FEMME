import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207170000_food_hydration';

/** M10.1 stage C migration on a scratch database: two new tables, the rules held by the database, guarded rollback. */
describe('Food and hydration migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const tables = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name IN ('FoodEntry','HydrationEntry') ORDER BY 1`)).map((row) => row.t);
  const listed = async () => (await db.query<{ t: string[] }>(`SELECT "femme_finding_revisioned_tables"() AS t`))[0].t;
  const insert = (table: string, id: string, columns: string, values: string) =>
    db.exec(`INSERT INTO "${table}" ("id","userId","updatedAt","source","verification","inputChannel",${columns}) VALUES ('${id}','u1',NOW(),${provenance},${values})`);
  const food = (id: string, columns: string, values: string) => insert('FoodEntry', id, columns, values);
  const drink = (id: string, columns: string, values: string) => insert('HydrationEntry', id, columns, values);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m101c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await tables()).toEqual([]);
    expect(await listed()).toContain('SleepEntry');
    expect(await listed()).not.toContain('FoodEntry');
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW())`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('holds the record rules in the database itself', async () => {
    expect(await listed()).toEqual(expect.arrayContaining(['SleepEntry', 'ActivityEntry', 'FoodEntry', 'HydrationEntry']));

    const meal = `'LUNCH','Rice','2026-01-01'`;
    await food('ok', '"mealType","description","occurredAt"', meal);
    await expectDbError(food('a', '"mealType","description"', `'LUNCH','Rice'`), /FoodEntry_occurred_required/);
    await expectDbError(food('b', '"mealType","description","occurredAt"', `'LUNCH','  ','2026-01-01'`), /FoodEntry_description_length/);
    await expectDbError(food('c', '"mealType","description","occurredAt","categories"', `${meal},ARRAY['GRAINS']`), /FoodEntry_categories_check/);
    await expectDbError(food('d', '"mealType","description","occurredAt","categoriesVersion"', `${meal},1`), /FoodEntry_categories_check/);
    await expectDbError(db.exec(`UPDATE "FoodEntry" SET "description"='x' WHERE "id"='ok'`), /revision|context/i);

    const columns = '"amount","unit","unitCode","unitMapping","occurredAt"';
    await drink('ok', columns, `250,'mL','mL','EXACT','2026-01-01'`);
    await expectDbError(drink('e', columns, `0,'mL','mL','EXACT','2026-01-01'`), /HydrationEntry_amount_range/);
    await expectDbError(drink('f', columns, `250,'cup','cup','UNMAPPED','2026-01-01'`), /HydrationEntry_unit_known/);
    await expectDbError(drink('g', `${columns},"drink"`, `250,'mL','mL','EXACT','2026-01-01','Tea'`), /HydrationEntry_term_mapping_check/);
    await expectDbError(drink('h', `${columns},"termMapping"`, `250,'mL','mL','EXACT','2026-01-01','UNMAPPED'`), /HydrationEntry_term_mapping_check/);
    await expectDbError(drink('i', `${columns},"drink","termMapping"`, `250,'mL','mL','EXACT','2026-01-01','Tea','MAPPED'`), /HydrationEntry_term_mapping_check/);
  });

  it('refuses rollback while an entry exists, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await tables()).toEqual(['FoodEntry', 'HydrationEntry']);
    await db.exec(`DELETE FROM "User" WHERE "id"='u1'`);
    await rollbackThrough(db, MIGRATION);
    expect(await tables()).toEqual([]);
    expect(await listed()).not.toContain('HydrationEntry');
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await tables()).toEqual(['FoodEntry', 'HydrationEntry']);
  }, 240_000);
});
