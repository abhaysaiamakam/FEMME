import { describe, expect, it } from 'vitest';

import { isSpecialty } from '../../modules/governance/governed-lists.js';
import { EDUCATION_SOURCES, PREGNANCY_EDUCATION } from '../demo-data/pregnancy-education.js';

/** H3 stage B: the rules the education texts must keep, whatever is edited in them later. */
const REASSURING = /\b(normal|nothing to worry|no need to worry|don'?t worry|do not worry|harmless|wait and see|you can wait|safe for you|is safe|are safe|perfectly safe)\b/i;
const DOSE = /\d+(\.\d+)?\s?(mg|mcg|µg|g\b|ml|iu|units?|tablets?|capsules?|pills?|drops?)/i;

describe('the pregnancy education texts (H3 stage B)', () => {
  const items = PREGNANCY_EDUCATION;
  const weeks = items.filter((item) => item.key.startsWith('pregnancy-week-'));

  it('are fifty-six: thirty-seven weeks, three trimesters, sixteen topics, each key once', () => {
    expect(items).toHaveLength(56);
    expect(new Set(items.map((item) => item.key)).size).toBe(56);
    expect(weeks).toHaveLength(37);
    expect(items.filter((item) => item.key.startsWith('pregnancy-trimester-'))).toHaveLength(3);
    expect(items.filter((item) => item.key.startsWith('pregnancy-topic-'))).toHaveLength(16);
  });

  it('give a week for every week from 4 to 40, keyed so that a screen can ask from her week', () => {
    expect(weeks.map((item) => item.key)).toEqual(Array.from({ length: 37 }, (_, i) => `pregnancy-week-${String(i + 4).padStart(2, '0')}`));
  });

  it('never say anything is normal, harmless or safe for her, and never tell her she can wait', () => {
    for (const item of items) expect(`${item.title} ${item.body}`, item.key).not.toMatch(REASSURING);
  });

  it('name no medicine, dose or amount to take', () => {
    for (const item of items) expect(item.body, item.key).not.toMatch(DOSE);
  });

  it('end every week and trimester with when to contact her care team, and every one with the demonstration notice', () => {
    for (const item of [...weeks, ...items.filter((entry) => entry.key.startsWith('pregnancy-trimester-'))]) expect(item.body, item.key).toMatch(/Contact your midwife, doctor or maternity unit now if/);
    for (const item of items) expect(item.body, item.key).toMatch(/demonstration content and has not been clinically reviewed\.$/);
  });

  it('say, in the late weeks, to contact the maternity unit when the baby moves less, and to do so at once', () => {
    for (const item of weeks.filter((entry) => Number(entry.key.slice(-2)) >= 28)) expect(item.body, item.key).toMatch(/moving less than usual/);
    expect(items.find((item) => item.key === 'pregnancy-week-28')!.body).toMatch(/straight away; do not wait/);
  });

  it('keep the medicines items asking first, and never telling her to stop a medicine on her own', () => {
    for (const item of items.filter((entry) => entry.key.startsWith('pregnancy-topic-medication-'))) {
      expect(item.specialty).toBe('clinical-pharmacy');
      expect(item.body, item.key).toMatch(/Ask|ask|speak to your doctor/);
      expect(item.body, item.key).not.toMatch(/\b(stop taking|you can stop|you should stop)\b/i);
    }
    expect(items.find((item) => item.key === 'pregnancy-topic-medication-safety-general')!.body).toMatch(/Do not stop a prescribed medicine on your own/);
  });

  it('use a governed specialty, a short title, and only sources that are defined, each with a real address', () => {
    for (const item of items) {
      expect(isSpecialty(item.specialty), item.key).toBe(true);
      expect(item.title.length, item.key).toBeLessThanOrEqual(200);
      expect(item.sources.length, item.key).toBeGreaterThan(0);
      for (const source of item.sources) expect(EDUCATION_SOURCES[source], `${item.key} ${source}`).toBeDefined();
    }
    for (const source of Object.values(EDUCATION_SOURCES)) expect(source.reference).toMatch(/^https:\/\/(www\.nhs\.uk|www\.who\.int)\//);
  });
});
