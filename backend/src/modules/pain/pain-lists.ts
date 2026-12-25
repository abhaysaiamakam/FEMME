/**
 * How a pain felt (M10.6/M10.7, plan §4). Plain words, not clinically reviewed (DD-047).
 */
import { term, type Vocabulary } from '../vocabularies/vocabulary.types.js';

export const PAIN_FEELS: Vocabulary = {
  key: 'pain-feel',
  title: 'How the pain felt',
  version: 1,
  reviewStatus: 'NOT_CLINICALLY_REVIEWED',
  source: 'M10.6/M10.7 plan: plain everyday words',
  terms: [term('CRAMPING', 'Cramping'), term('STABBING', 'Stabbing', ['sharp']), term('DULL', 'Dull ache', ['aching']), term('BURNING', 'Burning'), term('PRESSURE', 'Pressure or heaviness', ['heavy'])],
};
export const PAIN_LISTS_VERSION = 1;
