/**
 * What each analysis counts (M11.4). Each `contributors` mirrors its calculation and is held to it by re-adding its counts
 * against the result over many inputs; the calculations themselves are untouched, so their results and hashes are too.
 */
import { MENOPAUSE_MONTHLY_KEY, partOfDay } from '../../menopause/menopause-monthly.analysis.js';
import { MIGRAINE_MONTHLY_KEY, when } from '../../migraine/migraine-monthly.analysis.js';
import { painSummaryKey } from '../../pain/pain-monthly.analysis.js';
import { periodPosition } from '../../pain/period-position.js';
import { PCOS_MONTHLY_KEY } from '../../pcos/pcos-monthly.analysis.js';
import { CYCLE_PATTERNS_ANALYSIS_KEY } from '../../reproductive-analysis/cycle-patterns.analysis.js';
import { CYCLE_PREDICTION_ANALYSIS_KEY } from '../../reproductive-analysis/cycle-prediction.analysis.js';
import { THYROID_MONTHLY_KEY } from '../../thyroid/thyroid-monthly.analysis.js';
import type { AnalysisRunOutput, JsonObject } from '../analysis-definition.js';
import { Collector, type EvidenceDeclaration, rowsOf } from './types.js';
import { relationshipContributors } from '../../cross-condition/relationship/relationship-finding.analysis.js';
import { DISCOVERY_ANALYSIS_KEY, RELATIONSHIP_ANALYSIS_KEY } from '../findings.constants.js';
import { FERTILITY_ANALYSIS_KEY } from '../../reproductive-analysis/fertility-estimate.analysis.js';

type Numbers = Record<string, number>;
const put = (into: Numbers, key: string, value: unknown) => {
  if (typeof value === 'number' && value > 0) into[key] = value;
};
const months = (output: AnalysisRunOutput) => (output.outcome === 'RESULT' ? ((output.result.months as JsonObject[] | undefined) ?? []) : []);
const day = (value: unknown) => (value as string).slice(0, 10);

/** Period starts, and the length that ends at each, from distinct recorded starts. */
function periods(collector: Collector, rows: JsonObject[], total: string | null) {
  const starts = [...new Set(rows.map((row) => day(row.periodStart)))].sort();
  starts.forEach((start, index) => {
    const month = start.slice(0, 7);
    for (const row of rows.filter((item) => day(item.periodStart) === start)) {
      collector.add('CycleRecord', row.id as string, `${month}/periodStarts`, start);
    }
    if (index === 0) return;
    for (const row of rows.filter((item) => day(item.periodStart) === start || day(item.periodStart) === starts[index - 1])) {
      collector.add('CycleRecord', row.id as string, `${month}/cycleLengths`, start);
      if (total) collector.add('CycleRecord', row.id as string, total, start);
    }
  });
}

/** Doses of medicines linked to her record of this condition. */
function doses(collector: Collector, input: Parameters<EvidenceDeclaration['contributors']>[0], code: string) {
  const conditions = new Set(rowsOf(input, 'MedicalCondition').filter((row) => row.termVocabulary === 'condition-module' && row.termCode === code).map((row) => row.id as string));
  const medicines = new Set(rowsOf(input, 'Medication').filter((row) => conditions.has(row.conditionId as string)).map((row) => row.id as string));
  for (const id of conditions) collector.link('MedicalCondition', id);
  for (const id of medicines) collector.link('Medication', id);
  for (const row of rowsOf(input, 'MedicationDoseLog')) {
    const at = (row.takenAt ?? row.scheduledFor ?? row.recordedAt) as string;
    const status = (row.status as string).toLowerCase();
    if (medicines.has(row.medicationId as string) && ['taken', 'skipped', 'missed'].includes(status)) collector.add('MedicationDoseLog', row.id as string, `${at.slice(0, 7)}/doses.${status}`);
  }
}

const doseReason = (table: string) => (table === 'Medication' || table === 'MedicationDoseLog' ? 'NOT_LINKED_OR_NOT_A_COUNTED_DOSE' : 'NOT_THIS_SUMMARY');

