/**
 * The numbers of the three governed rules that are not relationships or safety rules, **for the demonstration database only** (H0, D1 to D3).
 * They are the synthetic values the automated tests already use: plausible and internally consistent, set by nobody qualified, and approved
 * only by the made-up reviewers of the demonstration. They state no clinical fact.
 */
export const FERTILITY_PARAMETERS = {
  luteal_phase_days: 14, luteal_phase_spread_days: 2, fertile_days_before_ovulation: 5, fertile_days_after_ovulation: 1, bbt_baseline_days: 6, bbt_min_rise_celsius: 0.2,
  bbt_sustained_days: 3, bbt_ovulation_offset_days: 1, bbt_offset_spread_days: 1, bbt_min_readings_per_cycle: 10, lh_ovulation_offset_days: 1, lh_offset_spread_days: 1,
  max_interval_range_days_for_calendar: 7,
} as const;

/** H3: when the contractions she timed are this close, this long, for this long, she is told to contact her maternity unit. Synthetic demonstration numbers. */
export const CONTRACTION_PARAMETERS = { intervalMinutesAtMost: 5, durationSecondsAtLeast: 60, sustainedMinutes: 60 } as const;

/** H3: guidance for the two urgent pregnancy tools. Neither says anything is normal, and neither says she can wait. */
export const PREGNANCY_GUIDANCE: Record<string, { title: string; body: string }> = {
  'safety-reduced-movements': {
    title: 'Worried about your baby’s movements',
    body: 'If you are worried about your baby’s movements, contact your midwife, doctor or maternity unit now, even if it is night time. Do not wait until your next appointment, and do not rely on this app or on a number of movements to decide. This is demonstration wording, not clinically reviewed.',
  },
  'safety-postpartum-bleeding': {
    title: 'Heavy bleeding after the birth',
    body: 'Heavy bleeding after a birth can be serious. Call the emergency number or go to the nearest hospital now. Ask someone to take you; do not drive yourself. Do not wait to see if it settles, and do not rely on this app. DEMONSTRATION text, not clinically reviewed.',
  },
  'safety-postpartum-pain': {
    title: 'Pain after the birth',
    body: 'Pain like this after a birth should be looked at today. Contact your midwife, doctor or maternity unit now, or go to urgent care. Do not wait until your next appointment. FEMME cannot tell what is wrong. DEMONSTRATION text, not clinically reviewed.',
  },
  'safety-fever': {
    title: 'A fever',
    body: 'A fever can be a sign of an infection that needs treating. Contact your midwife, doctor or maternity unit today, or call your local urgent care line now. Do not wait until your next appointment, and do not rely on this app. FEMME cannot tell what is wrong. DEMONSTRATION text, not clinically reviewed.',
  },
  'safety-chest-breathing': {
    title: 'Chest pain or trouble breathing',
    body: 'Chest pain or trouble breathing needs help straight away. Call the emergency number or go to the nearest hospital now. Ask someone to take you; do not drive yourself. Do not wait to see if it settles. FEMME cannot tell what is wrong. DEMONSTRATION text, not clinically reviewed.',
  },
  'safety-postpartum-mood': {
    title: 'How you are feeling',
    body: 'Feeling very low or very anxious after a birth is common, and it is also something to talk about today. Please contact your midwife, doctor or health visitor, or someone you trust, and tell them how you feel. If you have thoughts of harming yourself or your baby, call the emergency number or go to the nearest hospital now; do not be alone. DEMONSTRATION text, not clinically reviewed.',
  },
  'safety-feeding-concern': {
    title: 'Worried about feeding or about how you feel',
    body: 'If a breast is hard, red, hot or painful, you have a fever, your baby will not feed or seems unwell, or you are worried about anything, contact your midwife, doctor, health visitor or maternity unit now. Do not wait until the next appointment and do not rely on this app. DEMONSTRATION text, not clinically reviewed.',
  },
  'safety-contractions-pattern': {
    title: 'Your contractions',
    body: 'The contractions you timed are close together and lasting. Contact your maternity unit now and tell them. If you are worried at any time, or something does not feel right, contact them straight away. This is demonstration wording, not clinically reviewed.',
  },
};

/**
 * H3 stage C: demonstration safety rules for the weeks after a birth. DRAFT, made-up window: the number of days is the rule's own and lives only
 * here and in the demo database, never in code. They add to the M3.4 rules; nothing is removed. No rule says that anything is normal.
 */
