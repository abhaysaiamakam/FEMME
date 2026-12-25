/**
 * What may be remembered (plan D4, AC5). FEMME AI's memory holds how she likes to be spoken to and context she gives it, **never** a
 * symptom, a dose, a measurement or a result: those belong in her records, where they are confirmed and corrected (spec section 16:
 * no conflicting records from different channels). This is a rule-based guard, an engineering draft that no reviewer has approved: it
 * refuses wording that looks like health information, and errs on refusing. It cannot recognise every possible health detail, which is
 * why the two kinds are narrow and she sees and edits every item.
 */
export const MEMORY_GUARD_VERSION = 'ai-memory-guard/1-draft';

const MEASUREMENT = /\b\d+(?:[.,]\d+)?\s?(?:mg|mcg|µg|ml|kg|kgs|lb|lbs|cm|bpm|mmhg|mmol|iu|units?|°c|°f)\b/i;
const BLOOD_PRESSURE = /\b\d{2,3}\s?\/\s?\d{2,3}\b/;
const CYCLE_NUMBER = /\b\d+\s?(?:-|\s)?(?:days?|weeks?)\s+(?:cycle|period|late|early|pregnant)\b|\b(?:cycle|period)\s+(?:is|was|of)\s+\d+/i;
const TERMS = [
  'period', 'periods', 'cycle', 'menstru', 'bleeding', 'spotting', 'cramp', 'pain', 'ache', 'headache', 'migraine', 'nausea', 'symptom',
  'pregnan', 'trimester', 'ovulat', 'fertil', 'contracept', 'pill', 'tablet', 'dose', 'dosage', 'medic', 'prescri', 'insulin', 'antibiotic',
  'supplement', 'diagnos', 'pcos', 'endometrio', 'adenomyo', 'thyroid', 'tsh', 'diabet', 'hypertens', 'blood pressure', 'glucose', 'hormone',
  'estrogen', 'oestrogen', 'progesterone', 'weight', 'bmi', 'allerg', 'anxiety', 'depress', 'surgery', 'fever', 'infection', 'lab result',
  'test result', 'ultrasound', 'scan', 'mood', 'sleep', 'miscarriage', 'abortion', 'breastfeed', 'menopause',
];
const TERM_PATTERN = new RegExp(`\\b(?:${TERMS.map((term) => term.replace(/\s/g, '\\s')).join('|')})`, 'i');

export type MemoryProblem = 'HEALTH_VALUE' | 'HEALTH_TERM';

/** Null when the text may be remembered; otherwise why not. */
export function memoryProblem(text: string): MemoryProblem | null {
  if (MEASUREMENT.test(text) || BLOOD_PRESSURE.test(text) || CYCLE_NUMBER.test(text)) return 'HEALTH_VALUE';
  if (TERM_PATTERN.test(text)) return 'HEALTH_TERM';
  return null;
}