function weights(collector: Collector, rows: JsonObject[], undatedCount: string | null) {
  for (const row of rows) {
    if (row.type !== 'WEIGHT') continue;
    const date = when(row, 'measured');
    if (date) collector.add('Measurement', row.id as string, `${date.month}/weight.${row.unit as string}`);
    else if (undatedCount) collector.add('Measurement', row.id as string, undatedCount);
  }
}

function monthCounts(into: Numbers, entry: JsonObject) {
  const month = entry.month as string;
  put(into, `${month}/periodStarts`, entry.periodStarts);
  put(into, `${month}/cycleLengths`, (entry.cycleLengthsDays as unknown[] | undefined)?.length);
  for (const weight of (entry.weight as JsonObject[] | undefined) ?? []) put(into, `${month}/weight.${weight.unit as string}`, weight.readings);
  for (const group of ['doses', 'daysRecorded', 'daysWith', 'daysWithSymptom', 'severity', 'hotFlushRecordsByTime', 'daysByImpact', 'painDays']) {
    for (const [name, value] of Object.entries((entry[group] as JsonObject | undefined) ?? {})) put(into, `${month}/${group}.${name}`, value);
  }
}

const quality = (output: AnalysisRunOutput, keys: readonly string[]): Numbers => {
  const into: Numbers = {};
  for (const key of keys) put(into, key, (output.dataQuality as JsonObject)[key]);
  return into;
};

const MONTHLY = ['GROUPED_BY_CALENDAR_MONTH', 'DAYS_ARE_DISTINCT_CALENDAR_DAYS'];
const NOT_SHOWN = ['NOT_A_CAUSE', 'NOT_A_DIAGNOSIS', 'NOT_A_COMPARISON_BETWEEN_MONTHS', 'NOTHING_ABOUT_WHAT_SHE_DID_NOT_RECORD'];

const PCOS_SKIN_HAIR: Record<string, string> = { ACNE: 'acne', HAIR_GROWTH: 'hairGrowth', HAIR_LOSS: 'hairLoss' };
const pcos: EvidenceDeclaration = {
  howCalculated: [...MONTHLY, 'CYCLE_LENGTH_IS_START_TO_NEXT_RECORDED_START', 'WEIGHT_AS_ENTERED_PER_UNIT', 'DOSES_OF_LINKED_MEDICINES'],
  doesNotShow: NOT_SHOWN,
  needs: { code: 'ANY_RECORD_OF_THE_KINDS_SUMMARISED', minimum: 1 },
  missing: { PERIODS: 'NOTHING_RECORDED', WEIGHT: 'NOTHING_RECORDED', LINKED_MEDICINES: 'NOTHING_RECORDED' },
  contributors(input) {
    const collector = new Collector();
    periods(collector, rowsOf(input, 'CycleRecord'), 'cycleLengths');
    weights(collector, rowsOf(input, 'Measurement'), 'weightsWithoutMonth');
    for (const row of rowsOf(input, 'SymptomEntry')) {
      const name = PCOS_SKIN_HAIR[row.termCode as string];
      const date = name ? when(row) : null;
      if (name && date?.day) collector.add('SymptomEntry', row.id as string, `${date.month}/daysRecorded.${name}`, date.day);
    }
    doses(collector, input, 'PCOS');
    return collector.finish(input, (table, row) => (table === 'SymptomEntry' && PCOS_SKIN_HAIR[row.termCode as string] ? 'NO_DAY' : doseReason(table)));
  },
  countsIn(output) {
    const into = quality(output, ['cycleLengths', 'weightsWithoutMonth']);
    for (const entry of months(output)) monthCounts(into, entry);
    return into;
  },
};

