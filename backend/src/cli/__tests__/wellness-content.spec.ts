import { describe, expect, it } from 'vitest';

import { isHealthDomain, isSpecialty } from '../../modules/governance/governed-lists.js';
import { CRISIS_LINE, DEMO_NOTICE, WELLNESS_CONTENT, WELLNESS_NOTICE, WELLNESS_SOURCES } from '../demo-data/wellness-content.js';

/** H4 stage B: the rules the wellness texts must keep, whatever is edited in them later. */
const REASSURING = /\b(normal|nothing to worry|no need to worry|don'?t worry|do not worry|harmless|wait and see|you can wait|safe for you|is safe|are safe|perfectly safe)\b/i;
const DOSE = /\d+(\.\d+)?\s?(mg|mcg|µg|g\b|ml|iu|units?|tablets?|capsules?|pills?|drops?)/i;
// DD-037 stays open: no calorie, weight, portion or macro target, and no talk of losing weight, burning, cheating or detoxing
const TARGETS = /(calor|kcal|kilojoule|macro|portion|\bgrams?\b|\bdiet(ing)?\b|weight[- ]loss|\b(lose|losing|lost|shed) (weight|fat|pounds|kilos)|fat loss|\bburn(s|ing)?\b|detox|cheat|guilt|skinny|slim|clean eating|fasting|\bbmi\b|\bscore\b)/i;

describe('the wellness texts (H4 stage B)', () => {
  const items = WELLNESS_CONTENT;
  const where = (category: string) => items.filter((item) => item.category === category);

  it('are forty-two, each key once, all under the wellness prefix and the governed lists', () => {
    expect(items).toHaveLength(42);
    expect(new Set(items.map((item) => item.key)).size).toBe(42);
    for (const item of items) {
      expect(item.key, item.key).toMatch(/^wellness-[a-z0-9-]+$/);
      expect(isHealthDomain(item.healthDomain), item.key).toBe(true);
      expect(isSpecialty(item.specialty), item.key).toBe(true);
      expect(item.title.length, item.key).toBeLessThanOrEqual(200);
    }
  });

  it('cover breathing, meditation, relaxation, sleep, mental wellbeing, eating and movement by cycle phase, PCOS, pregnancy, postpartum and perimenopause', () => {
    expect(where('BREATHING')).toHaveLength(4);
    expect(where('MEDITATION')).toHaveLength(4);
    expect(where('RELAXATION')).toHaveLength(4);
    expect(where('SLEEP')).toHaveLength(3);
    expect(where('MENTAL')).toHaveLength(6);
    expect(where('CYCLE_NUTRITION').map((item) => item.key)).toEqual(['menstrual', 'follicular', 'ovulation', 'luteal'].map((phase) => `wellness-nutrition-phase-${phase}`));
    expect(where('CYCLE_MOVEMENT').map((item) => item.key)).toEqual(['menstrual', 'follicular', 'ovulation', 'luteal'].map((phase) => `wellness-movement-phase-${phase}`));
    expect(where('PCOS')).toHaveLength(3);
    expect(where('PREGNANCY_MOVEMENT')).toHaveLength(3);
    expect(where('POSTPARTUM')).toHaveLength(2);
    expect(where('PERIMENOPAUSE')).toHaveLength(2);
  });

  it('never say anything is normal, harmless or safe for her, and never tell her she can wait', () => {
    for (const item of items) expect(`${item.title} ${item.body}`, item.key).not.toMatch(REASSURING);
  });

  it('name no medicine, dose or amount', () => {
    for (const item of items) expect(item.body, item.key).not.toMatch(DOSE);
  });

  it('set no calorie, weight, portion or macro target and never speak of losing weight (DD-037 stays open)', () => {
    for (const item of items) expect(`${item.title} ${item.body}`, item.key).not.toMatch(TARGETS);
  });

  it('say that they are not medical or mental healthcare, and that they are demonstration content, in every item', () => {
    for (const item of items) {
      expect(item.body, item.key).toContain(WELLNESS_NOTICE);
      expect(item.body, item.key).toMatch(new RegExp(`${DEMO_NOTICE.replace(/\./g, '\\.')}$`));
    }
  });

  it('say, in every item, when to contact a doctor or emergency services', () => {
    for (const item of items) expect(item.body, item.key).toMatch(/\b(Speak to|Contact|contact|Ask your)\b/);
  });

  it('send every mental wellbeing item, and the postpartum mood item, to emergency or crisis help and to the listings for her region, with no number written here', () => {
    for (const item of [...where('MENTAL'), items.find((entry) => entry.key === 'wellness-postpartum-rest-and-mood')!]) {
      expect(item.body, item.key).toContain(CRISIS_LINE);
      expect(item.body, item.key).not.toMatch(/\d{3,}/);
    }
    expect(CRISIS_LINE).toMatch(/emergency number or a crisis service now/);
    expect(CRISIS_LINE).toMatch(/help listings for your region/);
  });

  it('keep every pregnancy and postpartum movement item asking her midwife or doctor, and the pregnancy ones listing the signs to stop at once', () => {
    for (const item of [...where('PREGNANCY_MOVEMENT'), ...where('POSTPARTUM')]) expect(item.body, item.key).toMatch(/Ask your midwife or doctor/);
    for (const item of where('PREGNANCY_MOVEMENT')) {
      for (const sign of [/bleeding/, /fluid leaking/, /dizziness/, /chest pain/, /swollen calf/, /moving less than usual/]) expect(item.body, item.key).toMatch(sign);
      expect(item.body, item.key).toMatch(/Stop at once/);
    }
    for (const item of items.filter((entry) => !['PREGNANCY_MOVEMENT', 'POSTPARTUM'].includes(entry.category))) expect(item.healthDomain === 'pregnancy' || item.healthDomain === 'postpartum', item.key).toBe(false);
  });

  it('say that a cycle phase is an estimate from her own records, in every cycle-phase item', () => {
    for (const item of [...where('CYCLE_NUTRITION'), ...where('CYCLE_MOVEMENT')]) expect(item.body, item.key).toMatch(/cycle phase here is an estimate from your own records/);
  });

  it('send anyone on medicines, with a condition, pregnant or with a history of difficulty with food to a doctor or dietitian before changing how she eats', () => {
    for (const item of [...where('CYCLE_NUTRITION'), ...where('PCOS')]) expect(item.body, item.key).toMatch(/doctor or a dietitian before changing how you eat/);
  });

  it('use only sources that are defined, each with a real address on an NHS or WHO site', () => {
    for (const item of items) {
      expect(item.sources.length, item.key).toBeGreaterThan(0);
      for (const source of item.sources) expect(WELLNESS_SOURCES[source], `${item.key} ${source}`).toBeDefined();
    }
    for (const source of Object.values(WELLNESS_SOURCES)) expect(source.reference).toMatch(/^https:\/\/(www\.nhs\.uk|www\.who\.int)\//);
  });
});
