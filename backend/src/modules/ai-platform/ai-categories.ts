import type { AiCategory } from '../../generated/prisma/client.js';

/**
 * The kinds of her records FEMME AI may ever be given (plan D8, CON-005; amended in M13.2, D1 and D2). **Pregnancy photographs and
 * voice samples are not in this list and are never available to a model in this release.** `available` says whether FEMME AI can
 * actually use the kind today: sleep, activity, food, wellbeing, the journal and behaviour are withheld from every processing purpose
 * (ADR-050, M10.1 D5) and stay so until the owner decides otherwise, so she is not offered what the system will not do. A woman may
 * still record a choice for them; nothing reads it. The wording is a draft that has not been reviewed by a clinician or by legal advice.
 */
export interface AiCategoryEntry {
  category: AiCategory;
  title: string;
  description: string;
  defaultOn: boolean;
  /** False while the kind is withheld from FEMME AI. */
  available: boolean;
}

export const AI_CATEGORY_CATALOGUE: readonly AiCategoryEntry[] = [
  { category: 'REPRODUCTIVE', title: 'Cycle and reproductive records', description: 'Periods, bleeding, ovulation and fertility observations.', defaultOn: true, available: true },
  { category: 'CONDITIONS', title: 'Conditions and symptoms', description: 'Conditions you track, symptoms and pain.', defaultOn: true, available: true },
  { category: 'MEDICATIONS', title: 'Medications', description: 'Medicines, doses you logged and reminders.', defaultOn: true, available: true },
  { category: 'LABS_AND_DOCUMENTS', title: 'Laboratory results', description: 'Confirmed laboratory results (not the text of your documents).', defaultOn: true, available: true },
  { category: 'MEASUREMENTS', title: 'Measurements', description: 'Weight, blood pressure, glucose and other measurements you recorded.', defaultOn: true, available: true },
  { category: 'PROFILE', title: 'Profile and allergies', description: 'Your profile, allergies, family history and goals.', defaultOn: true, available: true },
  { category: 'PREGNANCY', title: 'Pregnancy records', description: 'Your pregnancies and their dating (never photographs).', defaultOn: true, available: true },
  { category: 'PREGNANCY_TRACKING', title: 'Pregnancy tools and feeding', description: 'Baby movement counts, contraction times, your hospital bag and birth plan progress and your feeding log, as counts and times (never your notes). Off until you turn it on.', defaultOn: false, available: true },
  { category: 'DOCUMENT_EXTRACTS', title: 'Values read from your reports', description: 'Values read from your uploaded reports, including ones you have not yet confirmed (never the text or images of your documents).', defaultOn: false, available: true },
  { category: 'LIFESTYLE', title: 'Sleep, activity, food and wellbeing', description: 'Sleep, activity, meals, drinks, mood and energy check-ins and your usual habits, as counts and levels you chose (never your notes or journal). Off until you turn it on.', defaultOn: false, available: true },
  { category: 'JOURNAL', title: 'Your private journal', description: 'Not yet available to FEMME AI: your own words stay private for now.', defaultOn: false, available: false },
  { category: 'BEHAVIOUR', title: 'Behaviour and device patterns', description: 'Changes from your own usual in the phone signals you switched on, as daily totals. Not health measurements.', defaultOn: false, available: true },
];

/** What applies to a woman who has chosen nothing: every kind that is on by default and available. */
export const DEFAULT_AI_CATEGORIES: readonly AiCategory[] = AI_CATEGORY_CATALOGUE.filter((entry) => entry.defaultOn && entry.available).map((entry) => entry.category);

/** The kinds FEMME AI can use today. */
export const AVAILABLE_AI_CATEGORIES: readonly AiCategory[] = AI_CATEGORY_CATALOGUE.filter((entry) => entry.available).map((entry) => entry.category);