const migraine: EvidenceDeclaration = {
  howCalculated: [...MONTHLY, 'HEADACHES_SHE_MARKED_AS_EPISODES', 'PAIN_AS_LOWEST_MEDIAN_HIGHEST_OF_HER_SCORES'],
  doesNotShow: NOT_SHOWN,
  needs: { code: 'MARKED_EPISODES', minimum: 1 },
  missing: { PAIN_SCORE: 'DETAIL_NOT_RECORDED', SEVERITY: 'DETAIL_NOT_RECORDED', START_MONTH: 'NO_DATE' },
  contributors(input) {
    const collector = new Collector();
    const marks = new Map(rowsOf(input, 'MigraineEpisode').map((row) => [row.symptomEntryId as string, row.id as string]));
    for (const row of rowsOf(input, 'SymptomEntry')) {
      const id = row.id as string;
      const mark = marks.get(id);
      if (mark === undefined || row.termCode !== 'HEADACHE') continue;
      collector.link('MigraineEpisode', mark);
      collector.add('SymptomEntry', id, 'episodes');
      if (row.painScore === null) collector.add('SymptomEntry', id, 'withoutPainScore');
      if (row.severity === null) collector.add('SymptomEntry', id, 'withoutSeverity');
      const date = when(row);
      if (!date) {
        collector.add('SymptomEntry', id, 'withoutMonth');
        continue;
      }
      collector.add('SymptomEntry', id, `${date.month}/episodes`);
      if (date.day) collector.add('SymptomEntry', id, `${date.month}/daysWithAnEpisode`, date.day);
      if (typeof row.painScore !== 'number') collector.add('SymptomEntry', id, `${date.month}/painNotRecorded`);
      collector.add('SymptomEntry', id, `${date.month}/severity.${(row.severity as string | null) ?? 'NOT_RECORDED'}`);
    }
    return collector.finish(input, (table) => (table === 'SymptomEntry' ? 'NOT_A_MARKED_HEADACHE' : 'NOT_THIS_SUMMARY'));
  },
  countsIn(output) {
    const into = quality(output, ['episodes', 'withoutPainScore', 'withoutSeverity', 'withoutMonth']);
    for (const entry of months(output)) {
      const month = entry.month as string;
      put(into, `${month}/episodes`, entry.episodes);
      put(into, `${month}/daysWithAnEpisode`, entry.daysWithAnEpisode);
      put(into, `${month}/painNotRecorded`, (entry.pain as JsonObject).notRecorded);
      for (const [level, value] of Object.entries(entry.severity as JsonObject)) put(into, `${month}/severity.${level}`, value);
    }
    return into;
  },
};

const THYROID_SYMPTOMS: Record<string, string> = { FATIGUE: 'fatigue', LOW_ENERGY: 'lowEnergy', LOW_MOOD: 'lowMood', ANXIETY: 'anxiety', WEIGHT_CHANGE: 'weightChange', HAIR_LOSS: 'hairLoss', SLEEP_DISTURBANCE: 'disturbedSleep' };
const thyroid: EvidenceDeclaration = {
  howCalculated: [...MONTHLY, 'WEIGHT_AS_ENTERED_PER_UNIT', 'DOSES_OF_LINKED_MEDICINES'],
  doesNotShow: [...NOT_SHOWN, 'NOTHING_FROM_LABORATORY_RESULTS'],
  needs: { code: 'ANY_RECORD_OF_THE_KINDS_SUMMARISED', minimum: 1 },
  missing: { LINKED_MEDICINES: 'NOTHING_RECORDED', WEIGHT: 'NOTHING_RECORDED' },
  contributors(input) {
    const collector = new Collector();
    doses(collector, input, 'THYROID_CONDITION');
    weights(collector, rowsOf(input, 'Measurement'), null);
    for (const row of rowsOf(input, 'SymptomEntry')) {
      const name = THYROID_SYMPTOMS[row.termCode as string];
      const date = name ? when(row) : null;
      if (name && date?.day) collector.add('SymptomEntry', row.id as string, `${date.month}/daysWithSymptom.${name}`, date.day);
    }
    return collector.finish(input, (table, row) => (table === 'SymptomEntry' && THYROID_SYMPTOMS[row.termCode as string] ? 'NO_DAY' : table === 'Measurement' && row.type === 'WEIGHT' ? 'NO_DATE' : doseReason(table)));
  },
  countsIn(output) {
    const into: Numbers = {};
    for (const entry of months(output)) monthCounts(into, entry);
    return into;
  },
};

