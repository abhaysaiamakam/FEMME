import { describe, expect, it } from 'vitest';

import { checkedRecords } from '../../safety/safety-records.js';
import { BODY_AREA_ROWS, BODY_AREA_TERMS, withBroaderPlaces } from '../body-areas.js';
import { PAIN_LOCATIONS } from '../wellbeing-lists.js';

const older = PAIN_LOCATIONS.terms.filter((item) => item.since < 3).map((item) => item.code);

describe('the areas of the body map (W14)', () => {
  it('adds areas after the 15 earlier places and changes none of them', () => {
    expect(PAIN_LOCATIONS.version).toBe(3);
    expect(older).toHaveLength(15);
    expect(PAIN_LOCATIONS.terms.slice(15)).toEqual(BODY_AREA_TERMS);
    expect(BODY_AREA_TERMS.every((item) => item.since === 3 && item.status === 'ACTIVE')).toBe(true);
  });

  it('gives every sided area both sides, inside the same broader place', () => {
    const within = new Map(BODY_AREA_ROWS.map(([code, , broad]) => [code, broad]));
    for (const [code, broad] of within) {
      const other = code.endsWith('_LEFT') ? code.replace(/_LEFT$/, '_RIGHT') : code.endsWith('_RIGHT') ? code.replace(/_RIGHT$/, '_LEFT') : null;
      if (other) expect(within.get(other), code).toBe(broad);
    }
  });

  it('names a broader place only when it is one of the earlier places', () => {
    for (const [code, , within] of BODY_AREA_ROWS) if (within !== null) expect(older, code).toContain(within);
  });

  it('adds the broader place after what she chose, once', () => {
    expect(withBroaderPlaces(['TEMPLE_LEFT', 'TEMPLE_RIGHT'])).toEqual(['TEMPLE_LEFT', 'TEMPLE_RIGHT', 'HEAD']);
    expect(withBroaderPlaces(['HEAD', 'KNEE_LEFT'])).toEqual(['HEAD', 'KNEE_LEFT', 'LEGS']);
    expect(withBroaderPlaces(['CHEST_MIDDLE', 'OTHER', 'NOT_A_PLACE'])).toEqual(['CHEST_MIDDLE', 'OTHER', 'NOT_A_PLACE']);
    expect(withBroaderPlaces([])).toEqual([]);
  });

  it('lets a safety rule about a broad place see a detailed area of it', () => {
    const [{ record }] = checkedRecords('SYMPTOM', { id: 'r1', userId: 'u1', termCode: 'HEADACHE', painScore: 8, painLocations: ['TEMPLE_LEFT'] });
    expect(record).toMatchObject({ painLocations: ['TEMPLE_LEFT', 'HEAD'] });
  });
});
