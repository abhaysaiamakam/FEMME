/**
 * The draft dating rules (M12.2, D3). **DRAFT, not clinically reviewed.** Every clinical value a pregnancy date or week is worked
 * out from lives here and nowhere else, each with its source. A clinician approves this file, or changes it, through M3.5; until
 * then every response that uses it says so. No source below has had its page opened: each is a search result, to be read in full
 * before approval (`pageRead: false`).
 */
export type RuleSourceKey = 'NHS_DUE_DATE' | 'GOV_JE_DUE_DATE' | 'NHS_WEEK_BY_WEEK' | 'ACOG_CO700' | 'ACOG_CO579' | 'IVF_CALCULATORS' | 'ENGINEERING';

export interface RuleSource {
  title: string;
  publisher: string;
  url: string | null;
  pageRead: boolean;
  strength: 'GUIDELINE' | 'SECONDARY' | 'WEAK' | 'NONE';
}

export const RULE_SOURCES: Readonly<Record<RuleSourceKey, RuleSource>> = {
  NHS_DUE_DATE: { title: 'Due date calculator', publisher: 'NHS', url: 'https://www.nhs.uk/pregnancy/finding-out/due-date-calculator/', pageRead: false, strength: 'GUIDELINE' },
  GOV_JE_DUE_DATE: { title: 'Working out your due date', publisher: 'Government of Jersey', url: 'https://gov.je/Health/PregnancyAndBirth/YourPregnancy/Pages/DueDateCalculator.aspx', pageRead: false, strength: 'SECONDARY' },
  NHS_WEEK_BY_WEEK: { title: 'Pregnancy week by week: weeks 1 to 12, 13 to 27, 28 to 40 plus', publisher: 'NHS', url: 'https://www.nhs.uk/pregnancy/week-by-week/1-to-12/', pageRead: false, strength: 'GUIDELINE' },
  ACOG_CO700: { title: 'Committee Opinion No. 700: Methods for Estimating the Due Date (May 2017)', publisher: 'American College of Obstetricians and Gynecologists', url: 'https://pubmed.ncbi.nlm.nih.gov/28426621/', pageRead: false, strength: 'GUIDELINE' },
  ACOG_CO579: { title: 'Committee Opinion No. 579: Definition of Term Pregnancy (November 2013)', publisher: 'ACOG and SMFM', url: 'https://pubmed.ncbi.nlm.nih.gov/24150030/', pageRead: false, strength: 'GUIDELINE' },
  IVF_CALCULATORS: { title: 'IVF due date calculators (day 3 and day 5 transfers)', publisher: 'several clinic and calculator sites', url: 'https://www.sdfertility.com/post/how-to-calculate-due-date-from-embryo-transfer-date', pageRead: false, strength: 'WEAK' },
  ENGINEERING: { title: 'An engineering limit, not a clinical value', publisher: 'FEMME engineers', url: null, pageRead: false, strength: 'NONE' },
};

export interface DiscrepancyBand {
  /** The band covers gestational ages up to this many days (inclusive); null means no upper end. */
  upToDays: number | null;
  /** A difference of more than this many days between two bases is noted (never acted on). */
  moreThanDays: number;
}

export const PREGNANCY_DATING_RULES = {
  version: 'pregnancy-dating-rules/0.1.0-draft',
  status: 'DRAFT' as const,
  reviewed: false as const,
  notice: 'Draft values, not clinically reviewed. An estimate: your clinician\'s dating comes first.',
  values: {
    /** Days from the first day of the last period to the due date. */
    gestationDaysFromLastPeriod: { value: 280, source: 'NHS_DUE_DATE' as RuleSourceKey, also: 'GOV_JE_DUE_DATE' as RuleSourceKey },
    /** Days from fertilisation to the due date; an embryo's age at transfer is taken off it. */
    gestationDaysFromFertilisation: { value: 266, source: 'IVF_CALCULATORS' as RuleSourceKey },
    /** The ages of an embryo at transfer, in days, that are accepted. */
    embryoAgeDays: { min: 3, max: 7, source: 'IVF_CALCULATORS' as RuleSourceKey },
    /** The first day of the second and of the third trimester, counted from day 0 (the first day of the last period). */
    secondTrimesterFromDay: { value: 91, source: 'NHS_WEEK_BY_WEEK' as RuleSourceKey },
    thirdTrimesterFromDay: { value: 196, source: 'NHS_WEEK_BY_WEEK' as RuleSourceKey },
    /** From this many days the pregnancy is beyond the usual length and is described so (42 weeks 0 days). */
    beyondUsualFromDay: { value: 294, source: 'ACOG_CO579' as RuleSourceKey },
    /** From this many days an ongoing pregnancy's dating is refused as implausible (44 weeks). */
    implausibleFromDay: { value: 308, source: 'ENGINEERING' as RuleSourceKey },
    /** A clinician's due date for an ongoing pregnancy may be this many days before today, and up to the length of a pregnancy after (a later one would put day 0 in the future). */
    dueDateDaysBeforeToday: { value: 28, source: 'ENGINEERING' as RuleSourceKey },
    /** The most dating entries one pregnancy may hold. */
    maxEntriesPerPregnancy: { value: 20, source: 'ENGINEERING' as RuleSourceKey },
    /** When two bases differ by more than this (by the age on the later one), the difference is noted, never acted on. */
    discrepancyBands: {
      value: [
        { upToDays: 62, moreThanDays: 5 },
        { upToDays: 97, moreThanDays: 7 },
        { upToDays: 111, moreThanDays: 7 },
        { upToDays: 153, moreThanDays: 10 },
        { upToDays: 195, moreThanDays: 14 },
        { upToDays: null, moreThanDays: 21 },
      ] as readonly DiscrepancyBand[],
      source: 'ACOG_CO700' as RuleSourceKey,
    },
  },
} as const;

/**
 * The standard week markers (M12.2, D5): structural points only, worked out from the week, never stored and never on her timeline.
 * They describe where in a pregnancy she is by the definitions in the sources; they say nothing about the baby or her health.
 */
export interface WeekMarker {
  atDay: number;
  label: string;
  source: RuleSourceKey;
}

export const STANDARD_MARKERS: readonly WeekMarker[] = [
  { atDay: 91, label: 'The second trimester begins (week 13)', source: 'NHS_WEEK_BY_WEEK' },
  { atDay: 196, label: 'The third trimester begins (week 28)', source: 'NHS_WEEK_BY_WEEK' },
  { atDay: 259, label: 'Early term begins (37 weeks 0 days)', source: 'ACOG_CO579' },
  { atDay: 273, label: 'Full term begins (39 weeks 0 days)', source: 'ACOG_CO579' },
  { atDay: 287, label: 'Late term begins (41 weeks 0 days)', source: 'ACOG_CO579' },
  { atDay: 294, label: 'Post-term begins (42 weeks 0 days)', source: 'ACOG_CO579' },
];

export type PregnancyDatingRules = typeof PREGNANCY_DATING_RULES;

/** What every response carries about the rules it used. */
export const rulesMarker = () => ({ version: PREGNANCY_DATING_RULES.version, status: PREGNANCY_DATING_RULES.status, reviewed: PREGNANCY_DATING_RULES.reviewed, notice: PREGNANCY_DATING_RULES.notice });