const PAIN = ['PELVIC_PAIN', 'CRAMPS'];
const IMPACTS = ['NONE', 'SOME', 'A_LOT', 'STOPPED_ME'];
const pain: EvidenceDeclaration = {
  howCalculated: [...MONTHLY, 'DURING_OR_OUTSIDE_FROM_RECORDED_PERIODS_ONLY', 'GREATEST_DAILY_IMPACT_SHE_GAVE'],
  doesNotShow: [...NOT_SHOWN, 'NOTHING_FROM_DAILY_BLEEDING'],
  needs: { code: 'PAIN_RECORDS_WITH_A_DAY', minimum: 1 },
  missing: { PERIODS: 'NOTHING_RECORDED', PAIN_DAY: 'NO_DATE' },
  contributors(input) {
    const collector = new Collector();
    const recorded = rowsOf(input, 'CycleRecord').map((row) => ({ start: day(row.periodStart), end: row.periodEnd ? day(row.periodEnd) : null }));
    for (const row of rowsOf(input, 'CycleRecord')) collector.link('CycleRecord', row.id as string);
    const details = new Map(rowsOf(input, 'PainDetail').map((row) => [row.symptomEntryId as string, row]));
    const byDay = new Map<string, JsonObject[]>();
    for (const row of rowsOf(input, 'SymptomEntry')) {
      if (!PAIN.includes(row.termCode as string)) continue;
      const on = when(row)?.day ?? null;
      const detail = details.get(row.id as string);
      if (detail) collector.link('PainDetail', detail.id as string);
      if (!on) collector.add('SymptomEntry', row.id as string, 'painRecordsWithoutDay');
      else byDay.set(on, [...(byDay.get(on) ?? []), row]);
    }
    for (const [on, rows] of byDay) {
      const month = on.slice(0, 7);
      const position = periodPosition(on, recorded).toLowerCase();
      const impact = Math.max(-1, ...rows.map((row) => IMPACTS.indexOf((details.get(row.id as string)?.dailyImpact ?? '') as string)));
      for (const row of rows) {
        collector.add('SymptomEntry', row.id as string, 'painDays', on);
        collector.add('SymptomEntry', row.id as string, `${month}/painDays.${position}`, on);
        if (impact >= 0) collector.add('SymptomEntry', row.id as string, `${month}/daysByImpact.${IMPACTS[impact]}`, on);
      }
    }
    return collector.finish(input, () => 'NOT_THIS_SUMMARY');
  },
  countsIn(output) {
    const into = quality(output, ['painDays', 'painRecordsWithoutDay']);
    for (const entry of months(output)) monthCounts(into, entry);
    return into;
  },
};

const MENOPAUSE_SYMPTOMS: Record<string, string> = { HOT_FLUSHES: 'hotFlushes', NIGHT_SWEATS: 'nightSweats', SLEEP_DISTURBANCE: 'disturbedSleep' };
const menopause: EvidenceDeclaration = {
  howCalculated: [...MONTHLY, 'TIME_OF_DAY_BY_THE_CLOCK_WHERE_RECORDED', 'CYCLE_LENGTH_IS_START_TO_NEXT_RECORDED_START', 'WEIGHT_AS_ENTERED_PER_UNIT'],
  doesNotShow: [...NOT_SHOWN, 'NOT_WHICH_STAGE_SHE_IS_IN'],
  needs: { code: 'ANY_RECORD_OF_THE_KINDS_SUMMARISED', minimum: 1 },
  missing: { PERIODS: 'NOTHING_RECORDED', SYMPTOM_DAY: 'NO_DATE' },
  contributors(input) {
    const collector = new Collector();
    for (const row of rowsOf(input, 'SymptomEntry')) {
      const name = MENOPAUSE_SYMPTOMS[row.termCode as string];
      if (!name) continue;
      const date = when(row);
      if (!date?.day) {
        collector.add('SymptomEntry', row.id as string, 'symptomRecordsWithoutDay');
        continue;
      }
      collector.add('SymptomEntry', row.id as string, `${date.month}/daysWith.${name}`, date.day);
      if (name === 'hotFlushes') collector.add('SymptomEntry', row.id as string, `${date.month}/hotFlushRecordsByTime.${partOfDay(row) ?? 'noTime'}`);
    }
    periods(collector, rowsOf(input, 'CycleRecord'), null);
    weights(collector, rowsOf(input, 'Measurement'), null);
    return collector.finish(input, (table, row) => (table === 'Measurement' && row.type === 'WEIGHT' ? 'NO_DATE' : 'NOT_THIS_SUMMARY'));
  },
  countsIn(output) {
    const into = quality(output, ['symptomRecordsWithoutDay']);
    for (const entry of months(output)) monthCounts(into, entry);
    return into;
  },
};

