import { HEAD_AREAS, MIGRAINE_TRIGGERS, WEATHER_WORDS } from '../migraine/migraine-lists.js';
import { PAIN_FEELS } from '../pain/pain-lists.js';
import { BODY_AREAS } from '../pcos/pcos-lists.js';

/**
 * What a draft of each kind may hold (M13.5 D2, D4). One table says, for every kind: its fields and their types, which are needed
 * before it can be confirmed, which FEMME asks about when she left them out (at most three questions), and the fixed words FEMME
 * uses to ask. **Nothing here is written by a model.** A value in a draft is either a span of her own words or a code FEMME mapped
 * from them (the reader), or something she typed herself in the edit.
 */
export const DRAFT_KINDS = ['CHECK_IN_CREATE', 'CHECK_INS_PAUSE_ALL', 'MEDICATION_REMINDER', 'QUIET_HOURS', 'UNIT_PREFERENCE', 'PERSONALISATION_PREFERENCE', 'LIFESTYLE_PROFILE', 'REPRODUCTIVE_HISTORY', 'MEDICATION_SCHEDULE', 'EPISODE_MARK', 'MIGRAINE_MEDICINE', 'PAIN_MEDICINE', 'NO_HORMONAL_MEDICINES', 'PERIODS_STOPPED', 'SECTION_NONE', 'ALLERGY_ASSESSMENT', 'PREGNANCY_ENTRY', 'CORRECTION', 'HEALTH_EVENT', 'HEALTH_GOAL', 'CONDITION', 'ALLERGY', 'FAMILY_HISTORY', 'MEDICINE', 'MEDICATION_REACTION', 'CONTRACEPTION', 'LIFE_STAGE', 'ATTEMPT_DAY', 'PREGNANCY_TEST', 'TRYING_START', 'TRYING_END', 'PREGNANCY_MILESTONE', 'PREGNANCY_BODY_CHANGE', 'PREGNANCY_DATING', 'PMDD_DAY', 'SYMPTOM', 'PERIOD', 'PERIOD_END', 'BLEEDING_DAY', 'MEDICINE_DOSE', 'SLEEP', 'CHECK_IN', 'DRINK', 'WEIGHT', 'SYMPTOM_UPDATE', 'FOOD', 'ACTIVITY', 'BLOOD_PRESSURE', 'BODY_MEASUREMENT', 'FERTILITY_OBSERVATION', 'JOURNAL'] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

export type FieldType =
  | { type: 'text'; max: number }
  | { type: 'enum'; values: readonly string[] }
  | { type: 'int'; min: number; max: number }
  | { type: 'number'; min: number; max: number }
  | { type: 'bool' }
  | { type: 'codes'; values: readonly string[] }
  | { type: 'day' }
  | { type: 'partial' }
  | { type: 'time' }
  | { type: 'id' };

/** A draft's fields: flat, JSON, every value one of the types above or null. `skipped` lists what she chose not to say. */
export type DraftFields = Record<string, string | number | boolean | null | string[]>;

/** What a field holds, as she sees it in a draft. */
export type FieldValue = string | number | boolean | string[];

