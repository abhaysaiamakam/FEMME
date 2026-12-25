import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DUPLICATE_TYPES } from '../duplicate-rules.js';
import { SET_ASIDE_TYPES } from '../reconciliation-eligibility.js';

/**
 * M2.4 plan §3.5, the guard: every place that queries one of the four tables whose records can be set aside, with what
 * it does with a set-aside record. Adding or removing a query site fails this test until the register says what the new
 * site does. "excludes" sites have a behaviour test in test/duplicate-set-aside.e2e-spec.ts.
 *
 * Not visible to the scan, and handled elsewhere: the table-generic readers (the findings input reader, which excludes;
 * record revisions and export, which include) and set-aside.ts's own delegate, the only writer of the link.
 */
type Treatment = 'excludes' | 'includes, marked' | 'unaffected: nothing is counted or shown from the record' | 'the link itself';

const UNAFFECTED = 'unaffected: nothing is counted or shown from the record';
const REGISTER: Record<string, [number, Treatment]> = {
  // M8.3 stage D: only the time of her latest record counts as a sign of use; a record set aside is still her use
  'check-ins/check-in-inactivity.service.ts sql CycleRecord': [1, UNAFFECTED],
  'check-ins/check-in-inactivity.service.ts sql Measurement': [1, UNAFFECTED],
  'check-ins/check-in-inactivity.service.ts sql SymptomEntry': [1, UNAFFECTED],
  'cycle-analytics/cycle-analytics.service.ts cycleRecord.findMany': [1, 'excludes'],
  'lifestyle-summary/goal-progress.service.ts cycleRecord.count': [1, 'excludes'],
  'lifestyle-summary/goal-progress.service.ts symptomEntry.count': [1, 'excludes'],
  'cycle-calendar/cycle-calendar.service.ts cycleRecord.findFirst': [2, 'excludes'],
  'cycle-calendar/cycle-calendar.service.ts cycleRecord.findMany': [2, 'excludes'],
  'cycle-calendar/cycle-calendar.service.ts symptomEntry.findMany': [1, 'excludes'],
  'wrap/wrap.service.ts symptomEntry.findMany': [1, 'excludes'],
  'wrap/wrap.service.ts cycleRecord.findMany': [1, 'excludes'],
  'wrap/wrap.service.ts laboratoryResult.findMany': [1, 'excludes'],
  'cycle-predictions/cycle-predictions.service.ts cycleRecord.findFirst': [1, UNAFFECTED],
  'cycle-predictions/first-estimate.service.ts cycleRecord.findMany': [1, 'excludes'],
  'cycle-predictions/phase-estimate.service.ts cycleRecord.findFirst': [1, 'excludes'],
  'cycle-records/cycle-records.service.ts cycleRecord.findMany': [1, 'includes, marked'],
  'cycle-records/cycle-records.service.ts cycleRecord.findUnique': [3, 'includes, marked'],
  'cycle-records/cycle-records.service.ts sql CycleRecord': [2, UNAFFECTED],
  // the loaders mark set-aside records, and the list and the decision refuse every pair that holds one
  'pmdd/pmdd-day-view.ts cycleRecord.findMany': [1, 'excludes'],
  // M11.4 stage D: her values side by side leave set-aside records out and say so (health-comparison.e2e-spec.ts)
  // M11.5 stage B2: a reminder day is counted from her latest period that is not set aside (logging-reminders.e2e-spec.ts)
  'logging-reminders/logging-reminders.service.ts cycleRecord.findFirst': [1, 'excludes'],
  // M11.6 stage R3: whether she is still searched; a period set aside is not one since her stated date
  'pattern-discovery/eligibility.ts cycleRecord.findMany': [1, 'excludes'],
  // H3: her pregnancy overview shows her own weight, blood pressure, glucose and symptoms of the pregnancy and leaves out what is set aside
  'pregnancy-tools/pregnancy-overview.service.ts measurement.findMany': [1, 'excludes'],
  'appointments/visit-preparation.service.ts measurement.findMany': [1, 'excludes'],
  'appointments/visit-preparation.service.ts symptomEntry.findMany': [1, 'excludes'],
  'postpartum/postpartum-overview.service.ts symptomEntry.findMany': [1, 'excludes'],
  'pregnancy-tools/pregnancy-overview.service.ts symptomEntry.findMany': [1, 'excludes'],
  'health-analytics/comparison.service.ts cycleRecord.findMany': [1, 'excludes'],
  'health-analytics/comparison.service.ts measurement.findMany': [1, 'excludes'],
  'health-analytics/comparison.service.ts symptomEntry.findMany': [1, 'excludes'],
  'fertility/fertility-records.service.ts laboratoryResult.count': [1, UNAFFECTED],
  'fertility/fertility.service.ts cycleRecord.findMany': [1, 'excludes'],
  'duplicates/duplicate-sources.ts cycleRecord.findMany': [1, 'excludes'],
  'duplicates/duplicate-sources.ts laboratoryResult.findMany': [1, 'excludes'],
  'duplicates/duplicate-sources.ts measurement.findMany': [1, 'excludes'],
  'duplicates/duplicate-sources.ts symptomEntry.findMany': [1, 'excludes'],
  'duplicates/set-aside.ts measurement.findMany': [1, 'the link itself'],
  'health-timeline/health-timeline.query.ts sql CycleRecord': [2, 'excludes'],
  'health-timeline/health-timeline.query.ts sql LaboratoryResult': [2, 'excludes'],
  'health-timeline/health-timeline.query.ts sql Measurement': [1, 'excludes'],
  // two entry queries exclude; three are the "same symptom as this one" filter term, which only selects among them
  'health-timeline/health-timeline.query.ts sql SymptomEntry': [5, 'excludes'],
  'health-timeline/health-timeline.service.ts sql CycleRecord': [1, 'the link itself'],
  'health-timeline/health-timeline.service.ts sql LaboratoryResult': [1, 'the link itself'],
  'health-timeline/health-timeline.service.ts sql Measurement': [1, 'the link itself'],
  'health-timeline/health-timeline.service.ts sql SymptomEntry': [1, 'the link itself'],
  'idempotency/idempotency.service.ts cycleRecord.count': [1, UNAFFECTED],
  'idempotency/idempotency.service.ts measurement.count': [2, UNAFFECTED],
  'idempotency/idempotency.service.ts symptomEntry.count': [1, UNAFFECTED],
  // M5.5 stage B: her history, one test over time and panels leave set-aside results out (tested in laboratory-history.e2e-spec.ts)
  'laboratory-results/lab-history.service.ts laboratoryResult.findMany': [3, 'excludes'],
  'laboratory-results/lab-history.service.ts sql LaboratoryResult': [1, 'excludes'],
  'laboratory-results/laboratory-results.service.ts laboratoryResult.findMany': [1, 'includes, marked'],
  // M5.5 stage C: the profile summary's count of her results leaves set-aside ones out
  'medical-documents/medical-documents.service.ts laboratoryResult.count': [1, 'excludes'],
  'laboratory-results/laboratory-results.service.ts laboratoryResult.findUnique': [2, 'includes, marked'],
  'laboratory-results/laboratory-results.service.ts sql LaboratoryResult': [1, UNAFFECTED],
  // own list, shared list, detail and blood pressure
  'measurements/measurements.service.ts measurement.findFirst': [1, 'the link itself'],
  'measurements/measurements.service.ts measurement.findMany': [2, 'includes, marked'],
  'measurements/measurements.service.ts measurement.findUnique': [3, 'includes, marked'],
  'measurements/measurements.service.ts sql Measurement': [6, 'includes, marked'],
  'medications/medication-reactions.service.ts symptomEntry.findFirst': [1, UNAFFECTED],
  'onboarding/onboarding.service.ts cycleRecord.count': [1, UNAFFECTED],
  'reproductive-analysis/cycle-patterns.analysis.ts readTable CycleRecord': [1, 'excludes'],
  'reproductive-analysis/cycle-prediction.analysis.ts readTable CycleRecord': [1, 'excludes'],
  'reproductive-analysis/fertility-estimate.analysis.ts readTable CycleRecord': [1, 'excludes'],
  'reproductive-observations/reproductive-observations.service.ts cycleRecord.findFirst': [1, UNAFFECTED],
  'migraine/migraine-episodes.service.ts sql SymptomEntry': [1, 'excludes'], // M10.3: only a headache not set aside can be marked
  'migraine/migraine-monthly.analysis.ts readTable SymptomEntry': [1, 'excludes'], // M10.3: the findings reader never hands over a set-aside record
  'menopause/menopause-monthly.analysis.ts readTable CycleRecord': [1, 'excludes'], // M10.9: the findings reader never hands over a set-aside record
  'menopause/menopause-monthly.analysis.ts readTable Measurement': [1, 'excludes'],
  'menopause/menopause-monthly.analysis.ts readTable SymptomEntry': [1, 'excludes'],
  'pain/pain-details.service.ts sql SymptomEntry': [1, 'excludes'], // M10.6/M10.7: details only on a record not set aside
  'pain/pain-monthly.analysis.ts readTable CycleRecord': [1, 'excludes'], // M10.6/M10.7: the findings reader never hands over a set-aside record
  'pain/pain-monthly.analysis.ts readTable SymptomEntry': [1, 'excludes'],
  'pain/pain-page-details.ts symptomEntry.findMany': [1, 'includes, marked'],
  'pain/pain-page-details.ts cycleRecord.findMany': [1, 'excludes'],
  'pcos/pcos-monthly.analysis.ts readTable CycleRecord': [1, 'excludes'], // M10.4: the findings reader never hands over a set-aside record
  'pcos/pcos-monthly.analysis.ts readTable Measurement': [1, 'excludes'],
  'pcos/pcos-monthly.analysis.ts readTable SymptomEntry': [1, 'excludes'],
  'pcos/skin-hair.service.ts sql SymptomEntry': [1, 'excludes'],
  'thyroid/thyroid-monthly.analysis.ts readTable Measurement': [1, 'excludes'], // M10.5: the findings reader never hands over a set-aside record
  'thyroid/thyroid-monthly.analysis.ts readTable SymptomEntry': [1, 'excludes'],
  'symptom-entries/symptom-entries.service.ts sql SymptomEntry': [2, UNAFFECTED],
  'symptom-entries/symptom-entries.service.ts symptomEntry.findMany': [1, 'includes, marked'],
  'symptom-entries/symptom-entries.service.ts symptomEntry.findUnique': [3, 'includes, marked'],
};