const prediction: EvidenceDeclaration = {
  howCalculated: ['ESTIMATED_BY_THE_CYCLE_SERVICE_FROM_RECORDED_STARTS', 'CURRENT_PREGNANCY_AND_CONTRACEPTION_CHECKED'],
  doesNotShow: ['NOT_A_CERTAIN_DATE', 'NOT_A_FERTILE_WINDOW', 'NOT_CONTRACEPTION_ADVICE', 'NOT_A_DIAGNOSIS'],
  needs: { code: 'RECORDED_PERIOD_START_DATES', minimum: 4 },
  missing: { 'Recorded period start dates (at least four)': 'FEWER_THAN_NEEDED' },
  contributors(input, output, trace) {
    const collector = new Collector();
    const evidence = output.outcome === 'RESULT' ? (output.result.evidenceRecordIds as string[]) : [];
    for (const id of evidence) collector.add('CycleRecord', id, 'evidenceRecords');
    for (const table of ['Pregnancy', 'ContraceptionPeriod']) for (const row of rowsOf(input, table)) collector.link(table, row.id as string);
    const why = new Map((trace?.excluded ?? []).map((item) => [item.recordId, item.reason]));
    return collector.finish(input, (_table, row) => why.get(row.id as string) ?? 'NOT_USED_IN_THE_ESTIMATE');
  },
  countsIn(output) {
    const into: Numbers = {};
    if (output.outcome === 'RESULT') put(into, 'evidenceRecords', (output.result.evidenceRecordIds as unknown[]).length);
    return into;
  },
};

const patterns: EvidenceDeclaration = {
  howCalculated: ['COMPARED_WITH_HER_OWN_USUAL_RANGE_BY_THE_CYCLE_SERVICE', 'PARAMETERS_ARE_IN_THE_RESULT'],
  doesNotShow: ['NOT_A_CAUSE', 'NOT_A_DIAGNOSIS', 'NOT_WHAT_IS_NORMAL_FOR_OTHERS', 'NOT_A_TREND'],
  needs: { code: 'RECORDED_CYCLES', minimum: 6 },
  missing: { 'More recorded cycles': 'FEWER_THAN_NEEDED' },
  contributors(input, _output, trace) {
    if (!trace) return null;
    const collector = new Collector();
    for (const item of trace.counted) collector.add(item.table, item.recordId, item.count, String(item.unit));
    for (const row of rowsOf(input, 'Pregnancy')) collector.link('Pregnancy', row.id as string);
    const why = new Map(trace.excluded.map((item) => [`${item.table}:${item.recordId}`, item.reason]));
    return collector.finish(input, (table, row) => why.get(`${table}:${row.id as string}`) ?? 'NOT_USED_FOR_THIS_PATTERN');
  },
  countsIn(output) {
    const into: Numbers = {};
    const data = output.dataQuality as JsonObject;
    put(into, 'cyclesConsidered', data.cyclesConsidered);
    put(into, 'occurrences', data.occurrences);
    if (output.outcome === 'RESULT') {
      put(into, 'evidenceRecords', (output.result.evidenceRecordIds as unknown[]).length);
      put(into, 'evidenceObservations', (output.result.evidenceObservationIds as unknown[]).length);
    }
    return into;
  },
};

/** Declared although the analysis is inactive (M11.4, N1): were its rule approved, its findings would answer too. */
const fertility: EvidenceDeclaration = {
  howCalculated: ['ESTIMATED_BY_THE_CYCLE_SERVICE_UNDER_AN_APPROVED_RULE', 'CURRENT_PREGNANCY_AND_CONTRACEPTION_CHECKED'],
  doesNotShow: ['NOT_A_CERTAIN_DATE', 'NOT_CONTRACEPTION_ADVICE', 'NOT_A_DIAGNOSIS'],
  needs: { code: 'WHAT_THE_APPROVED_RULE_STATES', minimum: 1 },
  missing: { 'A temperature shift or a positive ovulation test in this cycle, or steadier recorded cycle lengths': 'FEWER_THAN_NEEDED' },
  contributors(input, output) {
    const collector = new Collector();
    const used = new Set(output.outcome === 'RESULT' ? (output.result.evidenceRecordIds as string[]) : []);
    for (const { table, rows } of input.tables) {
      for (const row of rows) {
        const id = row.id as string;
        if (used.has(id)) collector.add(table, id, 'evidenceRecords');
        else if (table === 'Pregnancy' || table === 'ContraceptionPeriod') collector.link(table, id);
      }
    }
    return collector.finish(input, () => 'NOT_USED_IN_THE_ESTIMATE');
  },
  countsIn(output) {
    const into: Numbers = {};
    if (output.outcome === 'RESULT') put(into, 'evidenceRecords', new Set(output.result.evidenceRecordIds as string[]).size);
    return into;
  },
};