export const SEVERITIES = ['MILD', 'MODERATE', 'SEVERE', 'VERY_SEVERE'] as const;
export const INTENSITIES = ['SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY'] as const;
export const SLEEP_QUALITIES = ['POOR', 'FAIR', 'GOOD'] as const;
export const CHECK_IN_KINDS = ['MOOD', 'ENERGY', 'FATIGUE', 'STRESS'] as const;
export const STRESS_LEVELS = ['LOW', 'MODERATE', 'HIGH'] as const;
export const DOSE_STATUSES = ['TAKEN', 'SKIPPED', 'MISSED'] as const;
export const VOLUME_UNITS = ['mL', 'L', 'fl oz'] as const;
export const WEIGHT_UNITS = ['kg', 'lb'] as const;
export const EVENT_TYPES = ['APPOINTMENT', 'PROCEDURE', 'TREATMENT', 'HOSPITAL_ADMISSION', 'OTHER'] as const;
export const ALLERGY_CATEGORIES = ['DRUG', 'FOOD', 'ENVIRONMENTAL', 'INSECT', 'LATEX', 'OTHER'] as const;
export const ALLERGY_SEVERITIES = ['MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING'] as const;
export const ALLERGY_ASSERTIONS = ['SUSPECTED', 'REACTION_REPORTED'] as const;
export const RELATIVES = ['MOTHER', 'FATHER', 'SISTER', 'BROTHER', 'DAUGHTER', 'SON', 'MATERNAL_GRANDMOTHER', 'MATERNAL_GRANDFATHER', 'PATERNAL_GRANDMOTHER', 'PATERNAL_GRANDFATHER', 'AUNT', 'UNCLE', 'COUSIN', 'OTHER'] as const;
export const CONTRACEPTION_METHODS = ['COMBINED_PILL', 'PROGESTOGEN_ONLY_PILL', 'HORMONAL_IUD', 'COPPER_IUD', 'IMPLANT', 'INJECTION', 'PATCH', 'VAGINAL_RING', 'CONDOM', 'DIAPHRAGM', 'FERTILITY_AWARENESS', 'STERILISATION', 'EMERGENCY', 'OTHER'] as const;
export const LIFE_STAGE_CODES = ['TRACKING', 'CONCEIVING', 'PREGNANT', 'PREGNANCY_ENDED', 'POSTPARTUM', 'MOTHERHOOD', 'PERIMENOPAUSE', 'MENOPAUSE'] as const;
/** The kinds that are actions on a reminder or a setting, not a record (M13.6): each needs a confirmation token, and each is in the tool policy. */
export const ACTION_KINDS: ReadonlySet<DraftKind> = new Set<DraftKind>(['CHECK_IN_CREATE', 'CHECK_INS_PAUSE_ALL', 'MEDICATION_REMINDER', 'QUIET_HOURS', 'UNIT_PREFERENCE', 'PERSONALISATION_PREFERENCE']);
/** The experience preferences she may set by chat (M14.5): arrangement only, never anything about her health or her permissions. */
export const CHAT_PREFERENCE_KEYS = ['dashboard.layout', 'view.density', 'entry.simplified', 'adaptation.mode', 'proactive.master', 'proactive.discreet', 'proactive.digestEvery'] as const;
export const TRACKING_KINDS = ['BASAL_TEMPERATURE', 'OVULATION_TEST', 'SYMPTOMS', 'MOOD', 'SLEEP', 'HYDRATION'] as const;
export const ACTIVITY_LEVELS = ['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'VERY_ACTIVE'] as const;
export const DIET_PATTERNS = ['OMNIVORE', 'VEGETARIAN', 'VEGAN', 'PESCATARIAN', 'OTHER'] as const;
export const SMOKING_STATUSES = ['NEVER', 'FORMER', 'CURRENT'] as const;
export const ALCOHOL_USES = ['NONE', 'OCCASIONAL', 'WEEKLY', 'DAILY'] as const;
export const OCCUPATION_STRESS = ['LOW', 'MODERATE', 'HIGH'] as const;
export const MEDICINE_RESPONSES = ['HELPED', 'HELPED_A_LITTLE', 'DID_NOT_HELP', 'NOT_SURE'] as const;
export const NONE_SECTIONS = ['ALLERGIES', 'MEDICAL_HISTORY', 'PREGNANCIES', 'CONTRACEPTION', 'FAMILY_HISTORY'] as const;
export const PREGNANCY_OUTCOMES = ['LIVE_BIRTH', 'STILLBIRTH', 'MISCARRIAGE', 'ECTOPIC', 'MOLAR', 'TERMINATION', 'OTHER'] as const;
export const DELIVERY_MODES = ['VAGINAL', 'ASSISTED_VAGINAL', 'CAESAREAN'] as const;
export const TEST_RESULTS = ['POSITIVE', 'NEGATIVE', 'INVALID', 'UNCLEAR'] as const;
export const TRYING_ENDINGS = ['PAUSED', 'PREGNANT', 'STOPPED', 'OTHER'] as const;
export const BODY_CHANGE_CATEGORIES = ['SKIN', 'HAIR', 'BREASTS', 'BELLY', 'SWELLING', 'BACK_AND_HIPS', 'ENERGY', 'OTHER'] as const;
export const DATING_BASES = ['LAST_PERIOD', 'ULTRASOUND', 'IVF_TRANSFER', 'CLINICIAN_DUE_DATE'] as const;
export const DAILY_LEVELS = ['NONE', 'A_LITTLE', 'QUITE_A_LOT', 'SEVERE'] as const;
export const DAILY_IMPACTS = ['NONE', 'SOME', 'A_LOT', 'STOPPED_ME'] as const;
export const PMDD_ITEMS = ['irritability', 'anxiety', 'lowMood', 'dayAffected', 'lifeAffected'] as const;
const codesOf = (vocabulary: { terms: ReadonlyArray<{ code: string }> }) => vocabulary.terms.map((term) => term.code);
export const HEAD_AREA_CODES = codesOf(HEAD_AREAS);
export const TRIGGER_CODES = codesOf(MIGRAINE_TRIGGERS);
export const WEATHER_CODES = codesOf(WEATHER_WORDS);
export const PAIN_FEEL_CODES = codesOf(PAIN_FEELS);
export const SKIN_AREA_CODES = codesOf(BODY_AREAS);
export const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK', 'OTHER'] as const;
export const EFFORTS = ['LIGHT', 'MODERATE', 'VIGOROUS'] as const;
/** What the body measurements she may say are (blood pressure and weight have their own kinds). */
export const BODY_MEASURES = ['HEIGHT', 'BODY_TEMPERATURE', 'BLOOD_GLUCOSE', 'HEART_RATE'] as const;
export const BODY_UNITS = ['cm', 'm', 'in', '°C', '°F', 'mg/dL', 'mmol/L', 'bpm'] as const;
export const FERTILITY_TYPES = ['CERVICAL_MUCUS', 'OVULATION_TEST', 'BASAL_BODY_TEMPERATURE'] as const;
export const FERTILITY_RESULTS = ['DRY', 'STICKY', 'CREAMY', 'WATERY', 'EGG_WHITE', 'POSITIVE', 'NEGATIVE', 'INVALID', 'INCONCLUSIVE'] as const;
export const TEMPERATURE_UNITS = ['CELSIUS', 'FAHRENHEIT'] as const;
export const TEMPERATURE_METHODS = ['ORAL', 'VAGINAL', 'RECTAL', 'WEARABLE', 'OTHER'] as const;
/** Which results belong to which fertility observation. */
export const RESULTS_OF: Readonly<Record<string, readonly string[]>> = {
  CERVICAL_MUCUS: ['DRY', 'STICKY', 'CREAMY', 'WATERY', 'EGG_WHITE'],
  OVULATION_TEST: ['POSITIVE', 'NEGATIVE', 'INVALID', 'INCONCLUSIVE'],
  BASAL_BODY_TEMPERATURE: [],
};
/** The units each body measurement is recorded in. */
export const UNITS_OF: Readonly<Record<string, readonly string[]>> = {
  HEIGHT: ['cm', 'm', 'in'], BODY_TEMPERATURE: ['°C', '°F'], BLOOD_GLUCOSE: ['mg/dL', 'mmol/L'], HEART_RATE: ['bpm'],
};

export interface KindSpec {
  label: string;
  fields: Record<string, FieldType>;
  /** Needed before it can be confirmed. A day or time she skips is written as "not known" where the record allows that. */
  required: readonly string[];
  /** Asked, in this order, when missing. Never more than MAX_QUESTIONS in all. */
  ask: readonly string[];
  /** The kinds of record that may leave a day or time as "not known" when she skips it (the form allows the same). */
  unknownOk?: readonly string[];
  /** Shown but never changed by an edit: which of her records an update is about. */
  readOnly?: readonly string[];
}

/** The kinds a draft can be confirmed into: a new record, or a change to one of hers that FEMME found (a period's end, a symptom that is over). */
export const CONFIRMABLE: ReadonlySet<DraftKind> = new Set(['CHECK_IN_CREATE', 'CHECK_INS_PAUSE_ALL', 'MEDICATION_REMINDER', 'QUIET_HOURS', 'UNIT_PREFERENCE', 'PERSONALISATION_PREFERENCE', 'LIFESTYLE_PROFILE', 'REPRODUCTIVE_HISTORY', 'MEDICATION_SCHEDULE', 'EPISODE_MARK', 'MIGRAINE_MEDICINE', 'PAIN_MEDICINE', 'NO_HORMONAL_MEDICINES', 'PERIODS_STOPPED', 'SECTION_NONE', 'ALLERGY_ASSESSMENT', 'PREGNANCY_ENTRY', 'CORRECTION', 'HEALTH_EVENT', 'HEALTH_GOAL', 'CONDITION', 'ALLERGY', 'FAMILY_HISTORY', 'MEDICINE', 'MEDICATION_REACTION', 'CONTRACEPTION', 'LIFE_STAGE', 'ATTEMPT_DAY', 'PREGNANCY_TEST', 'TRYING_START', 'TRYING_END', 'PREGNANCY_MILESTONE', 'PREGNANCY_BODY_CHANGE', 'PREGNANCY_DATING', 'PMDD_DAY', 'SYMPTOM', 'PERIOD', 'BLEEDING_DAY', 'MEDICINE_DOSE', 'SLEEP', 'CHECK_IN', 'DRINK', 'WEIGHT', 'SYMPTOM_UPDATE', 'PERIOD_END', 'FOOD', 'ACTIVITY', 'BLOOD_PRESSURE', 'BODY_MEASUREMENT', 'FERTILITY_OBSERVATION', 'JOURNAL']);

/**
 * Clinical statements (M13.10 D6): something other parts of FEMME act on, not only a record of what happened. A draft of one is shown with what
 * it will change in the app and needs **two confirms**; it is never prepared from a model's pointing alone, only from FEMME's own rules.
 */
export const CLINICAL_KINDS: ReadonlySet<DraftKind> = new Set<DraftKind>(['LIFESTYLE_PROFILE', 'REPRODUCTIVE_HISTORY', 'MEDICATION_SCHEDULE', 'NO_HORMONAL_MEDICINES', 'PERIODS_STOPPED', 'SECTION_NONE', 'ALLERGY_ASSESSMENT', 'PREGNANCY_ENTRY', 'PREGNANCY_DATING', 'CONDITION', 'ALLERGY', 'FAMILY_HISTORY', 'MEDICINE', 'MEDICATION_REACTION', 'CONTRACEPTION', 'LIFE_STAGE']);
export const EFFECTS: Readonly<Partial<Record<DraftKind, string>>> = {
  CHECK_IN_CREATE: 'This adds a reminder that asks you to log what you chose, at the time you gave. It is a reminder to log, not health advice, and you can end it in the app at any time.',
  CHECK_INS_PAUSE_ALL: 'This turns every one of your check-in reminders off at once. Nothing you recorded changes, and you can turn each back on in the app.',
  MEDICATION_REMINDER: 'This changes only the reminder of this one medicine: whether it reminds you and how many minutes before. It does not change the medicine, its dose or its schedule, and it does not record anything as missed.',
  QUIET_HOURS: 'This changes the hours when FEMME holds your notifications. Nothing else about your notifications changes, and you can change it again in the app.',
  UNIT_PREFERENCE: 'This changes the unit your weight is shown in. Nothing you recorded is changed or converted.',
  PERSONALISATION_PREFERENCE: 'This changes only how FEMME arranges what you see (the order of your home, how much detail, simplified entry, whether FEMME may adapt by itself, and whether it points things out by itself: you can switch that off or make it quiet here, and switch it on in the app). It never hides a record, a module or a setting about your health, never changes a record, and you can undo it in your personalisation settings.',
  LIFESTYLE_PROFILE: 'This changes only the lifestyle details you said, in your lifestyle profile; everything else in it stays as it is. FEMME may use it when it looks for patterns in your records. It is what you tell FEMME, and you can change it.',
  REPRODUCTIVE_HISTORY: 'This records the age at your first period in your reproductive history. It may appear in your summaries. It is what you tell FEMME, and you can change it.',
  MEDICATION_SCHEDULE: 'This adds a daily schedule to the medicine on your list, at the times you gave, starting on the day you gave. FEMME will then remind you at those times if you have switched reminders on, and will count a dose you do not record as missed. FEMME does not choose the times, the dose or whether to take a medicine: that stays with you and the person who prescribed it.',
  NO_HORMONAL_MEDICINES: 'This records that you do not use hormonal medicines. FEMME may use it when it looks for patterns in your records, and it stays only until you withdraw it. It is what you tell FEMME, and you can withdraw it at any time.',
  PERIODS_STOPPED: 'This records that your periods have stopped, and the day of your last period. FEMME may then change what it shows and how it reads your cycle records. It is what you tell FEMME, not a diagnosis, and you can withdraw it.',
  SECTION_NONE: 'This records that you have nothing to list in this part of your health record, so that it is not shown as missing. If you add something there later, it is replaced. It is what you tell FEMME, and you can change it.',
  ALLERGY_ASSESSMENT: 'This changes the allergy on your record: confirmed, or no longer an allergy (it is then hidden from your list and not used in your summaries). It is what you report, not something a clinician has confirmed, and you can change it.',
  PREGNANCY_ENTRY: 'This adds an earlier pregnancy to your health history, and may appear in your summaries. It is what you tell FEMME, and you can change or remove it.',
  CONDITION: 'This adds a condition to your health record. FEMME may then offer pages for it and use it when it looks for patterns in your records. It is only what you tell FEMME, not a diagnosis FEMME has checked, and you can change or remove it.',
  ALLERGY: 'This adds an allergy to your health record, so that it shows in your summaries and in what you share with a doctor. It is what you report, not something FEMME or a clinician has confirmed, and you can change or remove it.',
  FAMILY_HISTORY: 'This adds an entry about your family\'s health to your record, which may appear in your summaries. It is what you tell FEMME, and you can change or remove it.',
  MEDICINE: 'This adds a medicine to your list with only its name. FEMME does not know a dose or a schedule until you add them, and it never tells you to start, stop or change a medicine. Once it is on your list you can record doses of it and set reminders yourself.',
  MEDICATION_REACTION: 'This records a reaction you had to one of your medicines. It shows with that medicine and in your summaries. It is what you report: FEMME does not judge whether the medicine caused it, and it never tells you to stop a medicine. Talk to the person who prescribed it.',
  CONTRACEPTION: 'This records what you use to prevent pregnancy. FEMME may use it when it explains your cycle and fertility information. It does not check that it is used correctly.',
  LIFE_STAGE: 'This changes the stage of life FEMME shows for you, and with it the pages and shortcuts FEMME offers. FEMME never changes it by itself, and you can correct it later.',
  PREGNANCY_DATING: 'This will change how far along your pregnancy is shown to be: your week, trimester and due date in FEMME, the pregnancy pages and the reminders that follow them. It is your own dating, not a medical dating, and you can correct it later.',
};

export const MAX_QUESTIONS = 3;
export const MAX_PENDING_DRAFTS = 5;
export const MAX_DRAFTS_PER_DAY = 40;
export const DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000;

const day: FieldType = { type: 'day' };
const time: FieldType = { type: 'time' };

export const KINDS: Readonly<Record<DraftKind, KindSpec>> = {
  SYMPTOM: {
    label: 'Symptom',
    fields: {
      name: { type: 'text', max: 160 },
      severity: { type: 'enum', values: SEVERITIES },
      painScore: { type: 'int', min: 0, max: 10 },
      bodyLocation: { type: 'text', max: 120 },
      startedDay: day,
      startedTime: time,
      endedDay: day,
      endedTime: time,
      // M13.10 wave 1: what came with a headache, how a pain felt and where skin or hair is affected. All optional, all hers, none ever asked
      // for (the last three of the pain details are private and are only recorded when she says them)
      nausea: { type: 'bool' },
      lightSensitivity: { type: 'bool' },
      soundSensitivity: { type: 'bool' },
      headAreas: { type: 'codes', values: HEAD_AREA_CODES },
      triggers: { type: 'codes', values: TRIGGER_CODES },
      weather: { type: 'codes', values: WEATHER_CODES },
      painFeels: { type: 'codes', values: PAIN_FEEL_CODES },
      dailyImpact: { type: 'enum', values: DAILY_IMPACTS },
      duringSex: { type: 'bool' },
      openingBowels: { type: 'bool' },
      passingUrine: { type: 'bool' },
      skinAreas: { type: 'codes', values: SKIN_AREA_CODES },
    },
    required: ['name', 'startedDay'],
    ask: ['startedDay', 'severity'],
    unknownOk: ['startedDay'],
  },
  ATTEMPT_DAY: {
    label: 'Day you tried to conceive',
    fields: { day },
    required: ['day'],
    ask: ['day'],
  },
  PREGNANCY_TEST: {
    label: 'Pregnancy test',
    fields: { day, result: { type: 'enum', values: TEST_RESULTS } },
    required: ['day', 'result'],
    ask: ['day', 'result'],
  },
  TRYING_START: {
    label: 'Started trying to conceive',
    fields: { startedOn: day },
    required: ['startedOn'],
    ask: ['startedOn'],
  },
  TRYING_END: {
    label: 'Stopped trying to conceive',
    fields: { startedOn: day, endedOn: day, ending: { type: 'enum', values: TRYING_ENDINGS } },
    required: ['endedOn'],
    ask: ['target', 'endedOn'],
    readOnly: ['startedOn'],
  },
  PREGNANCY_MILESTONE: {
    label: 'Pregnancy milestone',
    fields: { title: { type: 'text', max: 120 }, day, pregnancyId: { type: 'id' } },
    required: ['title', 'day', 'pregnancyId'],
    ask: ['day'],
    readOnly: ['pregnancyId'],
  },
  PREGNANCY_BODY_CHANGE: {
    label: 'Change in your body',
    fields: { day, category: { type: 'enum', values: BODY_CHANGE_CATEGORIES }, note: { type: 'text', max: 500 }, pregnancyId: { type: 'id' } },
    required: ['day', 'category', 'note', 'pregnancyId'],
    ask: ['day', 'category'],
    readOnly: ['pregnancyId'],
  },
  PREGNANCY_DATING: {
    label: 'How your pregnancy is dated',
    fields: { basis: { type: 'enum', values: DATING_BASES }, basisDate: day, ageDays: { type: 'int', min: 0, max: 400 }, pregnancyId: { type: 'id' } },
    required: ['basis', 'basisDate', 'pregnancyId'],
    ask: ['basisDate', 'ageDays'],
    readOnly: ['pregnancyId'],
  },
  CHECK_IN_CREATE: {
    label: 'Reminder to log',
    fields: { trackingKind: { type: 'enum', values: TRACKING_KINDS }, frequency: { type: 'enum', values: ['DAILY', 'WEEKLY'] }, weekdays: { type: 'text', max: 20 }, atTime: { type: 'time' } },
    required: ['trackingKind', 'frequency', 'atTime'],
    ask: ['frequency', 'atTime', 'weekdays'],
  },
  CHECK_INS_PAUSE_ALL: {
    label: 'Pause all check-ins',
    fields: { stated: { type: 'bool' } },
    required: ['stated'],
    ask: [],
  },
  MEDICATION_REMINDER: {
    label: 'Medicine reminder',
    fields: { medicationId: { type: 'id' }, medicationName: { type: 'text', max: 200 }, enabled: { type: 'bool' }, leadMinutes: { type: 'int', min: 0, max: 120 } },
    required: ['medicationId', 'enabled'],
    ask: ['leadMinutes'],
    readOnly: ['medicationId', 'medicationName'],
  },
  QUIET_HOURS: {
    label: 'Quiet hours',
    fields: { quietEnabled: { type: 'bool' }, quietStart: { type: 'time' }, quietEnd: { type: 'time' }, existingVersion: { type: 'int', min: 0, max: 1000000 } },
    required: ['quietEnabled'],
    ask: ['quietStart', 'quietEnd'],
    readOnly: ['existingVersion'],
  },
  PERSONALISATION_PREFERENCE: {
    label: 'How FEMME looks for you',
    fields: { prefKey: { type: 'enum', values: CHAT_PREFERENCE_KEYS }, prefValue: { type: 'text', max: 120 }, existingVersion: { type: 'int', min: 0, max: 1000000 } },
    required: ['prefKey', 'prefValue'],
    ask: [],
    readOnly: ['existingVersion'],
  },
  UNIT_PREFERENCE: {
    label: 'Weight unit',
    fields: { weightUnit: { type: 'enum', values: ['KG', 'LB'] }, existingVersion: { type: 'int', min: 0, max: 1000000 } },
    required: ['weightUnit'],
    ask: [],
    readOnly: ['existingVersion'],
  },
  LIFESTYLE_PROFILE: {
    label: 'Lifestyle',
    fields: {
      activityLevel: { type: 'enum', values: ACTIVITY_LEVELS }, dietPattern: { type: 'enum', values: DIET_PATTERNS }, typicalSleepHours: { type: 'number', min: 0, max: 24 },
      sleepQuality: { type: 'enum', values: SLEEP_QUALITIES }, smokingStatus: { type: 'enum', values: SMOKING_STATUSES }, alcoholUse: { type: 'enum', values: ALCOHOL_USES }, occupationStress: { type: 'enum', values: OCCUPATION_STRESS },
    },
    required: [],
    ask: [],
  },
  REPRODUCTIVE_HISTORY: {
    label: 'First period',
    fields: { menarcheAgeYears: { type: 'int', min: 8, max: 25 } },
    required: ['menarcheAgeYears'],
    ask: [],
  },
  MEDICATION_SCHEDULE: {
    label: 'Medicine schedule',
    fields: { medicationId: { type: 'id' }, medicationName: { type: 'text', max: 200 }, frequencyType: { type: 'enum', values: ['DAILY'] }, doseTimes: { type: 'text', max: 60 }, startsOn: day },
    required: ['medicationId', 'frequencyType', 'doseTimes', 'startsOn'],
    ask: ['doseTimes', 'startsOn'],
    readOnly: ['medicationId', 'medicationName', 'frequencyType'],
  },
  EPISODE_MARK: {
    label: 'Marked as a migraine',
    // referenceDay narrows which headache she means; the headache itself (name, day, symptomId) is found by FEMME and shown, never edited
    fields: { marked: { type: 'bool' }, referenceDay: day, name: { type: 'text', max: 160 }, startedDay: day, symptomId: { type: 'id' } },
    required: ['symptomId'],
    ask: [],
    readOnly: ['marked', 'referenceDay', 'name', 'startedDay', 'symptomId'],
  },
  MIGRAINE_MEDICINE: {
    label: 'Medicine for a migraine',
    fields: { medicationId: { type: 'id' }, medicationName: { type: 'text', max: 200 }, response: { type: 'enum', values: MEDICINE_RESPONSES }, episodeId: { type: 'id' }, doseLogId: { type: 'id' }, takenDay: day },
    required: ['medicationId', 'episodeId', 'doseLogId'],
    ask: ['response'],
    unknownOk: ['response'],
    readOnly: ['medicationId', 'medicationName', 'episodeId', 'doseLogId', 'takenDay'],
  },
  PAIN_MEDICINE: {
    label: 'Medicine for a pain',
    fields: { medicationId: { type: 'id' }, medicationName: { type: 'text', max: 200 }, response: { type: 'enum', values: MEDICINE_RESPONSES }, painDetailId: { type: 'id' }, doseLogId: { type: 'id' }, takenDay: day },
    required: ['medicationId', 'painDetailId', 'doseLogId'],
    ask: ['response'],
    unknownOk: ['response'],
    readOnly: ['medicationId', 'medicationName', 'painDetailId', 'doseLogId', 'takenDay'],
  },
  NO_HORMONAL_MEDICINES: {
    label: 'No hormonal medicines',
    fields: { stated: { type: 'bool' } },
    required: ['stated'],
    ask: [],
  },
  PERIODS_STOPPED: {
    label: 'Periods have stopped',
    fields: { lastPeriodOn: day },
    required: ['lastPeriodOn'],
    ask: ['lastPeriodOn'],
  },
  SECTION_NONE: {
    label: 'Nothing to record',
    fields: { section: { type: 'enum', values: NONE_SECTIONS } },
    required: ['section'],
    ask: [],
  },
  ALLERGY_ASSESSMENT: {
    label: 'Allergy checked',
    // substance says which of her allergies this is about: shown, never edited
    fields: { substance: { type: 'text', max: 200 }, assessment: { type: 'enum', values: ['CONFIRMED', 'REFUTED'] }, assessedOn: day },
    required: ['assessment'],
    ask: [],
    readOnly: ['substance'],
  },
  PREGNANCY_ENTRY: {
    label: 'Past pregnancy',
    fields: { status: { type: 'enum', values: ['ENDED'] }, endedWhen: { type: 'partial' }, outcome: { type: 'enum', values: PREGNANCY_OUTCOMES }, deliveryMode: { type: 'enum', values: DELIVERY_MODES }, gestationWeeksAtEnd: { type: 'int', min: 1, max: 50 } },
    required: ['status'],
    ask: ['endedWhen'],
    unknownOk: ['endedWhen'],
  },
  CORRECTION: {
    label: 'Correction',
    // corrects and was say which of her records this changes and what it said; shown, and hers to look at, never to edit
    fields: {
      corrects: { type: 'enum', values: ['SYMPTOM', 'SLEEP', 'DRINK', 'WEIGHT', 'ACTIVITY'] }, was: { type: 'text', max: 400 },
      severity: { type: 'enum', values: SEVERITIES }, painScore: { type: 'int', min: 0, max: 10 }, startedDay: day, occurredDay: day,
      durationMinutes: { type: 'int', min: 1, max: 10080 }, quality: { type: 'enum', values: SLEEP_QUALITIES }, effort: { type: 'enum', values: EFFORTS },
      amount: { type: 'number', min: 0.0001, max: 100000 }, value: { type: 'number', min: 0.0001, max: 99999 }, unit: { type: 'enum', values: [...VOLUME_UNITS, ...WEIGHT_UNITS] },
    },
    required: ['corrects'],
    ask: [],
    readOnly: ['corrects', 'was'],
  },
  HEALTH_EVENT: {
    label: 'Health event',
    fields: { eventType: { type: 'enum', values: EVENT_TYPES }, title: { type: 'text', max: 180 }, day },
    required: ['eventType', 'title', 'day'],
    ask: ['day'],
    unknownOk: ['day'],
  },
  HEALTH_GOAL: {
    label: 'Health goal',
    fields: { customText: { type: 'text', max: 200 } },
    required: ['customText'],
    ask: [],
  },
  CONDITION: {
    label: 'Condition',
    fields: { name: { type: 'text', max: 160 }, diagnosedOn: { type: 'partial' } },
    required: ['name'],
    ask: ['diagnosedOn'],
    unknownOk: ['diagnosedOn'],
  },
  ALLERGY: {
    label: 'Allergy',
    fields: { substance: { type: 'text', max: 200 }, category: { type: 'enum', values: ALLERGY_CATEGORIES }, reaction: { type: 'text', max: 500 }, severity: { type: 'enum', values: ALLERGY_SEVERITIES }, assertion: { type: 'enum', values: ALLERGY_ASSERTIONS } },
    required: ['substance', 'category', 'assertion'],
    ask: ['category', 'assertion'],
  },
  FAMILY_HISTORY: {
    label: 'Family history',
    fields: { relative: { type: 'enum', values: RELATIVES }, conditionText: { type: 'text', max: 200 }, onsetAgeYears: { type: 'int', min: 0, max: 120 } },
    required: ['relative', 'conditionText'],
    ask: ['relative'],
  },
  MEDICINE: {
    label: 'Medicine',
    fields: { name: { type: 'text', max: 180 }, startedOn: day },
    required: ['name'],
    ask: ['startedOn'],
    unknownOk: ['startedOn'],
  },
  MEDICATION_REACTION: {
    label: 'Reaction to a medicine',
    fields: { medicationId: { type: 'id' }, medicationName: { type: 'text', max: 200 }, name: { type: 'text', max: 160 }, severity: { type: 'enum', values: SEVERITIES }, startedDay: day },
    required: ['medicationId', 'name', 'startedDay'],
    readOnly: ['medicationId', 'medicationName'],
    ask: ['startedDay'],
    unknownOk: ['startedDay'],
  },
  CONTRACEPTION: {
    label: 'Contraception',
    fields: { method: { type: 'enum', values: CONTRACEPTION_METHODS }, startedOn: { type: 'partial' }, isCurrent: { type: 'bool' } },
    required: ['method', 'startedOn', 'isCurrent'],
    ask: ['method', 'startedOn'],
    unknownOk: ['startedOn'],
  },
  LIFE_STAGE: {
    label: 'Stage of life',
    fields: { stage: { type: 'enum', values: LIFE_STAGE_CODES }, day },
    required: ['stage'],
    ask: ['day'],
    unknownOk: ['day'],
  },
  PMDD_DAY: {
    label: 'PMDD day',
    fields: { day, irritability: { type: 'enum', values: DAILY_LEVELS }, anxiety: { type: 'enum', values: DAILY_LEVELS }, lowMood: { type: 'enum', values: DAILY_LEVELS }, dayAffected: { type: 'enum', values: DAILY_LEVELS }, lifeAffected: { type: 'enum', values: DAILY_LEVELS } },
    required: ['day'],
    ask: ['day', 'pmddLevel'],
  },
  SYMPTOM_UPDATE: {
    label: 'Symptom ended',
    // name and startedDay say which of her records this changes; they are shown, and hers to look at, never to edit
    fields: { name: { type: 'text', max: 160 }, startedDay: day, referenceDay: day, endedDay: day, endedTime: time },
    required: ['endedDay'],
    ask: ['target', 'endedDay'],
    readOnly: ['name', 'startedDay', 'referenceDay'],
  },
  PERIOD: {
    label: 'Period',
    fields: { periodStart: day, periodEnd: day, bleedingIntensity: { type: 'enum', values: INTENSITIES } },
    required: ['periodStart'],
    ask: ['periodStart'],
  },
  PERIOD_END: {
    label: 'Period ended',
    fields: { periodStart: day, periodEnd: day },
    required: ['periodEnd'],
    ask: ['periodEnd'],
    readOnly: ['periodStart'],
  },
  BLEEDING_DAY: {
    label: 'Bleeding day',
    fields: { day, intensity: { type: 'enum', values: INTENSITIES } },
    required: ['day', 'intensity'],
    ask: ['day', 'intensity'],
  },
  MEDICINE_DOSE: {
    label: 'Medicine dose',
    fields: { medicationId: { type: 'id' }, medicationName: { type: 'text', max: 200 }, status: { type: 'enum', values: DOSE_STATUSES }, takenDay: day, takenTime: time, doseAmount: { type: 'number', min: 0.0001, max: 100000 }, doseUnit: { type: 'text', max: 64 } },
    required: ['medicationId', 'status', 'takenDay', 'takenTime'],
    ask: ['medicationId', 'takenDay', 'takenTime'],
  },
  SLEEP: {
    label: 'Sleep',
    fields: { startedDay: day, durationMinutes: { type: 'int', min: 1, max: 10080 }, quality: { type: 'enum', values: SLEEP_QUALITIES } },
    required: ['startedDay'],
    ask: ['startedDay', 'sleepDetail'],
    unknownOk: ['startedDay'],
  },
  CHECK_IN: {
    label: 'Check-in',
    fields: { kind: { type: 'enum', values: CHECK_IN_KINDS }, rating: { type: 'int', min: 1, max: 5 }, stressLevel: { type: 'enum', values: STRESS_LEVELS }, note: { type: 'text', max: 2000 }, occurredDay: day },
    required: ['kind', 'occurredDay'],
    ask: ['occurredDay', 'rating'],
  },
  DRINK: {
    label: 'Drink',
    fields: { amount: { type: 'number', min: 0.0001, max: 100000 }, unit: { type: 'enum', values: VOLUME_UNITS }, drink: { type: 'text', max: 160 }, occurredDay: day },
    required: ['amount', 'unit', 'occurredDay'],
    ask: ['occurredDay'],
    unknownOk: ['occurredDay'],
  },
  FOOD: {
    label: 'Meal',
    fields: { mealType: { type: 'enum', values: MEALS }, description: { type: 'text', max: 500 }, occurredDay: day },
    required: ['mealType', 'description', 'occurredDay'],
    ask: ['mealType', 'occurredDay'],
    unknownOk: ['occurredDay'],
  },
  ACTIVITY: {
    label: 'Activity',
    fields: { name: { type: 'text', max: 160 }, durationMinutes: { type: 'int', min: 1, max: 10080 }, steps: { type: 'int', min: 1, max: 100000 }, effort: { type: 'enum', values: EFFORTS }, note: { type: 'text', max: 500 }, startedDay: day },
    required: ['name', 'startedDay'],
    ask: ['startedDay'],
    unknownOk: ['startedDay'],
  },
  BLOOD_PRESSURE: {
    label: 'Blood pressure',
    fields: { systolic: { type: 'number', min: 1, max: 400 }, diastolic: { type: 'number', min: 1, max: 400 }, measuredDay: day },
    required: ['systolic', 'diastolic', 'measuredDay'],
    ask: ['measuredDay'],
    unknownOk: ['measuredDay'],
  },
  BODY_MEASUREMENT: {
    label: 'Measurement',
    fields: { measureType: { type: 'enum', values: BODY_MEASURES }, value: { type: 'number', min: 0.0001, max: 99999 }, bodyUnit: { type: 'enum', values: BODY_UNITS }, measuredDay: day },
    required: ['measureType', 'value', 'bodyUnit', 'measuredDay'],
    ask: ['measuredDay'],
    unknownOk: ['measuredDay'],
  },
  FERTILITY_OBSERVATION: {
    label: 'Fertility observation',
    fields: { obsType: { type: 'enum', values: FERTILITY_TYPES }, result: { type: 'enum', values: FERTILITY_RESULTS }, temperature: { type: 'number', min: 30, max: 115 }, temperatureUnit: { type: 'enum', values: TEMPERATURE_UNITS }, measurementMethod: { type: 'enum', values: TEMPERATURE_METHODS }, observedDay: day },
    required: ['obsType', 'observedDay'],
    ask: ['observedDay', 'result', 'temperature', 'measurementMethod'],
  },
  JOURNAL: {
    label: 'Journal entry',
    fields: { content: { type: 'text', max: 1500 }, occurredDay: day },
    required: ['content', 'occurredDay'],
    ask: ['occurredDay'],
  },
  WEIGHT: {
    label: 'Weight',
    fields: { value: { type: 'number', min: 0.0001, max: 99999 }, unit: { type: 'enum', values: WEIGHT_UNITS }, measuredDay: day },
    required: ['value', 'unit', 'measuredDay'],
    ask: ['measuredDay'],
    unknownOk: ['measuredDay'],
  },
};

/** The fixed words FEMME uses to ask for a missing field. Written by FEMME; never the model's. */
export const QUESTIONS: Readonly<Record<string, string>> = {
  frequency: 'How often: every day, or on certain days of the week?',
  atTime: 'At what time each day? For example 8pm.',
  weekdays: 'On which days? For example Monday and Thursday.',
  leadMinutes: 'How many minutes before your dose should it remind you? For example 15.',
  quietStart: 'When should quiet hours start? For example 10pm.',
  quietEnd: 'When should quiet hours end? For example 7am.',
  temperature: 'What was the temperature, and was it in °C or °F? For example 36.6 °C.',
  systolic: 'The top number must be higher than the bottom number. What were the two numbers, for example 120 over 80?',
  startedDay: 'When did it start? You can say a day, such as yesterday or 3 December, and a time if you know it. Or say skip.',
  severity: 'How strong was it? You can say mild, moderate, severe or very severe, or give a pain score from 0 to 10. Or say skip.',
  endedDay: 'When did it end? You can say a day, such as today or yesterday, and a time if you know it, or say just now.',
  periodStart: 'On which day did your period start? You can say a day, such as today or 3 December.',
  category: 'Is it a drug, a food, something in the environment, an insect, latex or something else?',
  assertion: 'Have you had a reaction to it, or do you only suspect it?',
  relative: 'Who in your family? For example mother, father, sister, brother, or maternal or paternal grandmother.',
  method: 'Which method? For example combined pill, mini pill, hormonal or copper IUD, implant, injection, patch, ring or condoms.',
  diagnosedOn: 'When were you diagnosed? You can say a year, a month and year, or a day. Or say skip.',
  response: 'Did it help? You can say it helped, helped a little, did not help, or you are not sure. Or say skip.',
  doseTimes: 'At what time or times each day? For example 8am and 8pm. FEMME does not choose them for you.',
  startsOn: 'From which day should it start? You can say today, tomorrow or a day.',
  lastPeriodOn: 'What was the day of your last period, as near as you know it? For example 3 March.',
  endedWhen: 'When did it end? You can say a year, a month and year, or a day. Or say skip.',
  target: 'Which one do you mean? Say the day it started.',
  startedOn: 'On which day did you start? You can say a day, such as today or 3 December.',
  endedOn: 'On which day did it end? You can say a day, such as today or yesterday.',
  basisDate: 'Which day? You can say a date, such as 3 October.',
  ageDays: 'How far along did the scan or the transfer say? For example 9 weeks and 2 days, or a 5 day embryo.',
  periodEnd: 'On which day did your period end? You can say a day, such as today or yesterday.',
  day: 'Which day was this? You can say a day, such as today or yesterday.',
  intensity: 'How heavy was it? You can say spotting, light, medium or heavy.',
  medicationId: 'Which medicine? Say its name as it is in your medicines list.',
  takenDay: 'On which day was this? You can say a day, such as today or yesterday.',
  takenTime: 'At what time? You can say a time with am or pm, such as 8:30 am, or say just now.',
  occurredDay: 'Which day was this? You can say a day, such as today or yesterday.',
  rating: 'How would you rate it from 1 to 5?',
  sleepDetail: 'How long did you sleep, or how did you sleep? You can say, for example, 7 hours, or poor, fair or good.',
  measuredDay: 'Which day was this? You can say a day, such as today or yesterday. Or say skip.',
  pmddLevel: 'How was the day? You can say, for example, irritability a little, anxiety quite a lot, low mood none, or how much the day or your life was affected.',
  mealType: 'Which meal was it? Say breakfast, lunch, dinner, snack or other.',
  observedDay: 'Which day was this? You can say a day, such as today or yesterday.',
  measurementMethod: 'How did you take it? Say oral, vaginal, rectal, wearable or other.',
  result: 'What was the result? For a test, say positive, negative, invalid or unclear; for mucus, dry, sticky, creamy, watery or egg white.',
};

/** Fields whose answer may be "skip". Others are needed. */
export const SKIPPABLE: ReadonlySet<string> = new Set(['startedDay', 'severity', 'occurredDay', 'rating', 'measuredDay']);

export const FIELD_LABELS: Readonly<Record<string, string>> = {
  prefKey: 'Setting', prefValue: 'Choice', trackingKind: 'Log', frequency: 'How often', weekdays: 'On days', atTime: 'At', enabled: 'Reminder on', leadMinutes: 'Minutes before', quietEnabled: 'Quiet hours on', quietStart: 'From', quietEnd: 'Until', weightUnit: 'Weight shown in', existingVersion: 'Version you saw',
  name: 'What', severity: 'How strong', painScore: 'Pain score (0 to 10)', bodyLocation: 'Where', startedDay: 'Started', startedTime: 'At', endedDay: 'Ended', endedTime: 'At',
  periodStart: 'Period started', periodEnd: 'Period ended', bleedingIntensity: 'How heavy', day: 'Day', intensity: 'How heavy',
  medicationId: 'Medicine', medicationName: 'Medicine', status: 'What happened', takenDay: 'Day', takenTime: 'At', doseAmount: 'Dose', doseUnit: 'Unit',
  durationMinutes: 'Slept (minutes)', steps: 'Steps', quality: 'How you slept', kind: 'Check-in', rating: 'Rating (1 to 5)', stressLevel: 'Stress', note: 'Note', occurredDay: 'Day',
  amount: 'Amount', unit: 'Unit', drink: 'Drink', value: 'Weight', measuredDay: 'Day',
  mealType: 'Meal', description: 'What you ate', systolic: 'Top number (systolic)', diastolic: 'Bottom number (diastolic)', measureType: 'What', bodyUnit: 'Unit',
  obsType: 'What', result: 'Result', eventType: 'What kind', customText: 'Your goal', substance: 'Allergic to', reaction: 'Reaction', assertion: 'How sure', relative: 'Who', conditionText: 'Condition', onsetAgeYears: 'Age it started (years)', method: 'Method', diagnosedOn: 'Diagnosed', stage: 'Stage', section: 'Section', assessment: 'What you found', assessedOn: 'When', lastPeriodOn: 'Last period', stated: 'You said', endedWhen: 'Ended', outcome: 'How it ended', deliveryMode: 'Birth', gestationWeeksAtEnd: 'Weeks when it ended', marked: 'You said', response: 'How it worked', activityLevel: 'How active', dietPattern: 'Diet', typicalSleepHours: 'Sleep (hours a night)', sleepQuality: 'How you usually sleep', smokingStatus: 'Smoking', alcoholUse: 'Alcohol', occupationStress: 'Stress at work', menarcheAgeYears: 'Age at your first period', frequencyType: 'How often', doseTimes: 'At', startsOn: 'Starts', corrects: 'Correcting', was: 'It said', title: 'What happened', pregnancyId: 'Pregnancy', basis: 'Based on', basisDate: 'Date', ageDays: 'Age at that date (days)', startedOn: 'Started', endedOn: 'Ended', ending: 'Why it ended', category: 'Part of your body', irritability: 'Irritability', anxiety: 'Anxiety', lowMood: 'Low mood', dayAffected: 'Day affected', lifeAffected: 'Life affected', nausea: 'Nausea', lightSensitivity: 'Sensitive to light', soundSensitivity: 'Sensitive to sound', headAreas: 'Where in the head', triggers: 'What you think may have played a part', weather: 'Weather', painFeels: 'How it felt', dailyImpact: 'Effect on your day', duringSex: 'Pain during sex', openingBowels: 'Pain opening your bowels', passingUrine: 'Pain passing urine', skinAreas: 'Where on your body', measurementMethod: 'How taken', temperature: 'Temperature', temperatureUnit: 'Unit', observedDay: 'Day', content: 'Your words',
};

const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** A date she may only know in part: a year, a month or a day, as "2019", "2019-03" or "2019-03-05". Never in the future. */
export function isPartial(value: string): boolean {
  if (/^\d{4}$/.test(value)) return Number(value) >= 1900 && Number(value) <= new Date().getUTCFullYear() + 1;
  if (/^\d{4}-\d{2}$/.test(value)) return Number(value.slice(0, 4)) >= 1900 && Number(value.slice(5)) >= 1 && Number(value.slice(5)) <= 12;
  return isDay(value);
}

/** The request form of a partial date, as the records take it. */
export const partialInput = (value: string): { value: string; precision: 'YEAR' | 'MONTH' | 'DAY' } => ({ value, precision: value.length === 4 ? 'YEAR' : value.length === 7 ? 'MONTH' : 'DAY' });

/** Whether a value fits its field. Used for what she types in an edit and, again, for everything the reader proposes. */
export function fitsField(spec: FieldType, value: unknown): boolean {
  switch (spec.type) {
    case 'text': return typeof value === 'string' && value.trim().length > 0 && value.length <= spec.max && !value.includes('<') && !value.includes('>') && !Array.from(value).some((ch) => ch.charCodeAt(0) < 32 && !'\t\n\r'.includes(ch));
    case 'enum': return typeof value === 'string' && spec.values.includes(value);
    case 'bool': return typeof value === 'boolean';
    case 'partial': return typeof value === 'string' && isPartial(value);
    case 'codes': return Array.isArray(value) && value.length >= 1 && value.length <= 12 && new Set(value).size === value.length && value.every((item) => typeof item === 'string' && spec.values.includes(item));
    case 'int': return typeof value === 'number' && Number.isInteger(value) && value >= spec.min && value <= spec.max;
    case 'number': return typeof value === 'number' && Number.isFinite(value) && value >= spec.min && value <= spec.max;
    case 'day': return isDay(value);
    case 'time': return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    case 'id': return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
  }
}

/** Whether a field has a value. A few names stand for "one of": how long she slept or how she slept; a check-in's rating, stress level or note. */
export function isGiven(fields: DraftFields, name: string): boolean {
  const has = (key: string) => fields[key] !== undefined && fields[key] !== null;
  if (name === 'sleepDetail') return has('durationMinutes') || has('quality');
  if (name === 'rating') return has('rating') || has('stressLevel') || has('note');
  if (name === 'severity') return has('severity') || has('painScore');
  if (name === 'target') return has('targetId');
  if (name === 'pmddLevel') return PMDD_ITEMS.some((item) => has(item));
  if (name === 'temperature') return has('temperature') && has('temperatureUnit');
  return has(name);
}

/** The fields still needed to confirm, in order: required and neither given nor skipped (where skipping is allowed). */
export function stillNeeded(kind: DraftKind, fields: DraftFields): string[] {
  const spec = KINDS[kind];
  const skipped = new Set(Array.isArray(fields.skipped) ? fields.skipped : []);
  const given = (name: string) => isGiven(fields, name);
  const needed = spec.required.filter((name) => !given(name) && !(skipped.has(name) && (spec.unknownOk ?? []).includes(name)));
  // a fertility observation needs the thing it observed: a result for mucus and for a test, a temperature and its unit for body temperature
  if (kind === 'FERTILITY_OBSERVATION') {
    const type = fields.obsType;
    if ((type === 'CERVICAL_MUCUS' || type === 'OVULATION_TEST') && !given('result')) needed.push('result');
    if (type === 'BASAL_BODY_TEMPERATURE' && !(given('temperature') && given('temperatureUnit'))) needed.push('temperature');
    if (type === 'BASAL_BODY_TEMPERATURE' && !given('measurementMethod')) needed.push('measurementMethod');
    if (typeof type === 'string' && typeof fields.result === 'string' && !(RESULTS_OF[type] ?? []).includes(fields.result)) needed.push('result');
  }
  // a blood pressure whose top number is below its bottom number is not recorded
  if (kind === 'BLOOD_PRESSURE' && typeof fields.systolic === 'number' && typeof fields.diastolic === 'number' && fields.systolic <= fields.diastolic) needed.push('systolic');
  // a scan or an embryo transfer dates a pregnancy by an age at that date
  if (kind === 'PREGNANCY_DATING' && (fields.basis === 'ULTRASOUND' || fields.basis === 'IVF_TRANSFER') && !given('ageDays')) needed.push('ageDays');
  // a PMDD day says at least one thing about the day (the record's own rule)
  if (kind === 'PMDD_DAY' && !given('pmddLevel')) needed.push('pmddLevel');
  // an update of one of two possible records needs to say which
  if (Array.isArray(fields.candidates) && !given('target')) needed.unshift('target');
  // a sleep entry needs at least one of how long or how she slept (the form's own rule)
  if (kind === 'SLEEP' && !given('sleepDetail')) needed.push('sleepDetail');
  // a check-in needs a rating, a stress level or a note (she may skip the rating only when she gave a note)
  if (kind === 'CHECK_IN' && !given('rating')) needed.push('rating');
  // an action needs everything it will do, and nothing is chosen for her: a weekly reminder needs its days, switching a reminder on needs its minutes, quiet hours that are on need both times
  if (kind === 'CHECK_IN_CREATE' && fields.frequency === 'WEEKLY' && !given('weekdays')) needed.push('weekdays');
  if (kind === 'MEDICATION_REMINDER' && fields.enabled === true && !given('leadMinutes')) needed.push('leadMinutes');
  if (kind === 'QUIET_HOURS' && fields.quietEnabled === true) for (const name of ['quietStart', 'quietEnd']) if (!given(name)) needed.push(name);
  return needed;
}

/** What FEMME will ask next: the missing fields it asks about, in its order, counting only what was not asked before. */
export function toAsk(kind: DraftKind, fields: DraftFields, asked: readonly string[] = []): string[] {
  const spec = KINDS[kind];
  const skipped = new Set(Array.isArray(fields.skipped) ? fields.skipped : []);
  // a result belongs to mucus and to a test; a temperature to the basal temperature
  const actionApplies = (name: string) => (kind === 'CHECK_IN_CREATE' && name === 'weekdays' ? fields.frequency === 'WEEKLY' : kind === 'MEDICATION_REMINDER' && name === 'leadMinutes' ? fields.enabled === true : kind === 'QUIET_HOURS' && (name === 'quietStart' || name === 'quietEnd') ? fields.quietEnabled === true : true);
  const applies = (name: string) => actionApplies(name) && (kind === 'PREGNANCY_DATING' ? name !== 'ageDays' || fields.basis === 'ULTRASOUND' || fields.basis === 'IVF_TRANSFER' : true) && (kind !== 'FERTILITY_OBSERVATION' || (name === 'result' ? fields.obsType === 'CERVICAL_MUCUS' || fields.obsType === 'OVULATION_TEST' : (name === 'temperature' || name === 'measurementMethod') ? fields.obsType === 'BASAL_BODY_TEMPERATURE' : true));
  const wanted = spec.ask.filter((name) => applies(name) && !isGiven(fields, name) && !skipped.has(name));
  return wanted.filter((name) => !asked.includes(name)).slice(0, Math.max(0, MAX_QUESTIONS - asked.length));
}

/** Whether she may skip a question: where the record allows "not known", and how strong a symptom was. */
export function skippable(kind: DraftKind, field: string): boolean {
  return (KINDS[kind].unknownOk ?? []).includes(field) || field === 'severity';
}
