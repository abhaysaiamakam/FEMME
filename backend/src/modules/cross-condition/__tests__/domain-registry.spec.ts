import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { isDataUsePermitted } from '../../access-control/constants/data-use-policy.js';
import { PERMISSION_SCOPES } from '../../access-control/constants/permission-scopes.js';
import { REVISIONED_INPUT_TABLES, UNREVISIONED_INPUT_TABLES } from '../../findings/findings.constants.js';
import { DATE_REGISTRY } from '../../health-records/date-registry.js';
import { DATASET_PURPOSE, FREE_TEXT_COLUMNS } from '../cross-condition.constants.js';
import { NOT_A_DOMAIN, READABLE_DOMAINS, READABLE_SCOPES, UNAVAILABLE_DOMAINS } from '../domain-registry.js';

const ROOT = join(import.meta.dirname, '../../../..');
const SCHEMA = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');

function columnsOf(table: string): Set<string> {
  const body = SCHEMA.match(new RegExp(`^model ${table} \\{([\\s\\S]*?)^\\}`, 'm'))![1];
  return new Set([...body.matchAll(/^\s{2}(\w+)\s+\w+/gm)].map((match) => match[1]));
}

/**
 * Which tables the unavailable domains stand for. Named here, in a test, because the guards of M10.1 (G4) and M7.4 allow
 * only their own files to name these tables in source; the registry itself names them by key and scope.
 */
const UNAVAILABLE_TABLE_OF: Record<string, string> = {
  food: 'FoodEntry', 'lifestyle-profile': 'LifestyleProfile',
  journal: 'JournalEntry', 'bleeding-days': 'BleedingDay',
};

const ALL_INPUT_TABLES: readonly string[] = [...REVISIONED_INPUT_TABLES, ...UNREVISIONED_INPUT_TABLES];

describe('cross-condition domain registry (M11.1 Stage A, plan D4, D9)', () => {
  it('reads each table once, and every record table the findings reader knows is accounted for', () => {
    const readable = READABLE_DOMAINS.map((domain) => domain.table);
    expect(new Set(readable).size).toBe(readable.length);
    expect(new Set(READABLE_DOMAINS.map((domain) => domain.key)).size).toBe(READABLE_DOMAINS.length);

    const withheldTables = UNAVAILABLE_DOMAINS.map((domain) => UNAVAILABLE_TABLE_OF[domain.key]);
    expect(withheldTables.every((table) => table !== undefined), 'every unavailable domain maps to a table in this test').toBe(true);
    expect(UNAVAILABLE_DOMAINS.map((domain) => domain.key).sort()).toEqual(Object.keys(UNAVAILABLE_TABLE_OF).sort());

    const unaccounted = ALL_INPUT_TABLES.filter((table) => !readable.includes(table as never) && !withheldTables.includes(table) && !NOT_A_DOMAIN.includes(table));
    expect(unaccounted, 'a record table the findings reader knows that the layer neither reads nor names').toEqual([]);
    for (const table of readable) expect(ALL_INPUT_TABLES, table).toContain(table);
    for (const table of NOT_A_DOMAIN) expect(readable, table).not.toContain(table);
  });

  it('lists only columns that exist, once each, within the reader limits', () => {
    for (const domain of READABLE_DOMAINS) {
      const real = columnsOf(domain.table);
      expect(domain.columns.length, domain.key).toBeLessThanOrEqual(40);
      expect(new Set(domain.columns).size, `${domain.key} repeats a column`).toBe(domain.columns.length);
      for (const column of domain.columns) {
        expect(column, `${domain.key}.${column}`).toMatch(/^[A-Za-z][A-Za-z0-9]{0,63}$/);
        expect(real.has(column), `${domain.table}.${column} does not exist`).toBe(true);
      }
    }
  });

  it('never lists a column that holds free text, whoever wrote it', () => {
    for (const domain of READABLE_DOMAINS) {
      for (const column of domain.columns) expect(FREE_TEXT_COLUMNS, `${domain.key}.${column}`).not.toContain(column);
    }
  });

  it('carries the trust columns and the revision of every record it reads', () => {
    for (const domain of READABLE_DOMAINS) {
      for (const column of ['id', 'revision', 'source', 'verification', 'inputChannel']) expect(domain.columns, `${domain.key}.${column}`).toContain(column);
      expect(REVISIONED_INPUT_TABLES as readonly string[], domain.table).toContain(domain.table);
    }
  });

  /**
   * Dates deliberately not read, and why. Alignment places a record only by the dates listed for its domain
   * (`alignment.ts`); a date that would only tempt it to guess is not read.
   */
  const NOT_READ = new Set([
    'Medication.prescribed', // when it was prescribed is not when she took it; a course is placed by its start and end
    'Allergy.assessed', // when a clinician assessed it, not an event of the allergy itself
    'HealthGoal.achieved', 'HealthGoal.archived', // a goal is placed by when it was set; its status says how it stands
    'MedicationDoseLog.recorded', // when she logged a dose, not when it was due or taken
    'MedicationReaction.reported', // likewise
  ]);
  /** Single columns left out: the civil day of an observation is the date she meant; the time of day is not used. */
  const COLUMN_NOT_READ = new Set(['ReproductiveObservation.observedAt']);

  it('keeps every date a record has, with its precision and capture zone, so alignment never has to guess (Stage C)', () => {
    for (const domain of READABLE_DOMAINS) {
      const real = columnsOf(domain.table);
      for (const [field, declaration] of Object.entries(DATE_REGISTRY[domain.table] ?? {})) {
        if (declaration.class === 'SYSTEM' || NOT_READ.has(`${domain.table}.${field}`)) continue;
        for (const column of declaration.columns) if (!COLUMN_NOT_READ.has(`${domain.table}.${column}`)) expect(domain.columns, `${domain.table}.${field} (${column})`).toContain(column);
        if (declaration.class !== 'PARTIAL') continue;
        const base = declaration.columns.find((column) => column.endsWith('On'))!.slice(0, -2);
        for (const extra of ['Precision', 'TimeZone', 'TimeZoneSource']) {
          if (real.has(`${base}${extra}`)) expect(domain.columns, `${domain.table}.${base}${extra}`).toContain(`${base}${extra}`);
        }
      }
    }
  });

  it('asks only for scopes the data-use policy permits for this purpose, and never for lifestyle or wellbeing', () => {
    for (const domain of READABLE_DOMAINS) for (const scope of domain.scopes) expect(Object.keys(PERMISSION_SCOPES), scope).toContain(scope);
    expect(isDataUsePermitted(READABLE_SCOPES, DATASET_PURPOSE)).toBe(true);
    expect(READABLE_SCOPES).not.toContain('LIFESTYLE');
    expect(READABLE_SCOPES).not.toContain('WELLBEING');
    // The unavailable lifestyle and wellbeing domains are exactly the ones the policy would refuse for this purpose.
    for (const domain of UNAVAILABLE_DOMAINS.filter((entry) => entry.scopes.some((scope) => scope === 'LIFESTYLE' || scope === 'WELLBEING'))) {
      expect(isDataUsePermitted(domain.scopes, DATASET_PURPOSE), domain.key).toBe(false);
    }
  });
});

