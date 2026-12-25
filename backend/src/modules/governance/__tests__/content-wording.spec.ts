import { describe, expect, it } from 'vitest';

import { wordingProblems } from '../content-wording.js';

/** M3.4 D9 (SAF-012). Every sentence here is synthetic. */
describe('wording that is not published', () => {
  it.each([
    'There is nothing to worry about.', 'This is nothing to be concerned about', 'No need to see a doctor.', 'no need to contact your midwife',
    'It is completely harmless.', 'This is harmless', 'That is nothing serious', 'You are perfectly safe.', 'Don’t worry.', 'Do not   worry',
    'no need to call a clinician', 'No need to visit an hospital',
  ])('refuses reassurance: %s', (text) => {
    expect(wordingProblems(text)).toEqual(['FALSE_REASSURANCE']);
  });

  it.each(['Your headache is caused by stress.', 'your lower back pain was caused by exercise', 'Poor sleep is causing your migraines', 'Coffee caused your headache'])('refuses a cause said of her: %s', (text) => {
    expect(wordingProblems(text)).toEqual(['CAUSE_ABOUT_HER']);
  });

  it.each([
    'A headache with vision changes needs care the same day.', 'Iron deficiency can cause anaemia.', 'This is not a diagnosis.',
    'If you are worried, contact your doctor.', 'Some medicines are harmless at low doses for most people; ask a pharmacist.',
  ])('lets plain guidance and general education through: %s', (text) => {
    expect(wordingProblems(text)).toEqual([]);
  });

  it('reads the title as well as the body, and names each kind once', () => {
    expect(wordingProblems('Don’t worry', 'This caused your pain. It is harmless.')).toEqual(['CAUSE_ABOUT_HER', 'FALSE_REASSURANCE']);
  });
});