const namedInputs = (output: AnalysisRunOutput): Numbers => {
  if (output.outcome !== 'RESULT') return {};
  const inputs = output.result.inputs as unknown as Array<{ name: string; inWindow: number }>;
  return Object.fromEntries(inputs.filter((item) => item.inWindow > 0).map((item) => [item.name, item.inWindow]));
};

const discovery: EvidenceDeclaration = {
  howCalculated: ['SEARCHED_AN_APPROVED_LIST_OF_PAIRS', 'CORRECTED_FOR_EVERY_PAIR_TRIED', 'COMPARED_WITHIN_THE_SAME_PART_OF_CYCLE_AND_TIME', 'SEEN_IN_BOTH_HALVES_OF_HER_HISTORY'],
  doesNotShow: ['NOT_A_CAUSE', 'NOT_A_DIAGNOSIS', 'NOT_MEDICAL_EVIDENCE', 'NOTHING_FOUND_RULES_NOTHING_OUT'],
  needs: { code: 'THE_SEARCH_DEFINITIONS_OWN_MINIMUMS', minimum: 1 },
  missing: { NOT_YET_DUE: 'FEWER_THAN_NEEDED', TOO_SHORT: 'FEWER_THAN_NEEDED', LOGGING_TOO_THIN: 'NOTHING_RECORDED', CYCLE_CHECK_NOT_POSSIBLE: 'NOTHING_RECORDED', TOO_FEW_CYCLES: 'FEWER_THAN_NEEDED', TOO_LARGE: 'NOT_APPLICABLE' },
  contributors: (_input, _output, trace) => (trace ? relationshipContributors(trace) : null),
  countsIn: namedInputs,
};

export const EVIDENCE_DECLARATIONS: Readonly<Record<string, EvidenceDeclaration>> = {
  [PCOS_MONTHLY_KEY]: pcos,
  [MIGRAINE_MONTHLY_KEY]: migraine,
  [THYROID_MONTHLY_KEY]: thyroid,
  [painSummaryKey('endometriosis')]: pain,
  [painSummaryKey('adenomyosis')]: pain,
  [MENOPAUSE_MONTHLY_KEY]: menopause,
  [CYCLE_PREDICTION_ANALYSIS_KEY]: prediction,
  [CYCLE_PATTERNS_ANALYSIS_KEY]: patterns,
  [FERTILITY_ANALYSIS_KEY]: fertility,
  [DISCOVERY_ANALYSIS_KEY]: discovery,
  [RELATIONSHIP_ANALYSIS_KEY]: {
    howCalculated: ['APPROVED_RELATIONSHIP', 'PLACED_AGAINST_HER_RECORDED_PERIODS', 'ONLY_THE_DECLARED_ANALYSES'],
    doesNotShow: ['NOT_A_CAUSE', 'NOT_A_DIAGNOSIS', 'NO_DIFFERENCE_RULES_NOTHING_OUT', 'NOT_HOW_WELL_A_MEDICINE_WORKS'],
    needs: { code: 'THE_RELATIONSHIPS_OWN_MINIMUM', minimum: 1 },
    missing: { DATES_ONLY_TO_MONTH_OR_YEAR: 'NO_DATE', LOGGING_NOT_SHOWN_OUTSIDE_WINDOW: 'NOTHING_RECORDED', TOO_FEW_CYCLES_PER_HALF: 'FEWER_THAN_NEEDED' },
    contributors: (_input, _output, trace) => (trace ? relationshipContributors(trace) : null),
    countsIn: namedInputs,
  },
};
