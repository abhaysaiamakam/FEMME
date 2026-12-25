import { describe, expect, it } from 'vitest';

import { isSpecialty } from '../../modules/governance/governed-lists.js';
import { HOME_SOURCES, PREGNANCY_HOME } from '../demo-data/pregnancy-home.js';

/** The Pregnancy home texts keep the rules of the education texts, and the shape the screen reads. */
const REASSURING = /\b(normal|nothing to worry|no need to worry|don'?t worry|do not worry|harmless|wait and see|you can wait|safe for you|is safe|are safe|perfectly safe)\b/i;
const DOSE = /\d+(\.\d+)?\s?(mg|mcg|µg|g\b|ml|iu|units?|tablets?|capsules?|pills?|drops?)/i;

describe('the Pregnancy home texts (W4)', () => {
  const weeks = PREGNANCY_HOME.filter((item) => item.key.startsWith('pregnancy-home-week-'));
  const line = (body: string, label: string) => body.split('\n').find((row) => row.startsWith(`${label}: `));

  it('hold every week from 5 to 40 once, with the four lines the screen places', () => {
    expect(weeks.map((item) => Number(item.key.slice(-2)))).toEqual(Array.from({ length: 36 }, (_, i) => i + 5));
    for (const item of weeks) for (const label of ['Size', 'Growing', 'Notice', 'Keep in mind']) expect(line(item.body, label), `${item.key} ${label}`).toBeDefined();
  });

  it('never reassure, name no dose, and always carry the demonstration notice', () => {
    for (const item of PREGNANCY_HOME) {
      expect(`${item.title} ${item.body}`, item.key).not.toMatch(REASSURING);
      expect(item.body, item.key).not.toMatch(DOSE);
      expect(item.body, item.key).toMatch(/demonstration content and has not been clinically reviewed\.$/);
    }
  });

  it('end every week with when to contact her care team', () => {
    for (const item of weeks) expect(item.body, item.key).toMatch(/Contact your midwife, doctor or maternity unit now if/);
  });

  it('put her own plan first wherever food is suggested, for each stage', () => {
    for (const stage of ['early', 'middle', 'late']) expect(PREGNANCY_HOME.find((item) => item.key === `pregnancy-home-food-${stage}`)!.body).toMatch(/plan from your doctor or dietitian comes first/);
  });

  it('use governed specialties and defined government or medical sources', () => {
    for (const item of PREGNANCY_HOME) {
      expect(isSpecialty(item.specialty), item.key).toBe(true);
      for (const source of item.sources) expect(HOME_SOURCES[source], item.key).toBeDefined();
    }
    expect(HOME_SOURCES.NIN_PREGNANCY.reference).toMatch(/^https:\/\/en\.vikaspedia\.in\//);
  });
});
