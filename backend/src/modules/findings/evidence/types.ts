import type { AnalysisRunInput, AnalysisRunOutput, JsonObject } from '../analysis-definition.js';

/** One record an analysis was given, and what became of it (M11.4, D2). Identifiers and codes only, never a value. */
export interface Contributor {
  table: string;
  recordId: string;
  role: 'COUNTED' | 'LEFT_OUT';
  /** Why it was left out. */
  reason: string | null;
  /** Which number of the result it adds to; `linking` for a record used to connect others, which adds to none. */
  count: string | null;
  /** Records with the same count and unit add one to it between them (two entries on one day are one day). */
  unit: number | null;
}

/** What a calculation service says it used (M11.4, D3). Never part of the finding or its hash. */
export interface ServiceTrace {
  counted: Array<{ table: string; recordId: string; count: string; unit: number }>;
  excluded: Array<{ table: string; recordId: string; reason: string }>;
  /** Whose set-aside records are part of the answer, where that is fewer than every table read. */
  tables?: string[];
}

export const LINKING = 'linking';

export type MissingKind =
  | 'NOTHING_RECORDED' | 'FEWER_THAN_NEEDED' | 'NO_DATE' | 'DETAIL_NOT_RECORDED' | 'NOT_INCLUDED_BY_HER_SETTINGS'
  | 'LEFT_OUT' | 'NOT_APPLICABLE' | 'NOT_RECORDED_FOR_THIS_VERSION';

/** What an analysis says about itself, apart from its calculation (M11.4, N1). Codes; wording is a screen's. */
export interface EvidenceDeclaration {
  howCalculated: readonly string[];
  doesNotShow: readonly string[];
  /** The least it needs before it says anything. */
  needs: { code: string; minimum: number };
  /** What each code in `missingInformation` means. */
  missing: Readonly<Record<string, MissingKind>>;
  /** Null when the records cannot be stated (a service gave no usable trace): the answer then says so. */
  contributors(input: AnalysisRunInput, output: AnalysisRunOutput, trace: ServiceTrace | null): Contributor[] | null;
  /** The numbers of this output that records add up to, by count; zeros left out. */
  countsIn(output: AnalysisRunOutput, findingType: string): Record<string, number>;
}

export const rowsOf = (input: AnalysisRunInput, table: string): JsonObject[] => input.tables.find((item) => item.table === table)?.rows ?? [];

/** Collects contributors; whatever was given and not counted is left out, with the analysis's reason. */
export class Collector {
  private readonly counted: Contributor[] = [];
  private readonly used = new Set<string>();
  private readonly units = new Map<string, Map<string, number>>();

  add(table: string, recordId: string, count: string, unitKey: string = recordId): void {
    let keys = this.units.get(count);
    if (!keys) this.units.set(count, (keys = new Map()));
    let unit = keys.get(unitKey);
    if (unit === undefined) keys.set(unitKey, (unit = keys.size + 1));
    this.counted.push({ table, recordId, role: 'COUNTED', reason: null, count, unit });
    this.used.add(`${table}:${recordId}`);
  }

  link(table: string, recordId: string): void {
    this.counted.push({ table, recordId, role: 'COUNTED', reason: null, count: LINKING, unit: null });
    this.used.add(`${table}:${recordId}`);
  }

  finish(input: AnalysisRunInput, reason: (table: string, row: JsonObject) => string): Contributor[] {
    const left: Contributor[] = [];
    for (const { table, rows } of input.tables) {
      for (const row of rows) {
        const id = row.id as string;
        if (!this.used.has(`${table}:${id}`)) left.push({ table, recordId: id, role: 'LEFT_OUT', reason: reason(table, row), count: null, unit: null });
      }
    }
    return [...this.counted, ...left];
  }
}

/** How many units each count holds: what re-adding the evidence gives (T1). */
export function countsOf(contributors: ReadonlyArray<Pick<Contributor, 'role' | 'count' | 'unit'>>): Record<string, number> {
  const units = new Map<string, Set<number>>();
  for (const item of contributors) {
    if (item.role !== 'COUNTED' || item.count === null || item.count === LINKING) continue;
    units.set(item.count, (units.get(item.count) ?? new Set()).add(item.unit as number));
  }
  return Object.fromEntries([...units].map(([count, set]) => [count, set.size]));
}
