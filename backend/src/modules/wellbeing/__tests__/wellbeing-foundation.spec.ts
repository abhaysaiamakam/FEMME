import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DATA_USE_POLICY, isDataUsePermitted } from '../../access-control/constants/data-use-policy.js';
import { ACCESS_PURPOSES, type AccessPurpose } from '../../access-control/constants/access-purposes.js';
import { VOCABULARIES } from '../../vocabularies/vocabularies.js';
import { TERM_CODE, VOCABULARY_KEY } from '../../vocabularies/vocabulary.types.js';
import { normaliseTermText } from '../../vocabularies/vocabulary-registry.js';
import { BODY_AREA_ROWS } from '../body-areas.js';
import { ACTIVITY_EFFORTS, MEAL_TYPES, WELLBEING_VOCABULARIES } from '../wellbeing-lists.js';
import { WELLBEING_PRIVACY } from '../wellbeing-privacy.js';
import { RATING_SCALES } from '../wellbeing-scales.js';

/** Words that would turn a label into a judgement, a grade, advice or a diagnosis. */
const JUDGEMENT = /\b(normal|abnormal|healthy|unhealthy|good food|bad|junk|cheat|guilt|should|must|target|goal|calorie|diet|overweight|risk|disorder|depress\w*|anxiety|diagnos\w*)\b/i;

