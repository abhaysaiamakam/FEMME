import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';
import { VOCABULARY_BY_KEY, matchWholeText, normaliseTermText } from '../src/modules/vocabularies/vocabulary-registry.js';

const MIGRATION = '20261207110000_term_coding';
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Every spelling the vocabularies know in several shapes, plus text that must not be guessed at. */
function corpus(key: string): string[] {
  const texts = new Set<string>();
  for (const term of VOCABULARY_BY_KEY.get(key)!.terms) {
    for (const spelling of [term.display, ...(term.synonyms ?? [])]) {
      texts.add(spelling);
      texts.add(spelling.toUpperCase());
      texts.add(` ${spelling}  `);
      texts.add(spelling.replace(/ /g, '   '));
      texts.add(`${spelling} today`);
      texts.add(spelling.slice(0, Math.max(2, spelling.length - 1)));
    }
  }
  for (const junk of ['', ' ', 'x'.repeat(201), 'ＰＣＯＳ', 'PCOS​', 'my head hurts', 'Cramps, bad', '%', "O'Brien"]) texts.add(junk);
  return [...texts];
}

/**
 * M2.3 stage C migration 2 through the real `prisma migrate deploy` on a scratch database with legacy rows: every existing
 * name is read exactly as `matchWholeText` reads it (the code is the oracle) and promoted to MAPPED only on an exact match,
 * every other row stays LEGACY_UNCHECKED, the name is unchanged, no revision or timestamp moves, and rollback restores the shape.
 */
