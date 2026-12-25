import { NothingToKeep, type AnalysisRunInput, type AnalysisRunOutput, type JsonObject, type ServiceAnalysisDefinition } from '../findings/analysis-definition.js';
import type { ServiceTrace } from '../findings/evidence/types.js';
import { DISCOVERY_ANALYSIS_KEY, type InsufficientReason } from '../findings/findings.constants.js';
import { readColumns, type CrossConditionDataLayer } from '../cross-condition/cross-condition-data-layer.service.js';
import { DATASET_PURPOSE } from '../cross-condition/cross-condition.constants.js';
import type { CxiDataset, SourceRow } from '../cross-condition/dataset.types.js';
import { READABLE_DOMAINS } from '../cross-condition/domain-registry.js';
import { context, eventsOf } from '../cross-condition/relationship/features.js';
import { LOGGED_DOMAINS } from '../cross-condition/relationship/analysis-gates.js';
import { exclusionFor } from '../cross-condition/trust-filter.js';
import type { PrismaService } from '../../database/prisma/prisma.service.js';
import type { DiscoverySpec, SearchMode } from './discovery-contract.js';
import { addUp, counted as countedBy, ranges } from './discovery-inputs.js';
import type { WireSearch } from './discovery-client.js';
import { usingNow } from './eligibility.js';
import { neededDomains, PatternDiscoveryService, periodSince, searchModeNow, searchWindow, statedLongEnough, undatedPregnancy } from './pattern-discovery.service.js';

export const DISCOVERY_FINDING_TYPE = 'discovery';

const STOPPED = 'PeriodsStoppedStatement' as const;
const NO_HORMONES = 'NoHormonalMedicinesStatement' as const;

/** Why nothing was searched, as the stored reason. */
const WHY: Readonly<Record<Exclude<WireSearch['status'], 'SEARCHED'>, InsufficientReason>> = {
  NOT_YET_DUE: 'TIME_WINDOW_TOO_SHORT',
  TOO_SHORT: 'TIME_WINDOW_TOO_SHORT',
  LOGGING_TOO_THIN: 'DATA_QUALITY_TOO_LOW',
  CYCLE_CHECK_NOT_POSSIBLE: 'MISSING_REQUIRED_INPUT',
  TOO_FEW_CYCLES: 'NOT_ENOUGH_RECORDS',
  TOO_LARGE: 'RULE_NOT_APPLICABLE',
};

/**
 * The records behind the patterns stated: the days each of their two things was recorded, on the days searched. Periods,
 * pregnancies and contraception place them and add to no number. Identifiers and codes only.
 */
export function discoveryTrace(spec: DiscoverySpec, stated: ReadonlySet<string>, dataset: CxiDataset, rows: ReadonlyMap<string, readonly SourceRow[]>, searched: ReadonlySet<string>): ServiceTrace {
  const counted: ServiceTrace['counted'] = [];
  const excluded: ServiceTrace['excluded'] = [];
  const used = new Set<string>();
  const granted = new Set(READABLE_DOMAINS.filter((domain) => rows.has(domain.table)).flatMap((domain) => [...domain.scopes]));
  const inputs = spec.inputs.filter((input) => stated.has(input.name));
  const domains = READABLE_DOMAINS.filter((domain) => inputs.some((input) => input.domain === domain.key));

  for (const input of inputs) {
    const table = READABLE_DOMAINS.find((domain) => domain.key === input.domain)!.table;
    for (const event of eventsOf(input, dataset)) {
      if (event.day === null || !searched.has(event.day)) continue;
      counted.push({ table, recordId: event.id, count: input.name, unit: counted.length + 1 });
      used.add(`${table}:${event.id}`);
    }
  }
  for (const span of dataset.spans) {
    if (!['cycles', 'pregnancy', 'contraception'].includes(span.domain) || used.has(`${span.source.table}:${span.source.id}`)) continue;
    counted.push({ table: span.source.table, recordId: span.source.id, count: 'linking', unit: 0 });
    used.add(`${span.source.table}:${span.source.id}`);
  }
  // the records that show which days she was logging: they are what "days you logged" rests on
  for (const record of dataset.observations) {
    const day = record.time && (record.time.precision === 'DAY' || record.time.precision === 'DATETIME') ? record.time.day! : null;
    if (day === null || !searched.has(day) || !(LOGGED_DOMAINS as readonly string[]).includes(record.domain) || used.has(`${record.source.table}:${record.source.id}`)) continue;
    counted.push({ table: record.source.table, recordId: record.source.id, count: 'linking', unit: 0 });
    used.add(`${record.source.table}:${record.source.id}`);
  }
  for (const domain of domains) {
    for (const row of rows.get(domain.table) ?? []) {
      const id = row.id as string;
      if (!used.has(`${domain.table}:${id}`)) excluded.push({ table: domain.table, recordId: id, reason: exclusionFor(domain.table, row, granted) ?? 'NOT_THIS_INPUT' });
    }
  }
  return { counted, excluded, tables: [...domains.map((domain) => domain.table), 'CycleRecord'] };
}