describe('the M10.1 lists', () => {
  it('are served exactly as approved at the stage A gate, with no alcohol among the drinks (G1, G2)', () => {
    const served = VOCABULARIES.map((vocabulary) => vocabulary.key);
    for (const list of WELLBEING_VOCABULARIES) expect(served, list.key).toContain(list.key);
    expect(Object.fromEntries(WELLBEING_VOCABULARIES.map((list) => [list.key, list.terms.map((item) => item.code)]))).toEqual({
      'activity-kind': ['WALKING', 'RUNNING', 'CYCLING', 'SWIMMING', 'YOGA', 'STRENGTH', 'DANCING', 'SPORT', 'HOUSEHOLD_OR_WORK', 'OTHER'],
      'food-category': ['GRAINS', 'PULSES', 'VEGETABLES', 'FRUIT', 'DAIRY', 'EGGS', 'MEAT', 'FISH', 'NUTS_AND_SEEDS', 'OTHER'],
      'drink-kind': ['WATER', 'TEA', 'COFFEE', 'MILK_DRINK', 'JUICE', 'SOFT_DRINK', 'OTHER'],
      // Version 3 (W14, 2026-12-25) adds the areas of the body map after them, checked on their own below.
      // Version 2: five places added by the M10.6/M10.7 plan (approved 2026-12-13); the ten M10.1 places are unchanged.
      'pain-location': ['HEAD', 'BREASTS', 'UPPER_ABDOMEN', 'LOWER_ABDOMEN', 'PELVIS', 'LOWER_BACK', 'LEGS', 'LEFT_PELVIS', 'RIGHT_PELVIS', 'GROIN', 'BUTTOCKS', 'RECTUM', 'JOINTS', 'WHOLE_BODY', 'OTHER', ...BODY_AREA_ROWS.map(([code]) => code)],
    });
  });

  it('are well formed: unique keys and codes, no spelling claimed twice, marked not clinically reviewed', () => {
    expect(new Set(WELLBEING_VOCABULARIES.map((list) => list.key)).size).toBe(WELLBEING_VOCABULARIES.length);
    for (const list of WELLBEING_VOCABULARIES) {
      expect(list.key).toMatch(VOCABULARY_KEY);
      expect(list.reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
      const codes = list.terms.map((item) => item.code);
      expect(new Set(codes).size, list.key).toBe(codes.length);
      for (const code of codes) expect(code, list.key).toMatch(TERM_CODE);
      const spellings = list.terms.flatMap((item) => [item.display, ...(item.synonyms ?? [])].map(normaliseTermText));
      expect(new Set(spellings).size, list.key).toBe(spellings.length);
      expect(codes, list.key).toContain('OTHER');
    }
    expect(MEAL_TYPES).toContain('OTHER');
    expect(ACTIVITY_EFFORTS).toHaveLength(3);
  });

  it('hold only labels: no judgement, target, advice or diagnosis in any text', () => {
    const texts = [
      ...WELLBEING_VOCABULARIES.flatMap((list) => [list.title, ...list.terms.flatMap((item) => [item.display, ...(item.synonyms ?? [])])]),
      ...Object.values(RATING_SCALES).flatMap((scale) => [scale.lowest, scale.highest]),
      ...MEAL_TYPES,
      ...ACTIVITY_EFFORTS,
    ];
    expect(texts.filter((text) => JUDGEMENT.test(text))).toEqual([]);
  });

  it('give each rating scale its range and words for the two ends only, never an interpretation', () => {
    expect(Object.values(RATING_SCALES).map((scale) => [scale.key, scale.min, scale.max])).toEqual([['mood', 1, 5], ['energy', 1, 5], ['fatigue', 1, 5], ['pain', 0, 10]]);
    for (const scale of Object.values(RATING_SCALES)) {
      expect(Object.keys(scale).sort()).toEqual(['highest', 'key', 'lowest', 'max', 'min', 'reviewStatus']);
    }
  });
});

describe('M10.1 privacy rules (D5, D6)', () => {
  it('shares nothing from the journal, and keeps mood apart from diet and sleep', () => {
    expect(WELLBEING_PRIVACY.JournalEntry).toMatchObject({ scope: null, onSharedTimeline: false });
    expect(WELLBEING_PRIVACY.WellbeingCheckIn.scope).toBe('WELLBEING');
    for (const name of ['SleepEntry', 'ActivityEntry', 'FoodEntry', 'HydrationEntry'] as const) expect(WELLBEING_PRIVACY[name].scope, name).toBe('LIFESTYLE');
    // M14.5 D5 (ADR-112): no record is a findings input, and only the journal's words stay out of FEMME AI
    // H1 (ADR-117): sleep, activity and wellbeing check-ins are findings inputs only under her separate LIFESTYLE_INSIGHTS choice; the rest never are
    for (const [table, rule] of Object.entries(WELLBEING_PRIVACY)) expect(rule, table).toMatchObject({ findingsInput: ['SleepEntry', 'ActivityEntry', 'WellbeingCheckIn'].includes(table), aiExcluded: table === 'JournalEntry' });
  });

  it('allows only her own use, an explicit clinical share and FEMME AI under her own category consent (M14.5 D5, ADR-112)', () => {
    // H1 (ADR-117): and her own separate LIFESTYLE_INSIGHTS choice, the only purpose that may use them to state an association
    const allowed = ['PERSONAL_HEALTH_MANAGEMENT', 'CLINICAL_CARE', 'AI_HEALTH_ASSISTANCE', 'LIFESTYLE_INSIGHTS'];
    for (const scope of ['LIFESTYLE', 'WELLBEING'] as const) {
      expect(DATA_USE_POLICY[scope]!.allowedPurposes).toEqual(allowed);
      // what stays forbidden for every purpose: findings, diagnosis, creating or changing a condition
      expect(DATA_USE_POLICY[scope]!.forbiddenUses).toEqual(expect.arrayContaining(['FINDING_GENERATION', 'DIAGNOSTIC_EVIDENCE', 'CONDITION_CREATION', 'CONDITION_CHANGE']));
      // the one exception, and nothing else: diagnosis and condition changes are never allowed for any purpose
      expect(DATA_USE_POLICY[scope]!.usesAllowedFor).toEqual({ LIFESTYLE_INSIGHTS: ['FINDING_GENERATION'] });
      for (const purpose of Object.keys(ACCESS_PURPOSES) as AccessPurpose[]) {
        expect(isDataUsePermitted([scope], purpose), `${scope} ${purpose}`).toBe(allowed.includes(purpose));
      }
    }
  });
});

describe('who reads the M10.1 records (G4: no findings, no AI)', () => {
  it('is only their own module, idempotent retries, the staleness list, her calendar and her timeline', () => {
    const src = join(import.meta.dirname, '../../..');
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return name === 'generated' || name === '__tests__' ? [] : files(path);
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
      });
    const access = /\.(sleepEntry|activityEntry|foodEntry|hydrationEntry|wellbeingCheckIn|journalEntry)\.|['"](SleepEntry|ActivityEntry|FoodEntry|HydrationEntry|WellbeingCheckIn|JournalEntry)['"]/;
    const readers = files(src)
      .filter((file) => access.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(src.length + 1))
      .filter((file) => !file.startsWith('modules/wellbeing/'))
      .sort();
    // findings.constants only lists them for staleness; an analysis that reads one would appear here.
    expect(readers).toEqual([
      // M13.5: the one file that names the tables a confirmed draft becomes; it reads nothing (the confirm path is in ai-drafts.service)
      'modules/ai-logging/ai-draft-writers.ts',
      // M13.10 wave 4: a correction of what she confirmed in the last 24 hours names the record (table) and changes it through the record's own update, for her own record only; nothing is analysed
      'modules/ai-logging/ai-drafts.service.ts',
      'modules/ai-logging/ai-log-correction.ts',
      // M14.5 D5 (ADR-112): the pure builders of FEMME AI's wellness facts name the kinds (counts and levels only, never notes or descriptions); the reading goes through the records' own services
      // H5 E3: the same for the lifestyle summaries (it names the tables its counted records point at; the counting is the lifestyle-summary services', through the records' own services)
      'modules/ai-orchestrator/ai-lifestyle-summary-facts.ts',
      'modules/ai-orchestrator/ai-platform-journey.ts',
      // steps (owner approved 2026-12-23): on her yes, a day her phone counted becomes her activity entry; it reads only to avoid adding it twice
      'modules/behaviour/behaviour.service.ts',
      // her own condition module page and report (M10.2, plan §6): owner only, no analysis and no journal
      'modules/condition-modules/condition-records.service.ts',
      // H1 (ADR-117): the cross-condition registry names the three tables it reads under her separate LIFESTYLE_INSIGHTS choice, by explicit columns, with no note
      'modules/cross-condition/domain-registry.ts',
      // her own calendar (M7.4): owner only, ratings without notes
      'modules/cycle-calendar/cycle-calendar.service.ts',
      // her own list of possible duplicates (M2.4, approved D2): owner only, sleep and activity only (checked below)
      'modules/duplicates/duplicate-rules.ts',
      'modules/duplicates/duplicate-sources.ts',
      'modules/findings/findings.constants.ts',
      // her own sleep durations over a period (M11.4 D6, approved): owner only, values as entered, nothing stored or concluded
      'modules/health-analytics/comparison.service.ts',
      'modules/health-timeline/health-timeline.query.ts',
      'modules/idempotency/idempotency.service.ts',
      // "Your Year with FEMME" (owner approved 2026-12-23): counts the days she logged, for her own screen only; no finding, no AI, no note
      'modules/wrap/wrap.service.ts',
    ]);
  });
});

describe('what duplicate detection may read of the M10.1 records (M2.4)', () => {
  it('is sleep and activity only: never the journal, check-ins, food or drinks', () => {
    const folder = join(import.meta.dirname, '../../duplicates');
    const source = readFileSync(join(folder, 'duplicate-sources.ts'), 'utf8');
    expect(source).not.toMatch(/journal|wellbeingCheckIn|foodEntry|hydrationEntry|bleedingDay/i);
    expect(source).toMatch(/tx\.sleepEntry\./);
    expect(source).toMatch(/tx\.activityEntry\./);
  });
});

describe('journal text stays in the application', () => {
  it('error monitoring is not configured to record request bodies', () => {
    const module = readFileSync(join(import.meta.dirname, '../../../app.module.ts'), 'utf8');
    expect(module).toContain('ObserveModule.forRootAsync');
    expect(module).not.toMatch(/\bbody\s*:|capture\s*:/);
  });
});