export const POSTPARTUM_WINDOW_DAYS = 84;
export const POSTPARTUM_SAFETY_RULES: ReadonlyArray<{ key: string; parameters: Record<string, unknown> }> = [
  { key: 'postpartum-heavy-bleeding', parameters: { format: 'safety-rule/1', level: 'EMERGENCY_NOW', guidanceContentKey: 'safety-postpartum-bleeding', subject: 'bleeding', intensityAtLeast: 'HEAVY', whilePostpartumWithinDays: POSTPARTUM_WINDOW_DAYS } },
  { key: 'postpartum-pelvic-pain', parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-postpartum-pain', subject: 'symptom', terms: ['PELVIC_PAIN'], minSeverity: 'MODERATE', whilePostpartumWithinDays: POSTPARTUM_WINDOW_DAYS } },
  // fever, chest pain and breathlessness (terms added to the symptom list in version 2), after a birth and in pregnancy
  { key: 'postpartum-fever', parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-fever', subject: 'symptom', terms: ['FEVER'], whilePostpartumWithinDays: POSTPARTUM_WINDOW_DAYS } },
  { key: 'pregnancy-fever', parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-fever', subject: 'symptom', terms: ['FEVER'], whilePregnancyRecorded: true } },
  { key: 'postpartum-chest-pain-breathlessness', parameters: { format: 'safety-rule/1', level: 'EMERGENCY_NOW', guidanceContentKey: 'safety-chest-breathing', subject: 'symptom', terms: ['CHEST_PAIN', 'BREATHLESSNESS'], whilePostpartumWithinDays: POSTPARTUM_WINDOW_DAYS } },
  { key: 'pregnancy-chest-pain-breathlessness', parameters: { format: 'safety-rule/1', level: 'EMERGENCY_NOW', guidanceContentKey: 'safety-chest-breathing', subject: 'symptom', terms: ['CHEST_PAIN', 'BREATHLESSNESS'], whilePregnancyRecorded: true } },
  // her mood after a birth: a very low rating in a check-in, or a severe low mood or anxiety she logs as a symptom; both lead to the same support text
  { key: 'postpartum-very-low-mood-check-in', parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-postpartum-mood', subject: 'checkin', checkInKind: 'MOOD', ratingAtMost: 1, whilePostpartumWithinDays: POSTPARTUM_WINDOW_DAYS } },
  { key: 'postpartum-severe-low-mood', parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-postpartum-mood', subject: 'symptom', terms: ['LOW_MOOD', 'ANXIETY'], minSeverity: 'SEVERE', whilePostpartumWithinDays: POSTPARTUM_WINDOW_DAYS } },
];

/**
 * For every woman, whatever her stage (owner, 2026-12-25): chest pain or trouble breathing leads to the same text as in pregnancy and after a birth.
 * DRAFT, demonstration database only, not clinically reviewed. It asks for no strength, because it cannot tell which pain is serious.
 */
export const GENERAL_SAFETY_RULES: ReadonlyArray<{ key: string; parameters: Record<string, unknown> }> = [
  { key: 'chest-pain-breathlessness', parameters: { format: 'safety-rule/1', level: 'EMERGENCY_NOW', guidanceContentKey: 'safety-chest-breathing', subject: 'symptom', terms: ['CHEST_PAIN', 'BREATHLESSNESS'] } },
];

export const VARIABILITY_PARAMETERS = { window_cycles: 6, max_range_days: 7 } as const;

/** The pairs a woman's own records may be searched for (symptom entries only), and the numbers of the search. */
export const DISCOVERY_DEFINITION = {
  schema: 'cxi-discovery/1',
  pairs: [['symptoms.night_sweats', 'symptoms.headache']],
  firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182, minLoggedShare: 0.4, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4,
  cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05, minDaysSinceLastPeriod: 30, modes: ['PAST_MENOPAUSE', 'CYCLING'],
  cycling: { smoothingWidth: 2, priorDays: 2, blockPriorEvents: 1, blockScaleLimit: 4, longestCycleDays: 45, reachDays: 20, minCompleteCycles: 6, daysAfterPregnancy: 30, hormonalMethods: ['COMBINED_PILL', 'HORMONAL_IUD'] },
} as const;

/** The sources the safety drafts cite (the register in docs/clinical-governance/SOURCE-REGISTER-SAFETY.md). */
export const SAFETY_SOURCES: Record<string, { title: string; publisher: string; publicationYear: number; reference: string }> = {
  S1: { title: 'ICMR / MoHFW Standard Treatment Workflow: antenatal management of normal pregnancy', publisher: 'ICMR and MoHFW', publicationYear: 2025, reference: 'https://www.icmr.gov.in/icmrobject/uploads/STWs/1771568619_ante-natalmanagementofnormalpregnancy-7.pdf' },
  S2: { title: 'NHS: pelvic pain', publisher: 'NHS', publicationYear: 2025, reference: 'https://www.nhs.uk/symptoms/pelvic-pain/' },
  S3: { title: 'NHS: heavy periods', publisher: 'NHS', publicationYear: 2024, reference: 'https://www.nhs.uk/conditions/heavy-periods/' },
  S6: { title: 'NHS: headaches', publisher: 'NHS', publicationYear: 2024, reference: 'https://www.nhs.uk/symptoms/headaches/' },
  S8: { title: 'NHS: chest pain', publisher: 'NHS', publicationYear: 2023, reference: 'https://www.nhs.uk/symptoms/chest-pain/' },
  S9: { title: 'NHS: shortness of breath', publisher: 'NHS', publicationYear: 2024, reference: 'https://www.nhs.uk/symptoms/shortness-of-breath/' },
  S7: { title: 'CDC Hear Her: urgent maternal warning signs', publisher: 'CDC', publicationYear: 2024, reference: 'https://www.cdc.gov/hearher/maternal-warning-signs/index.html' },
};

/** A help listing that cannot be mistaken for a real service: nothing in a demonstration may look like real crisis help (H0 D8). */
export const DEMO_HELP_RESOURCE = {
  key: 'safety-help-in-demonstration',
  title: 'Demonstration help listing (not a real service)',
  language: 'en',
  fields: { service: 'Demonstration helpline, not a real service', contact: 'This is a demonstration; no number is listed', hours: 'Not applicable', officialPage: 'https://example.test/demonstration-only' },
} as const;