/**
 * Which way she is searched, from the records a calculation was given (the same rule as `searchModeNow`, on its rows):
 * null when she is not searched at all.
 */
export function modeFromRows(spec: DiscoverySpec, rows: ReadonlyMap<string, readonly SourceRow[]>, dataset: CxiDataset, evaluationDate: string): { mode: SearchMode; lastPeriodOn: string | null } | null {
  const undated = undatedPregnancy(rows.get('Pregnancy') ?? []);
  const stopped = (rows.get(STOPPED)?.[0]?.lastPeriodOn as string | undefined)?.slice(0, 10) ?? null;
  if (stopped !== null) {
    if (!spec.modes.includes('PAST_MENOPAUSE') || !statedLongEnough(spec, stopped, evaluationDate) || periodSince(dataset, stopped) || undated) return null;
    return { mode: 'PAST_MENOPAUSE', lastPeriodOn: stopped };
  }
  if (!spec.cycling || !spec.modes.includes('CYCLING') || !(rows.get(NO_HORMONES)?.length) || undated) return null;
  const methods = context(dataset, searchWindow(evaluationDate), evaluationDate).contraception.map((span) => ({ method: span.method, isCurrent: span.last >= evaluationDate, endedOn: null }));
  return usingNow(methods, spec.cycling.hormonalMethods, evaluationDate) ? null : { mode: 'CYCLING', lastPeriodOn: null };
}

/**
 * Her stored discovery finding (M11.6 stage C). Every gate is checked when it is computed: her opt-in, an approved
 * definition in effect with its evidence standing, her consent for cross-condition analysis and permission to read every
 * record type it needs. If any is not met nothing is written. **Only what passed is in the result** (D10): there is no
 * list of pairs that nearly did.
 */
