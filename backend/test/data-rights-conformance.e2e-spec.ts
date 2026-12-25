import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';

import { DATA_RIGHTS_REGISTRY } from '../src/modules/data-rights/data-rights.registry.js';

/** M2.7 stage A: what the registry claims about erasure and people columns must be what the database actually does. */
describe('data-rights registry against the database (e2e)', () => {
  let pool: Pool;
  let links: Array<{ table: string; ref: string; rule: string; columns: string[] }>;
  let columns: Array<{ table: string; column: string }>;

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    links = (await pool.query(`SELECT replace(c.conrelid::regclass::text, '"', '') AS "table", replace(c.confrelid::regclass::text, '"', '') AS "ref",
        c.confdeltype::text AS "rule", ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)) AS "columns"
      FROM pg_constraint c WHERE c.contype = 'f'`)).rows;
    columns = (await pool.query(`SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> '_prisma_migrations' AND (column_name ~ '(UserId|SubjectId|ownerId|actorId|ById|recipientId|subjectId|subjectHash)$' OR column_name = 'userId')`)).rows;
  });

  afterAll(async () => {
    await pool.end();
  });

  /** Tables whose rows the database removes, directly or through a parent, when the account row is removed. */
  const removedWithAccount = () => {
    const reached = new Set(['User']);
    for (let grew = true; grew; ) {
      grew = false;
      for (const link of links) {
        if (link.rule === 'c' && reached.has(link.ref) && !reached.has(link.table)) {
          reached.add(link.table);
          grew = true;
        }
      }
    }
    return reached;
  };

  it('CASCADE tables are exactly those the database removes with the account', () => {
    const claimed = Object.entries(DATA_RIGHTS_REGISTRY).filter(([, entry]) => entry.erasure === 'CASCADE').map(([table]) => table);
    expect(claimed.sort()).toEqual([...removedWithAccount()].sort());
  });

  it('every link to an account either removes the row or belongs to a table that clears her identifier', () => {
    for (const link of links.filter((value) => value.ref === 'User')) {
      expect(['c', 'n'], `${link.table}.${link.columns.join(',')}`).toContain(link.rule);
      const erasure = DATA_RIGHTS_REGISTRY[link.table].erasure;
      if (link.rule === 'n') expect(['ANONYMISE', 'CASCADE'], link.table).toContain(erasure);
    }
  });

  it('a table said to hold nothing about a patient has no link to an account and no patient column', () => {
    for (const [table, entry] of Object.entries(DATA_RIGHTS_REGISTRY)) {
      if (entry.erasure !== 'NOT_HERS') continue;
      expect(links.some((link) => link.table === table && link.ref === 'User'), table).toBe(false);
      for (const kind of Object.values(entry.people ?? {})) expect(kind, table).toBe('STAFF');
    }
  });

  it('every column that names a person is declared, and no declared column is missing', () => {
    const declared = Object.entries(DATA_RIGHTS_REGISTRY).flatMap(([table, entry]) => Object.keys(entry.people ?? {}).map((column) => `${table}.${column}`));
    const found = new Set([
      ...columns.map((value) => `${value.table}.${value.column}`),
      // links to an account whatever the column is called
      ...links.filter((link) => link.ref === 'User').flatMap((link) => link.columns.filter((column) => column !== 'id').map((column) => `${link.table}.${column}`)),
    ]);
    expect(declared.sort()).toEqual([...found].sort());
  });

  it('a column marked as staff points to staff accounts, never to patient accounts', () => {
    for (const [table, entry] of Object.entries(DATA_RIGHTS_REGISTRY)) {
      for (const [column, kind] of Object.entries(entry.people ?? {})) {
        if (kind !== 'STAFF') continue;
        expect(links.some((link) => link.table === table && link.ref === 'User' && link.columns.includes(column)), `${table}.${column}`).toBe(false);
      }
    }
  });
});
