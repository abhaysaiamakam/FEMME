/**
 * The M10.1 lists, approved by the owner at the stage A review gate (G1, G2; 2026-12-07) and served with the other
 * vocabularies. Plain labels only: no definition, grade, target or judgement. They are not taken from a clinical source
 * and are not clinically reviewed (DD-047). Alcohol is deliberately not a drink kind (G2).
 */
import { term, type Vocabulary } from '../vocabularies/vocabulary.types.js';
import { BODY_AREA_TERMS } from './body-areas.js';

const vocabulary = (key: string, title: string, terms: Vocabulary['terms']): Vocabulary => ({
  key,
  title,
  version: 1,
  reviewStatus: 'NOT_CLINICALLY_REVIEWED',
  source: 'M10.1 plan: plain everyday labels, approved by the owner 2026-12-07',
  terms,
});

export const ACTIVITY_KINDS = vocabulary('activity-kind', 'Kinds of activity', [
  term('WALKING', 'Walking', ['walk']),
  term('RUNNING', 'Running', ['run', 'jogging']),
  term('CYCLING', 'Cycling', ['cycle ride', 'biking']),
  term('SWIMMING', 'Swimming', ['swim']),
  term('YOGA', 'Yoga'),
  term('STRENGTH', 'Strength training', ['weights', 'gym']),
  term('DANCING', 'Dancing', ['dance']),
  term('SPORT', 'Sport or game'),
  term('HOUSEHOLD_OR_WORK', 'Housework or physical work', ['housework', 'gardening']),
  term('OTHER', 'Other activity'),
]);

/** Food groups only. Nothing that reads as a judgement about food (no "junk", "sweet" or "fried" group): D7. */
export const FOOD_CATEGORIES = vocabulary('food-category', 'Food groups', [
  term('GRAINS', 'Grains', ['rice', 'wheat', 'roti']),
  term('PULSES', 'Pulses and legumes', ['dal', 'beans', 'lentils']),
  term('VEGETABLES', 'Vegetables'),
  term('FRUIT', 'Fruit', ['fruits']),
  term('DAIRY', 'Milk and dairy', ['curd', 'paneer']),
  term('EGGS', 'Eggs', ['egg']),
  term('MEAT', 'Meat', ['chicken', 'mutton']),
  term('FISH', 'Fish and seafood', ['fish']),
  term('NUTS_AND_SEEDS', 'Nuts and seeds', ['nuts']),
  term('OTHER', 'Other food'),
]);

export const DRINK_KINDS = vocabulary('drink-kind', 'Kinds of drink', [
  term('WATER', 'Water'),
  term('TEA', 'Tea', ['chai']),
  term('COFFEE', 'Coffee'),
  term('MILK_DRINK', 'Milk drink', ['buttermilk', 'lassi']),
  term('JUICE', 'Juice'),
  term('SOFT_DRINK', 'Soft drink'),
  term('OTHER', 'Other drink'),
]);

// Version 2 (M10.6/M10.7 plan §6): the pelvis by side, groin, buttocks and back passage added.
// Version 3 (W14): the detailed areas of the body map added. No earlier term changed.
export const PAIN_LOCATIONS: Vocabulary = { ...vocabulary('pain-location', 'Where it hurts', [
  term('HEAD', 'Head'),
  term('BREASTS', 'Breasts', ['breast']),
  term('UPPER_ABDOMEN', 'Upper abdomen', ['stomach']),
  term('LOWER_ABDOMEN', 'Lower abdomen', ['lower tummy']),
  term('PELVIS', 'Pelvis', ['pelvic']),
  term('LOWER_BACK', 'Lower back'),
  term('LEGS', 'Legs', ['leg']),
  term('LEFT_PELVIS', 'Left side of the pelvis'),
  term('RIGHT_PELVIS', 'Right side of the pelvis'),
  term('GROIN', 'Groin'),
  term('BUTTOCKS', 'Buttocks'),
  term('RECTUM', 'Back passage', ['rectum']),
  term('JOINTS', 'Joints'),
  term('WHOLE_BODY', 'All over'),
  term('OTHER', 'Somewhere else'),
  ...BODY_AREA_TERMS,
]), version: 3, source: 'M10.1 plan labels, extended by the M10.6/M10.7 plan (approved 2026-12-13) and by the W14 body map (approved 2026-12-25)' };

export const WELLBEING_VOCABULARIES: readonly Vocabulary[] = [ACTIVITY_KINDS, FOOD_CATEGORIES, DRINK_KINDS, PAIN_LOCATIONS];

export const MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK', 'OTHER'] as const;
export const ACTIVITY_EFFORTS = ['LIGHT', 'MODERATE', 'VIGOROUS'] as const;
