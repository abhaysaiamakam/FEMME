import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { CollectContext, CollectedRecord, CollectedTable, JsonObject } from './analysis-definition.js';
import { REVISIONED_INPUT_TABLES, UNREVISIONED_INPUT_TABLES, type InputTable } from './findings.constants.js';

/** Reads the owner's records for one calculation and remembers each read, so the stored inputs are exactly what was used. */
export class RecordingContext implements CollectContext {
  readonly records = new Map<string, CollectedRecord>();
  readonly tables = new Map<string, CollectedTable>();

  constructor(
    private readonly reader: FindingInputReader,
    private readonly userId: string,
  ) {}

  async readRecord(table: InputTable, id: string): Promise<CollectedRecord | null> {
    const record = await this.reader.readRecord(this.userId, table, id);
    if (record) this.records.set(`${table}:${id}`, record);
    return record;
  }

  async readTable(table: InputTable, options?: { columns?: readonly string[] }): Promise<CollectedTable> {
    const collected = await this.reader.readTable(this.userId, table, options?.columns);
    this.tables.set(table, collected);
    return collected;
  }
}

/** The tables whose records can be set aside as duplicates (M2.4). */
const SET_ASIDE_TABLES = ['CycleRecord', 'SymptomEntry', 'Measurement', 'LaboratoryResult'] as const;

const COLUMN_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

const isInputTable = (table: string): table is InputTable =>
  (REVISIONED_INPUT_TABLES as readonly string[]).includes(table) || (UNREVISIONED_INPUT_TABLES as readonly string[]).includes(table);

/**
 * Backend-internal reader of the records a calculation may use (plan §3.1). It reads only the covered
 * tables, always scoped to one owner, and returns the database's own JSON of the row (`to_jsonb`) so the
 * hash covers the exact stored values. Table names come from a fixed list, never from input.
 */
@Injectable()
export class FindingInputReader {
  constructor(private readonly prisma: PrismaService) {}

  context(userId: string): RecordingContext {
    return new RecordingContext(this, userId);
  }

  async readRecord(userId: string, table: InputTable, id: string): Promise<CollectedRecord | null> {
    if (!isInputTable(table)) throw new Error('Not a finding-input table');
    const revisioned = (REVISIONED_INPUT_TABLES as readonly string[]).includes(table);
    const rows = await this.prisma.$queryRawUnsafe<Array<{ values: JsonObject; fingerprint: string }>>(
      `SELECT to_jsonb(t) AS "values", "femme_finding_record_fingerprint"($1, $2, $3) AS "fingerprint" FROM "${table}" t WHERE t."userId" = $1 AND t."id" = $3`,
      userId,
      table,
      id,
    );
    const row = rows[0];
    // A record set aside as a duplicate is never an input (M2.4, A1).
    if (row && (row.values as { duplicateOfId?: string | null }).duplicateOfId) return null;
    if (!row) return null;
    const revision = revisioned ? Number((row.values as { revision?: number }).revision) : null;
    if (revisioned && (!Number.isSafeInteger(revision) || (revision as number) < 1)) throw new Error('Record has no revision');
    return { table, id, revision, fingerprint: revisioned ? null : row.fingerprint, values: row.values };
  }

  /** Her records of these tables that are set aside as duplicates, which no analysis is given (M2.4, M11.4). */
  async setAsideIds(userId: string, tables: readonly string[]): Promise<Array<{ table: string; id: string }>> {
    const found: Array<{ table: string; id: string }> = [];
    for (const table of SET_ASIDE_TABLES.filter((name) => tables.includes(name))) {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id" FROM "${table}" WHERE "userId" = $1 AND "duplicateOfId" IS NOT NULL ORDER BY "id"`, userId);
      found.push(...rows.map((row) => ({ table, id: row.id })));
    }
    return found;
  }

  async readTable(userId: string, table: InputTable, columns?: readonly string[]): Promise<CollectedTable> {
    if (!isInputTable(table)) throw new Error('Not a finding-input table');
    if (columns && (columns.length === 0 || columns.length > 40 || columns.some((name) => !COLUMN_NAME.test(name)))) {
      throw new Error('Malformed column list');
    }
    // Only the named columns become values (and enter the hash); the fingerprint below still covers the whole row.
    const shown = columns ? `jsonb_build_object(${columns.map((name) => `'${name}', t."${name}"`).join(', ')})` : 'to_jsonb(t)';
    // One statement, one snapshot: the rows and their fingerprint always describe the same data, and the
    // fingerprint is computed exactly as the database's commit check computes it.
    // A record set aside as a duplicate is not handed to the analysis (M2.4, A1). The fingerprint still covers every
    // row, as the database's commit check does.
    const counted = (SET_ASIDE_TABLES as readonly string[]).includes(table) ? 't."duplicateOfId" IS NULL' : 'true';
    const result = await this.prisma.$queryRawUnsafe<Array<{ rows: JsonObject[]; fingerprint: string }>>(
      `WITH r AS (SELECT to_jsonb(t) AS full_row, ${shown} AS v, t."id" AS id, ${counted} AS counted FROM "${table}" t WHERE t."userId" = $1)
       SELECT COALESCE(jsonb_agg(v ORDER BY id) FILTER (WHERE counted), '[]'::jsonb) AS "rows",
              md5(COALESCE(string_agg(full_row::text, ',' ORDER BY id), '')) AS "fingerprint" FROM r`,
      userId,
    );
    return { table, fingerprint: result[0].fingerprint, rows: result[0].rows };
  }
}