describe('Term coding migration (e2e)', () => {
  let db: ScratchDatabase;
  const symptoms = corpus('symptom');
  const conditions = corpus('condition-module');

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;

  const seed = async () => {
    const statements = [`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());`];
    symptoms.forEach((name, index) => statements.push(
      `INSERT INTO "SymptomEntry" ("id","userId","name","startedAt","updatedAt","source","verification","inputChannel") VALUES ('s${index}','u1',${literal(name)},'2020-01-01 00:00:00','2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','FORM');`));
    conditions.forEach((name, index) => statements.push(
      `INSERT INTO "MedicalCondition" ("id","userId","name","status","updatedAt","source","verification","inputChannel") VALUES ('c${index}','u1',${literal(name)},'ACTIVE','2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','FORM');`));
    statements.push(`INSERT INTO "ReproductiveObservation" ("id","userId","type","observedOn","valueCode","updatedAt","source","verification","inputChannel")
      VALUES ('o1','u1','FERTILITY_INDICATOR','2020-01-01','PRESENT','2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','FORM');`);
    await db.exec(statements.join('\n'));
  };

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m23c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('SymptomEntry', 'termCode')).toBe(false);
    await seed();
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  const read = (table: string, key: string, names: string[], prefix: string) => async () => {
    const rows = await db.query<{ id: string; name: string; termVocabulary: string | null; termCode: string | null; termDisplay: string | null; termVersion: number | null; termMapping: string }>(
      `SELECT "id","name","termVocabulary","termCode","termDisplay","termVersion","termMapping"::text AS "termMapping" FROM "${table}"`,
    );
    expect(rows).toHaveLength(names.length);
    let mapped = 0;
    for (const row of rows) {
      const text = names[Number(row.id.slice(1))];
      expect(row.name).toBe(text);
      // The backfill ran once, against version 1: spellings added since were not applied to stored rows.
      const addedLater = ['chronic migraine', 'menstrual migraine', 'migraine with aura', 'migraine without aura', 'pmos', 'hypothyroidism', 'hyperthyroidism'].includes(normaliseTermText(text));
      const addedInSymptomVersion2 = VOCABULARY_BY_KEY.get('symptom')!.terms
        .filter((entry) => ['FEVER', 'CHEST_PAIN', 'BREATHLESSNESS'].includes(entry.code))
        .flatMap((entry) => [entry.display, ...(entry.synonyms ?? [])].map(normaliseTermText))
        .includes(normaliseTermText(text));
      const term = (key === 'condition-module' && addedLater) || (key === 'symptom' && addedInSymptomVersion2) ? null : matchWholeText(key, text);
      if (term) {
        mapped += 1;
        expect(row, `${prefix} ${JSON.stringify(text)}`).toMatchObject({ termVocabulary: key, termCode: term.code, termDisplay: term.display, termVersion: 1, termMapping: 'MAPPED' });
      } else {
        expect(row, `${prefix} ${JSON.stringify(text)}`).toMatchObject({ termVocabulary: null, termCode: null, termDisplay: null, termVersion: null, termMapping: 'LEGACY_UNCHECKED' });
      }
    }
    expect(mapped).toBeGreaterThan(10);
    expect(mapped).toBeLessThan(rows.length);
  };

  it('promotes a legacy symptom name to MAPPED only on an exact whole-text match, and keeps the name', read('SymptomEntry', 'symptom', symptoms, 'symptom'));
  it('does the same for a legacy condition name', read('MedicalCondition', 'condition-module', conditions, 'condition'));

  it('is a schema change, not an edit of her record: no revision, no moved timestamp or revision number, triggers restored', async () => {
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    for (const table of ['SymptomEntry', 'MedicalCondition']) {
      expect(await db.query(`SELECT DISTINCT "revision", "updatedAt"::text AS u FROM "${table}"`)).toEqual([{ revision: 1, u: '2020-01-02 00:00:00' }]);
    }
    const triggers = await db.query<{ tgenabled: string }>(`SELECT tgenabled FROM pg_trigger WHERE tgname IN ('SymptomEntry_revision_capture', 'MedicalCondition_revision_capture')`);
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) expect(trigger.tgenabled).toBe('O');
    expect(await db.query(`SELECT 1 FROM "OutboxEvent"`)).toEqual([]);
    expect(await db.query(`SELECT "indicatorCode","indicatorVersion" FROM "ReproductiveObservation"`)).toEqual([{ indicatorCode: null, indicatorVersion: null }]);
  });

  it('keeps a coded term whole, and an indicator only on a fertility indicator with its version', async () => {
    await db.exec(`ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture"; ALTER TABLE "ReproductiveObservation" DISABLE TRIGGER "ReproductiveObservation_revision_capture";`);
    const mapped = `"termMapping" = 'MAPPED'`;
    await expectDbError(db.exec(`UPDATE "SymptomEntry" SET ${mapped}, "termVocabulary" = NULL WHERE "id" = 's0'`), /term_mapping_check/);
    await expectDbError(db.exec(`UPDATE "SymptomEntry" SET "termMapping" = 'UNMAPPED', "termCode" = 'CRAMPS', "termVocabulary" = 'symptom', "termDisplay" = 'Cramps', "termVersion" = 1 WHERE "id" = 's0'`), /term_mapping_check/);
    await expectDbError(db.exec(`UPDATE "SymptomEntry" SET "termMapping" = 'LEGACY_UNCHECKED', "termCode" = 'CRAMPS' WHERE "id" = 's0'`), /term_mapping_check/);
    await expectDbError(db.exec(`UPDATE "ReproductiveObservation" SET "indicatorCode" = 'OVULATION_PAIN' WHERE "id" = 'o1'`), /indicator_check/);
    await expectDbError(db.exec(`UPDATE "ReproductiveObservation" SET "indicatorVersion" = 1 WHERE "id" = 'o1'`), /indicator_check/);
    await db.exec(`UPDATE "ReproductiveObservation" SET "indicatorCode" = 'OVULATION_PAIN', "indicatorVersion" = 1 WHERE "id" = 'o1'`);
    await expectDbError(db.exec(`UPDATE "ReproductiveObservation" SET "type" = 'OTHER' WHERE "id" = 'o1'`), /indicator_check/);
    await db.exec(`UPDATE "ReproductiveObservation" SET "indicatorCode" = NULL, "indicatorVersion" = NULL WHERE "id" = 'o1'`);
    await db.exec(`ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture"; ALTER TABLE "ReproductiveObservation" ENABLE TRIGGER "ReproductiveObservation_revision_capture";`);
  });

  it('rolls back to the previous shape without touching a name, and re-applies to the same result', async () => {
    const names = `SELECT "id","name" FROM "SymptomEntry" UNION ALL SELECT "id","name" FROM "MedicalCondition" ORDER BY 1`;
    const coded = `SELECT "id","termCode","termMapping"::text FROM "SymptomEntry" UNION ALL SELECT "id","termCode","termMapping"::text FROM "MedicalCondition" ORDER BY 1`;
    const before = await db.query(names);
    const reading = await db.query(coded);

    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('SymptomEntry', 'termCode')).toBe(false);
    expect(await columnExists('MedicalCondition', 'termMapping')).toBe(false);
    expect(await columnExists('ReproductiveObservation', 'indicatorCode')).toBe(false);
    expect((await db.query(`SELECT 1 FROM pg_type WHERE typname = 'TermMapping'`)).length).toBe(0);
    expect(await db.query(names)).toEqual(before);

    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await db.query(coded)).toEqual(reading);
  }, 240_000);
});
