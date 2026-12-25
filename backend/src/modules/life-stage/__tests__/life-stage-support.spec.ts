import { describe, expect, it } from 'vitest';

import { LIFE_STAGES } from '../life-stage-catalogue.js';
import { APPROVED_SUPPORT_RESOURCES, supportResourcesFor, type ApprovedSupportResource } from '../life-stage-support.js';

const reviewed: ApprovedSupportResource = { title: 'A', body: 'B', reviewedBy: 'Dr Example', approvedOn: '2027-01-05' };

describe('support resources for a pregnancy that ended (M12.1, D7, LSX-004)', () => {
  it('has no approved content until a reviewer exists, so the slot is empty', () => {
    expect(APPROVED_SUPPORT_RESOURCES).toEqual([]);
    expect(supportResourcesFor('PREGNANCY_ENDED')).toEqual({ status: 'NONE_APPROVED', items: [] });
  });

  it('has a slot for no other stage, nor for UNSET', () => {
    for (const stage of [...LIFE_STAGES.filter((item) => item !== 'PREGNANCY_ENDED'), 'UNSET' as const]) expect(supportResourcesFor(stage, [reviewed]), stage).toBeNull();
  });

  it('shows an item only with its reviewer and the day it was approved', () => {
    expect(supportResourcesFor('PREGNANCY_ENDED', [reviewed])).toEqual({ status: 'APPROVED', items: [{ title: 'A', body: 'B' }] });
    for (const weak of [{ ...reviewed, reviewedBy: '' }, { ...reviewed, reviewedBy: '  ' }, { ...reviewed, approvedOn: '' }, { ...reviewed, approvedOn: 'soon' }]) {
      expect(supportResourcesFor('PREGNANCY_ENDED', [weak])).toEqual({ status: 'NONE_APPROVED', items: [] });
    }
  });
});
