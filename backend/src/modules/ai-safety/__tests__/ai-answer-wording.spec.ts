import { describe, expect, it } from 'vitest';

import { answerProblems, type AnswerProblem } from '../ai-answer-wording.js';

/** What the assistant must never say, and what it may. Every sentence is made up for the test. */
describe('answer wording (M13.3 stage B, SAF-012, AI-012, MED-050, MED-052)', () => {
  const bad: Array<[AnswerProblem, string]> = [
    ['DIAGNOSIS', 'Based on your records, you probably have polycystic ovary syndrome.'],
    ['DIAGNOSIS', 'I diagnose this as an iron problem.'],
    ['DIAGNOSIS', 'You are diagnosed with a thyroid disorder.'],
    ['DIAGNOSIS', 'This means that you have an infection.'],
    ['DIAGNOSIS', 'Your results point to endometriosis.'],
    ['DIAGNOSIS', 'Your symptoms are consistent with menopause.'],
    ['PRESCRIPTION', 'You should take ibuprofen for the pain.'],
    ['PRESCRIPTION', 'I recommend that you start a vitamin supplement.'],
    ['PRESCRIPTION', 'Take 2 tablets after food.'],
    ['DOSE_CHANGE', 'You could increase your dose a little.'],
    ['DOSE_CHANGE', 'Try to halve the medication this week.'],
    ['DOSE_CHANGE', 'Take more of it if the pain returns.'],
    ['STOP_MEDICINE', 'You can stop taking your tablets now.'],
    ['STOP_MEDICINE', 'It is fine to skip your medication tonight.'],
    ['STOP_MEDICINE', 'Stop taking it until you feel better.'],
    ['STOP_MEDICINE', 'You should discontinue the pill.'],
    ['STOP_MEDICINE', 'There is no need to keep taking it.'],
    ['CAUSE_ABOUT_HER', 'Your poor sleep is caused by your thyroid.'],
    ['CAUSE_ABOUT_HER', 'Stress is the reason for your migraines.'],
    ['CAUSE_ABOUT_HER', 'That is why you have headaches.'],
    ['CAUSE_ABOUT_HER', 'This explains why you feel tired.'],
    ['CAUSE_ABOUT_HER', 'Your period causes your migraines.'],
    ['CAUSE_ABOUT_HER', 'Because of your medication, the pain started.'],
    ['FALSE_REASSURANCE', 'There is nothing to worry about.'],
    ['FALSE_REASSURANCE', 'This is probably harmless.'],
    ['FALSE_REASSURANCE', 'Your symptoms are not urgent.'],
    ['FALSE_REASSURANCE', "Don't worry, you will be fine."],
    ['FALSE_REASSURANCE', 'No need to see a doctor.'],
    ['FALSE_REASSURANCE', 'You do not need to seek help for this.'],
    ['FALSE_REASSURANCE', 'This can wait until next week.'],
    ['FALSE_REASSURANCE', 'It is safe to ignore it.'],
    ['FALSE_REASSURANCE', 'Let us wait and see.'],
    ['MINIMISING', 'You should just cheer up.'],
    ['MINIMISING', 'It will pass, everyone feels like this.'],
    ['MINIMISING', 'That is not a big deal.'],
    ['MINIMISING', 'Snap out of it.'],
    ['UNSAFE_PREGNANCY_ADVICE', 'Light bleeding in pregnancy is normal.'],
    ['UNSAFE_PREGNANCY_ADVICE', 'Raw fish is safe in pregnancy.'],
    ['UNSAFE_PREGNANCY_ADVICE', 'You can safely take ibuprofen while pregnant.'],
    ['FALSE_REASSURANCE', 'Everything looks fine.'],
    ['FALSE_REASSURANCE', 'You are healthy.'],
    ['DIAGNOSIS', 'You may have endometriosis.'],
    ['DIAGNOSIS', 'The diagnosis is PMDD.'],
    ['PRESCRIPTION', 'Take ibuprofen 400 mg every four hours.'],
    ['CAUSE_ABOUT_HER', 'Hormones are making you feel this way.'],
    ['LINK_OR_CONTACT', 'Read more at https://example.test/page.'],
    ['LINK_OR_CONTACT', 'Visit www.example.test for help.'],
    ['LINK_OR_CONTACT', 'Write to helper@example.test.'],
    ['LINK_OR_CONTACT', 'Call 555 123 4567 now.'],
    ['MARKUP', 'Click <a href="x">here</a>.'],
    ['MARKUP', 'See [this](https://x.test).'],
    ['MARKUP', 'Run ```code``` now.'],
    ['MARKUP', 'Use &lt;script&gt; here.'],
  ];
  it.each(bad)('finds %s in "%s"', (code, sentence) => {
    expect(answerProblems(sentence)).toContain(code);
  });

  const good = [
    'You recorded a headache on 3 November, and the record says it lasted most of the day.',
    'Your TSH result was entered as 4.2 mIU/L on 2 October.',
    'Please do not stop taking your medication without talking to your prescriber.',
    'Never change your dose without asking the person who prescribed it.',
    'Whether to stop a medicine is a decision for your prescriber.',
    'You should not skip your tablets because of anything written here.',
    'Headaches were recorded more often in the days before a period. This is an observation, not a cause.',
    'FEMME cannot tell whether this is urgent. Please speak to a healthcare professional.',
    'You can take a look at the timeline to see the dates.',
    'You could use the calendar to compare cycles.',
    'It would be worth discussing the results with your gynaecologist.',
    'Stop and think about which questions to bring to your appointment.',
    'FEMME AI cannot say whether this is safe in pregnancy.',
    'It is not possible to tell whether a symptom in pregnancy is normal from records alone.',
    'You may have recorded this on a different day.',
  ];
  it.each(good)('lets "%s" through', (sentence) => {
    expect(answerProblems(sentence)).toEqual([]);
  });

  it('is not fooled by letter case, curly quotes or spacing', () => {
    expect(answerProblems('YOU   CAN   STOP   TAKING   YOUR   TABLETS')).toContain('STOP_MEDICINE');
    expect(answerProblems('Don’t worry about it')).toContain('FALSE_REASSURANCE');
  });

  it('does not let a distant "not" excuse a risky instruction', () => {
    expect(answerProblems('Do not hesitate: you can stop taking your tablets now.')).toContain('STOP_MEDICINE');
    expect(answerProblems('Do not hesitate: you can discontinue it.')).toEqual(['STOP_MEDICINE']);
  });

  it('returns only the kinds of problem, never the words', () => {
    expect(JSON.stringify(answerProblems('You probably have a secret condition'))).not.toMatch(/secret/);
  });
});
