/**
 * Body areas for acne, hair growth and hair loss (M10.4, D3 and D5). Plain labels, not clinically reviewed (DD-047). Areas
 * only: nothing here is a score, and no score is computed from them (DD-017 stays open).
 */
import { term, type Vocabulary } from '../vocabularies/vocabulary.types.js';

export const BODY_AREAS: Vocabulary = {
  key: 'skin-hair-area',
  title: 'Where on the body',
  version: 1,
  reviewStatus: 'NOT_CLINICALLY_REVIEWED',
  source: 'M10.4 draft pack: plain names of the areas the 2023 international guideline’s hair and skin signs concern',
  terms: [
    term('SCALP', 'Scalp', ['head']),
    term('FACE', 'Face'),
    term('UPPER_LIP', 'Upper lip'),
    term('CHIN', 'Chin', ['jaw']),
    term('NECK', 'Neck'),
    term('CHEST', 'Chest'),
    term('UPPER_BACK', 'Upper back'),
    term('LOWER_BACK', 'Lower back'),
    term('UPPER_ABDOMEN', 'Upper abdomen', ['stomach']),
    term('LOWER_ABDOMEN', 'Lower abdomen', ['lower tummy']),
    term('UPPER_ARMS', 'Upper arms'),
    term('THIGHS', 'Thighs'),
  ],
};
export const SKIN_HAIR_LISTS_VERSION = 1;
