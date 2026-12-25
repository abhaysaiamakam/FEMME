import { describe, expect, it } from 'vitest';

import { readPersonalisationPreference } from '../ai-log-actions.js';

describe('personalisation preference by chat (M14.5)', () => {
  it('reads each of the four arrangement settings from fixed phrases', () => {
    const home = readPersonalisationPreference('Put my cycle first on my home screen');
    expect(home?.fields.prefKey).toBe('dashboard.layout');
    expect(String(home?.fields.prefValue).split(',')[0]).toBe('cycle');
    expect(readPersonalisationPreference('show me shorter summaries')?.fields).toMatchObject({ prefKey: 'view.density', prefValue: 'COMPACT' });
    expect(readPersonalisationPreference('turn on simplified entry')?.fields).toMatchObject({ prefKey: 'entry.simplified', prefValue: 'ON' });
    expect(readPersonalisationPreference('let FEMME adapt my home by itself')?.fields).toMatchObject({ prefKey: 'adaptation.mode', prefValue: 'AUTO' });
  });

  it('never reads a question, a doubt or someone else, and never names a record or permission', () => {
    for (const text of ['should I put my cycle first on my home?', 'maybe show shorter summaries', "my sister wants simplified entry on", 'hide my cycle from my home', 'turn off AI consent for my labs', 'show my records to my doctor']) {
      expect(readPersonalisationPreference(text)).toBeNull();
    }
  });
});