const SOURCE = join(import.meta.dirname, '../../..');
const PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/\.(cycleRecord|symptomEntry|measurement|laboratoryResult)\s*\.\s*(find\w*|count|aggregate|groupBy)\(/g, (m) => `${m[1]}.${m[2]}`],
  [/\b(?:FROM|JOIN)\s+"(CycleRecord|SymptomEntry|Measurement|LaboratoryResult)"/g, (m) => `sql ${m[1]}`],
  [/readTable\('(CycleRecord|SymptomEntry|Measurement|LaboratoryResult)'/g, (m) => `readTable ${m[1]}`],
];

function sites(directory: string, found: Record<string, number> = {}): Record<string, number> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'generated' && entry.name !== '__tests__') sites(path, found);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      const text = readFileSync(path, 'utf8');
      for (const [pattern, name] of PATTERNS) {
        for (const match of text.matchAll(pattern)) {
          const key = `${relative(join(SOURCE, 'modules'), path)} ${name(match)}`;
          found[key] = (found[key] ?? 0) + 1;
        }
      }
    }
  }
  return found;
}

describe('set-aside records: readers and eligibility (M2.4)', () => {
  it('every query of the four tables is registered with what it does with a set-aside record', () => {
    expect(sites(SOURCE)).toEqual(Object.fromEntries(Object.entries(REGISTER).map(([key, [count]]) => [key, count])));
  });

  it('eligibility is its own short list: a detection rule never makes a type eligible', () => {
    expect([...SET_ASIDE_TYPES]).toEqual(['PERIOD', 'SYMPTOM', 'MEASUREMENT', 'LABORATORY_RESULT']);
    for (const type of SET_ASIDE_TYPES) expect(DUPLICATE_TYPES).toContain(type);
    expect(DUPLICATE_TYPES.length).toBeGreaterThan(SET_ASIDE_TYPES.length);
  });
});
