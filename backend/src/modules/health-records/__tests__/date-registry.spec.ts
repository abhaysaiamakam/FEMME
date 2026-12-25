import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BOOKKEEPING_DATE_COLUMNS, DATE_REGISTRY } from '../date-registry.js';
import { HEALTH_RECORD_TABLES } from '../health-record-registry.js';
import { recordDateColumnNames, type RecordDateField } from '../record-dates.js';

const ROOT = join(import.meta.dirname, '../../../..');
const SCHEMA = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');

function model(table: string) {
  const body = SCHEMA.match(new RegExp(`^model ${table} \\{([\\s\\S]*?)^\\}`, 'm'))![1];
  const columns = new Map([...body.matchAll(/^\s{2}(\w+)\s+(\w+)(\?)?(.*)$/gm)].map((match) => [match[1], { type: match[2], optional: match[3] === '?', rest: match[4] }]));
  return { columns, dates: [...columns].filter(([, column]) => column.type === 'DateTime').map(([name]) => name) };
}

const declarations = Object.entries(DATE_REGISTRY).flatMap(([table, fields]) => Object.entries(fields).map(([field, declaration]) => ({ table, field, name: `${table}.${field}`, ...declaration })));

describe('date registry conformance (M2.8 stage A)', () => {
  it('covers exactly the health-record tables', () => {
    expect(Object.keys(DATE_REGISTRY).sort()).toEqual(HEALTH_RECORD_TABLES.map((entry) => entry.table).sort());
  });

  it('gives every date-time column of every health record exactly one declaration', () => {
    const missing: string[] = [];
    const twice: string[] = [];
    const unknown: string[] = [];
    for (const { table } of HEALTH_RECORD_TABLES) {
      const { dates } = model(table);
      const declared = Object.values(DATE_REGISTRY[table]).flatMap((declaration) => declaration.columns);
      for (const column of dates) {
        const count = declared.filter((item) => item === column).length;
        if (count === 0 && !BOOKKEEPING_DATE_COLUMNS.includes(column)) missing.push(`${table}.${column}`);
        if (count > 1) twice.push(`${table}.${column}`);
        if (count > 0 && BOOKKEEPING_DATE_COLUMNS.includes(column)) twice.push(`${table}.${column} (bookkeeping)`);
      }
      for (const column of declared) if (!dates.includes(column)) unknown.push(`${table}.${column}`);
    }
    expect({ missing, twice, unknown }).toEqual({ missing: [], twice: [], unknown: [] });
  });

  it('says why every date that is not partial is not, and gives every partial date a status', () => {
    for (const declaration of declarations) {
      if (declaration.class === 'PARTIAL') {
        expect(declaration.status, declaration.name).toBeDefined();
      } else {
        expect(declaration.reason?.length ?? 0, declaration.name).toBeGreaterThan(15);
        expect(declaration.status, declaration.name).toBeUndefined();
      }
    }
  });

  it('matches the schema: an implemented partial date has the ADR-046 precision column, a pending one does not yet', () => {
    for (const declaration of declarations.filter((item) => item.class === 'PARTIAL')) {
      const { columns } = model(declaration.table);
      expect(columns.has(`${declaration.field}Precision`), declaration.name).toBe(declaration.status === 'IMPLEMENTED');
    }
  });

  it('keeps calendar days as date columns', () => {
    for (const declaration of declarations.filter((item) => item.class === 'CALENDAR_DAY')) {
      for (const column of declaration.columns) expect(model(declaration.table).columns.get(column)!.rest, declaration.name).toContain('@db.Date');
    }
  });

  it('names the event date of every health record that has one of its own', () => {
    for (const entry of HEALTH_RECORD_TABLES) {
      const field = entry.eventTime.field;
      if (BOOKKEEPING_DATE_COLUMNS.includes(field)) continue;
      const found = Object.values(DATE_REGISTRY[entry.table]).filter((declaration) => declaration.columns.includes(field));
      expect(found, `${entry.table}.${field}`).toHaveLength(1);
    }
  });

  it('names the same instant column for every pending partial date as the shared date helpers will use', () => {
    for (const declaration of declarations.filter((item) => item.class === 'PARTIAL' && item.status !== 'IMPLEMENTED')) {
      expect(declaration.columns, declaration.name).toEqual([recordDateColumnNames(declaration.field as RecordDateField).at]);
    }
    expect(recordDateColumnNames('document')).toEqual({ at: 'documentDate', on: 'documentOn', precision: 'documentPrecision', timeZone: 'documentTimeZone', timeZoneSource: 'documentTimeZoneSource' });
    expect(recordDateColumnNames('started')).toEqual({ at: 'startedAt', on: 'startedOn', precision: 'startedPrecision', timeZone: 'startedTimeZone', timeZoneSource: 'startedTimeZoneSource' });
  });

  it('records the reviewed classification, so a change is deliberate', () => {
    const pending = declarations.filter((item) => item.class === 'PARTIAL' && item.status !== 'IMPLEMENTED').map((item) => `${item.name}:${item.status}`);
    expect(pending.sort()).toEqual([
    ]);
    const exact = declarations.filter((item) => item.class === 'EXACT').map((item) => item.name).sort();
    expect(exact).toEqual(['Contraction.endedAt', 'Contraction.startedAt', 'MedicationDoseLog.scheduledFor', 'MedicationDoseLog.taken', 'MedicationSchedule.ends', 'MedicationSchedule.starts', 'MovementSession.endedAt', 'MovementSession.startedAt', 'ReproductiveObservation.observed']);
  });
});