describe('what the cross-condition module may read (plan D12)', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
      return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
    });
  const sources = files(join(ROOT, 'src/modules/cross-condition')).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

  it('reaches no record table except through the findings reader', () => {
    expect(sources.length).toBeGreaterThan(4);
    for (const { path, text } of sources) {
      expect(text, path).not.toMatch(/this\.prisma\.(?!\$transaction)/);
      expect(text, path).not.toMatch(/\btx\.[a-z]/);
      expect(text, path).not.toMatch(/\$queryRaw|\$executeRaw/);
    }
  });

  it('imports no AI client and names no provider (the data layer is deterministic)', () => {
    for (const { path, text } of sources) {
      expect(text, path).not.toMatch(/from\s+['"](@anthropic-ai\/|openai|@google\/|langchain|ollama|cohere-ai|@mistralai\/)/);
      expect(text, path).not.toMatch(/ANTHROPIC_API_KEY|OPENAI_API_KEY|\bLLM_[A-Z_]+/);
    }
  });

  it('keeps wall-clock time and randomness out of the layer: the evaluation date is an argument', () => {
    for (const { path, text } of sources) {
      expect(text, path).not.toMatch(/Date\.now\(|new Date\(\)|Math\.random|randomUUID/);
    }
  });
});

describe('data minimisation: nothing is read that is not used', () => {
  const dir = join(ROOT, 'src/modules/cross-condition');
  const code = ['record-normalisation.ts', 'term-normalisation.ts', 'alignment.ts', 'trust-filter.ts'].map((file) => readFileSync(join(dir, file), 'utf8')).join('\n');
  const TRUST_COLUMNS = new Set(['id', 'revision', 'source', 'verification', 'inputChannel']);
  /** The five columns of a logical date are read together by `time-alignment.ts`, from the field name in `alignment.ts`. */
  const dateField = (column: string) => /^(.*?)(At|On|Precision|TimeZone|TimeZoneSource)$/.exec(column)?.[1];

  it('every column the registry lists is used by normalisation, alignment or the trust filter', () => {
    const unused: string[] = [];
    for (const domain of READABLE_DOMAINS) {
      for (const column of domain.columns) {
        if (TRUST_COLUMNS.has(column)) continue;
        const field = dateField(column);
        const used = new RegExp(`row\\.${column}\\b`).test(code) || code.includes(`'${column}'`) || (field !== undefined && code.includes(`partial('${field}'`));
        if (!used) unused.push(`${domain.key}.${column}`);
      }
    }
    expect(unused).toEqual([]);
  });
});
