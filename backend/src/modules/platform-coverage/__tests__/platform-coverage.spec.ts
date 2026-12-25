import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DRAFT_KINDS } from '../../ai-logging/ai-log-kinds.js';
import { TABLE_OF } from '../../ai-logging/ai-draft-writers.js';
import { CATEGORY_DOMAINS } from '../../ai-orchestrator/ai-category-registry.js';
import { AI_CATEGORY_CATALOGUE as AI_CATEGORIES } from '../../ai-platform/ai-categories.js';
import { SECTIONS } from '../../experience/preference-registry.js';
import { HEALTH_RECORD_TABLES } from '../../health-records/health-record-registry.js';
import { MODULE_CAPABILITIES, TABLE_CAPABILITIES } from '../capability-matrix.js';

const root = join(import.meta.dirname, '..', '..', '..', '..');
const modulesDir = join(root, 'src', 'modules');
const camel = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
const contributorSource = readdirSync(join(modulesDir, 'ai-orchestrator')).filter((name) => name.includes('contributor')).map((name) => readFileSync(join(modulesDir, 'ai-orchestrator', name), 'utf8')).join('\n');

describe('the capability matrix: every record type and module has an explicit AI and personalisation decision (M14.5 D16, D18)', () => {
  it('has one row for every table of health records, and no row for anything else', () => {
    expect(Object.keys(TABLE_CAPABILITIES).sort()).toEqual(HEALTH_RECORD_TABLES.map((entry) => entry.table).sort());
  });

  it('has one row for every module directory, and no row for anything else', () => {
    const dirs = readdirSync(modulesDir).filter((name) => statSync(join(modulesDir, name)).isDirectory());
    expect(Object.keys(MODULE_CAPABILITIES).sort()).toEqual(dirs.sort());
  });

  it('gives a reason for every gap: nothing is silent', () => {
    for (const [table, row] of Object.entries(TABLE_CAPABILITIES)) {
      if (row.logKinds.length === 0) expect(row.noLogReason, `${table} has no way to be recorded by chat and no reason`).toBeTruthy();
      if (row.category === null) expect(row.read.startsWith('WITHHELD: '), `${table} is withheld without a reason`).toBe(true);
      else expect(row.read.startsWith('WITHHELD'), `${table} names a category and is also withheld`).toBe(false);
    }
    for (const [name, [ai, personalisation, note]] of Object.entries(MODULE_CAPABILITIES)) {
      if (ai === 'NA' || personalisation === 'NA') expect(note.length, `${name} is not applicable without a reason`).toBeGreaterThan(10);
    }
  });

  it('names only categories, home sections and draft kinds that exist, and reads only through readers that exist', () => {
    const categories = new Set(AI_CATEGORIES.map((category) => category.category as string));
    const sections = new Set<string>(SECTIONS);
    const kinds = new Set<string>(DRAFT_KINDS);
    for (const [table, row] of Object.entries(TABLE_CAPABILITIES)) {
      if (row.category) expect(categories.has(row.category), `${table} category`).toBe(true);
      expect(sections.has(row.section), `${table} section ${row.section}`).toBe(true);
      for (const kind of row.logKinds) expect(kinds.has(kind), `${table} kind ${kind}`).toBe(true);
      if (row.read.startsWith('domain:')) {
        const category = row.category!;
        expect(CATEGORY_DOMAINS[category as keyof typeof CATEGORY_DOMAINS], `${table} reads a domain of a category with none`).toContain(row.read.slice('domain:'.length));
      } else if (row.read.startsWith('FINDINGS: ')) {
        expect(existsSync(join(modulesDir, 'ai-orchestrator', 'ai-findings-context.service.ts'))).toBe(true);
      } else if (!row.read.startsWith('WITHHELD')) {
        const reader = row.read;
        const known = contributorSource.includes(`class ${reader} `);
        expect(known, `${table} reads through ${reader}, which does not exist`).toBe(true);
      }
    }
  });

  it('agrees with the code in both directions: a table the drafts write is claimed, and a claimed kind writes that table', () => {
    const byTable = new Map<string, Set<string>>();
    for (const [kind, written] of Object.entries(TABLE_OF)) {
      // a blood pressure reading is written as a pair of measurements and is named by the measurements row
      const table = written === 'BloodPressurePair' ? 'Measurement' : (written as string);
      byTable.set(table, new Set([...(byTable.get(table) ?? []), kind]));
    }
    for (const [table, kinds] of byTable) {
      const claimed = TABLE_CAPABILITIES[table]?.logKinds ?? [];
      for (const kind of kinds) {
        expect(claimed, `${table} is written by ${kind} but the matrix does not say so`).toContain(kind);
      }
    }
    for (const [table, row] of Object.entries(TABLE_CAPABILITIES)) {
      for (const kind of row.logKinds) {
        const written = (TABLE_OF as Record<string, string>)[kind];
        const writes = written === 'BloodPressurePair' ? 'Measurement' : written;
        if (writes) expect(writes, `${kind} is claimed for ${table}`).toBe(table);
      }
    }
  });

  it('withholds from FEMME AI only what its category says is withheld, and never claims a category that is unavailable', () => {
    const available = new Map(AI_CATEGORIES.map((category) => [category.category as string, category.available]));
    for (const [table, row] of Object.entries(TABLE_CAPABILITIES)) {
      if (row.category) expect(available.get(row.category), `${table} is read through the unavailable category ${row.category}`).toBe(true);
    }
    expect(Object.entries(TABLE_CAPABILITIES).filter(([, row]) => row.category === null).map(([table]) => table).sort()).toEqual(['Appointment', 'AppointmentNote', 'Contraction', 'FeedingEntry', 'JournalEntry', 'MovementSession', 'PlanItem', 'PregnancyPhoto']);
  });

  it('cites a test file that exists and names the table, so a row cannot be claimed without a test', () => {
    for (const [table, row] of Object.entries(TABLE_CAPABILITIES)) {
      const file = join(root, row.evidence);
      expect(existsSync(file), `${table} evidence ${row.evidence}`).toBe(true);
      const text = readFileSync(file, 'utf8').toLowerCase();
      expect(text.includes(table.toLowerCase()) || text.includes(camel(table).toLowerCase()), `${row.evidence} never names ${table}`).toBe(true);
    }
  });

  it('has one orchestrator, one prompt builder and one preference store: nothing parallel to them (M14.5 D14, D15)', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) { if (entry !== '__tests__' && entry !== 'generated') walk(path); } else if (path.endsWith('.ts')) files.push(path);
      }
    };
    walk(join(root, 'src'));
    const text = new Map(files.map((file) => [file, readFileSync(file, 'utf8')]));
    const defining = (needle: RegExp) => files.filter((file) => needle.test(text.get(file)!)).map((file) => file.slice(root.length + 1));
    expect(defining(/export function buildPrompt\(/)).toEqual(['src/modules/ai-safety/ai-prompt.ts']);
    expect(defining(/\.preferenceEntry\.(?:create|update|upsert|delete)/)).toEqual(expect.arrayContaining(['src/modules/experience/preference-store.service.ts']));
    // nothing under the AI modules reaches her preferences except through the Experience Context
    for (const file of files.filter((name) => /src\/modules\/(?:ai-[a-z-]+|voice)\//.test(name))) {
      const source = text.get(file)!;
      expect(/personalisation\.service|PersonalisationService|\.preferenceEntry\./.test(source), `${file} reads preferences by a second path`).toBe(false);
    }
    // a contributor reads through services, never with a query of its own (it may open the transaction a service needs)
    for (const file of files.filter((name) => /ai-[a-z-]*contributors?\.ts$/.test(name))) expect(/(?:this\.prisma|\btx)\.(?!\$transaction)[a-z]/.test(text.get(file)!), `${file} queries a table directly`).toBe(false);
  });
});