export function createDiscoveryFindingAnalysis(prisma: PrismaService, layer: CrossConditionDataLayer, discovery: PatternDiscoveryService): ServiceAnalysisDefinition {
  const gates = async (userId: string, evaluationDate: string) => {
    if (!(await prisma.patternSearchSetting.count({ where: { userId } }))) return null;
    const definition = await discovery.definition(evaluationDate);
    if (definition.status !== 'READY') return null;
    const access = await layer.permitted(userId);
    if (!access) return null;
    const needed = neededDomains(definition.spec);
    if (access.reports.some((report) => needed.has(report.domain) && report.status !== 'READ')) return null;
    // only a woman who is searched, one way or the other, has anything else of hers read (amendments 2 and 3)
    if ((await searchModeNow(prisma, userId, definition.spec, evaluationDate)) === null) return null;
    return { definition, access };
  };

  return {
    key: DISCOVERY_ANALYSIS_KEY,
    version: 1,
    runner: 'SERVICE',
    contentClass: 'ANALYTICAL_OBSERVATION',
    findingTypes: [DISCOVERY_FINDING_TYPE],
    purpose: DATASET_PURPOSE,
    scopes: ['INTELLIGENCE_INSIGHTS'],
    rules: [],
    contractFixtures: ['cross-condition'],

    async plan(userId, _slot, evaluationDate) {
      const open = await gates(userId, evaluationDate);
      if (!open) return null;
      return {
        rules: [{ key: open.definition.rule.key, version: open.definition.rule.version }],
        collect: async (reading) => {
          for (const domain of open.access.domains) await reading.readTable(domain.table, { columns: readColumns(domain) });
          // her statements are inputs too: making or withdrawing one makes the finding out of date
          await reading.readTable(STOPPED, { columns: ['id', 'lastPeriodOn'] });
          await reading.readTable(NO_HORMONES, { columns: ['id'] });
        },
      };
    },

    collect: async () => {
      throw new Error('A discovery finding is collected from its plan');
    },

    // turned off while this was being worked out: nothing is kept (amendment 2, B8). The share lock makes a turning-off
    // that is under way wait for this to finish, or be seen by it.
    async project(transaction, finding) {
      const on = await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "PatternSearchSetting" WHERE "userId" = ${finding.userId} FOR SHARE`;
      if (!on.length) throw new NothingToKeep();
    },

    async runAsync(input: AnalysisRunInput, trace): Promise<AnalysisRunOutput> {
      const definition = await discovery.definition(input.evaluationDate);
      if (definition.status !== 'READY' || definition.rule.version !== input.rules[0]?.version) throw new NothingToKeep();
      const { spec } = definition;
      const rows = new Map(input.tables.map((table) => [table.table as string, table.rows as SourceRow[]]));
      const dataset = layer.assemble(rows, searchWindow(input.evaluationDate), input.evaluationDate);
      const chosen = modeFromRows(spec, rows, dataset, input.evaluationDate);
      if (chosen === null) throw new NothingToKeep();
      const { answer, numbers } = await discovery.ask(spec, definition.rule.version, dataset, input.evaluationDate, chosen.mode, chosen.lastPeriodOn);

      const common = {
        dataQuality: { loggedDays: numbers.logged.length, mode: chosen.mode } as JsonObject,
        uncertainty: { level: 'UNKNOWN' },
        limitations: ['FOUND_BY_SEARCHING_NOT_FROM_MEDICAL_EVIDENCE', 'COUNTS_ONLY_WHAT_SHE_RECORDED', 'RECORDED_TOGETHER_IS_NOT_A_CAUSE'],
      };
      if (answer.status !== 'SEARCHED') {
        trace?.({ counted: [], excluded: [], tables: [] });
        return { ...common, outcome: 'INSUFFICIENT_DATA', reasons: [WHY[answer.status]], missingInformation: [answer.status] };
      }

      const window = { from: PatternDiscoveryService.dayAt(input.evaluationDate, answer.first_day), to: PatternDiscoveryService.dayAt(input.evaluationDate, answer.end_day - 1) };
      const passed = answer.results.filter((pair) => pair.code === 'STATED');
      const kept = countedBy(numbers, answer.first_day, answer.end_day, spec.numbers.episode_free_days, chosen.mode === 'CYCLING' ? spec.cycling!.settings.longest_cycle_days : null);
      // a finding that cannot be added up again from what it keeps is not stored
      for (const pair of passed) {
        const again = addUp(kept.searched, kept.spells[pair.first], kept.spells[pair.second], spec.numbers.first_offset, spec.numbers.last_offset);
        if (again.events !== pair.events || again.hits !== pair.hits || again.days !== pair.days || again.windowDays !== pair.window_days) throw new Error('DISCOVERY_COUNTS_DO_NOT_ADD_UP');
      }
      // for a woman who records her periods, how many her own pattern across her cycles expected beside the real count
      const patterns = passed.map((pair) => ({
        first: spec.inputs[pair.first].name, second: spec.inputs[pair.second].name, events: pair.events, hits: pair.hits, days: pair.days, windowDays: pair.window_days,
        ...(chosen.mode === 'CYCLING' ? { expected: Math.round(pair.expected * 100) / 100 } : {}),
      }));
      const date = (dayNumber: number) => PatternDiscoveryService.dayAt(input.evaluationDate, dayNumber);
      const profiles = Object.fromEntries(answer.profiles.map((item) => [spec.inputs[item.index].name, item.points.map(([offset, rate]) => [offset, Math.round(rate * 10_000) / 10_000])]));
      // the first day of each spell of the things in a pattern, and nothing of any other thing (D10)
      const spells = Object.fromEntries([...new Set(passed.flatMap((pair) => [pair.first, pair.second]))].map((index) => [spec.inputs[index].name, kept.spells[index].map(date)]));
      const used = discoveryTrace(spec, new Set(patterns.flatMap((pattern) => [pattern.first, pattern.second])), dataset, rows, new Set(kept.searched.map(date)));
      trace?.(used);
      const inputs = [...new Set(used.counted.filter((item) => item.count !== 'linking').map((item) => item.count))]
        .map((name) => ({ name, inWindow: used.counted.filter((item) => item.count === name).length }));

      return {
        ...common,
        outcome: 'RESULT',
        result: {
          mode: chosen.mode,
          window,
          // a pattern stated was also seen in this most recent stretch (amendment 2, B4)
          recent: { from: PatternDiscoveryService.dayAt(input.evaluationDate, Math.max(answer.first_day, answer.end_day - spec.numbers.recent_days)), to: window.to },
          look: answer.look,
          // what was tried, from the approved list: not what nearly passed
          searched: spec.pairs.map(([first, second]) => [spec.inputs[first].name, spec.inputs[second].name]),
          withinDays: { from: spec.numbers.first_offset, to: spec.numbers.last_offset },
          patterns,
          inputs,
          // what the numbers above are counted from (amendment 2, B6)
          searchedDays: ranges(kept.searched).map(([first, last]) => [date(first), date(last)]),
          spells,
          // her pattern across her cycles, for the things in a pattern (a woman who records her periods only)
          ...(chosen.mode === 'CYCLING' ? { profiles } : {}),
        } as unknown as JsonObject,
        missingInformation: [],
        limitations: [...common.limitations, ...(patterns.length ? [] : ['NOTHING_FOUND_RULES_NOTHING_OUT']), ...(chosen.mode === 'PAST_MENOPAUSE' ? ['NO_PERIOD_CHECK_PAST_MENOPAUSE'] : ['PATTERN_FROM_HER_OWN_CYCLES_NOT_FROM_MEDICAL_EVIDENCE', 'HORMONAL_MEDICINES_ONLY_AS_SHE_STATES'])],
      };
    },
  };
}
