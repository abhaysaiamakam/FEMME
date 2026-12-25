/**
 * The M10.3 lists (plan D4). Plain labels drafted from the sources in the draft pack
 * (`docs/clinical-governance/M10.3-migraine-pack.draft.json`), not clinically reviewed (DD-047). A trigger is only
 * something she thinks may have played a part; no list says that anything causes anything.
 */
import { term, type Vocabulary } from '../vocabularies/vocabulary.types.js';

const vocabulary = (key: string, title: string, source: string, terms: Vocabulary['terms']): Vocabulary => ({
  key, title, version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source, terms,
});

export const HEAD_AREAS = vocabulary('migraine-head-area', 'Where the headache is', 'M10.3 draft pack: NICE CG150 (one or both sides; head, face or neck)', [
  term('LEFT_SIDE', 'Left side'),
  term('RIGHT_SIDE', 'Right side'),
  term('BOTH_SIDES', 'Both sides'),
  term('FRONT', 'Front', ['forehead']),
  term('TEMPLE', 'Temple', ['temples']),
  term('AROUND_EYE', 'Around or behind the eye', ['behind the eyes']),
  term('BACK', 'Back of the head'),
  term('FACE', 'Face'),
  term('NECK', 'Neck'),
]);

export const MIGRAINE_TRIGGERS = vocabulary('migraine-trigger', 'Possible triggers', 'M10.3 draft pack: NHS migraine page (reviewed 10 March 2026)', [
  term('PERIOD', 'Having a period'),
  term('STRESS', 'Stress'),
  term('ANXIETY_OR_LOW_MOOD', 'Feeling anxious or low'),
  term('TIREDNESS', 'Tiredness', ['tired']),
  term('POOR_SLEEP', 'Poor or too little sleep'),
  term('MISSED_MEAL', 'Missed or late meal', ['skipped meal']),
  term('CAFFEINE', 'Caffeine', ['coffee']),
  term('ALCOHOL', 'Alcohol'),
  term('LITTLE_EXERCISE', 'Not enough exercise'),
  term('OTHER', 'Something else'),
]);

export const WEATHER_WORDS = vocabulary('migraine-weather', 'Weather', 'Plain descriptive words she may choose; no health source links any of them to migraine', [
  term('HOT', 'Hot'),
  term('COLD', 'Cold'),
  term('HUMID', 'Humid'),
  term('DRY', 'Dry'),
  term('WINDY', 'Windy'),
  term('RAINY', 'Rainy', ['rain']),
  term('STORMY', 'Stormy', ['storm']),
  term('BRIGHT_SUN', 'Bright sun', ['glare']),
  term('SUDDEN_CHANGE', 'Sudden change'),
]);

export const MIGRAINE_VOCABULARIES: readonly Vocabulary[] = [HEAD_AREAS, MIGRAINE_TRIGGERS, WEATHER_WORDS];
export const MIGRAINE_LISTS_VERSION = 1;
