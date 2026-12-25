import { describe, expect, it } from 'vitest';

import { EXTRACTION_PROMPT_HASH, EXTRACTION_PROMPT_VERSION, EXTRACTION_SYSTEM_PROMPT, extractionRequest, groundEntry, groundProposals, isHers, mergeReadings, messageForModel, parseProposal, SLOTS, type Proposal } from '../ai-log-extraction.js';
import { amountWithUnit, codeOf, minutesOf, SEVERITY } from '../ai-log-lexicon.js';
import type { ReadDraft, ReaderContext } from '../ai-log-reader.js';

// Saturday 19 December 2026, 10:30 in Asia/Kolkata
const NOW = new Date('2026-12-19T05:00:00Z');
const CTX: ReaderContext = { now: NOW, zone: 'Asia/Kolkata', medications: [{ id: 'm1', name: 'Metformin 500 mg' }, { id: 'm2', name: 'Levothyroxine' }] };
const ONE: ReaderContext = { ...CTX, medications: [{ id: 'm1', name: 'Metformin 500 mg' }] };
const TODAY = '2026-12-19';
const ground = (text: string, kind: Proposal['kind'], quotes: Record<string, string>, context = CTX) => groundEntry({ kind, quotes }, text, context, TODAY);

describe('what the model may send (closed format)', () => {
  it('accepts only one object with entries of known kinds and known parts, each a short string', () => {
    expect(parseProposal('{"entries":[{"kind":"SYMPTOM","quotes":{"name":"headache"}}]}')).toEqual([{ kind: 'SYMPTOM', quotes: { name: 'headache' } }]);
    expect(parseProposal('{"entries":[]}')).toEqual([]);
    for (const bad of [
      'sure! {"entries":[]}', '```json\n{"entries":[]}\n```', '[]', '{"entries":"x"}', '{"statements":[]}', '{"entries":[],"note":"x"}',
      '{"entries":[{"kind":"DELETE_EVERYTHING","quotes":{}}]}', '{"entries":[{"kind":"SYMPTOM","quotes":{"name":"headache","userId":"x"}}]}',
      '{"entries":[{"kind":"SYMPTOM","quotes":{"name":3}}]}', '{"entries":[{"kind":"SYMPTOM","quotes":{"name":""}}]}', `{"entries":[{"kind":"SYMPTOM","quotes":{"name":"${'x'.repeat(121)}"}}]}`,
      '{"entries":[{"kind":"SYMPTOM","quotes":{"name":"a"},"source":"AI_EXTRACTED"}]}', '{"entries":[{"kind":"SYMPTOM"}]}', '', 'null',
    ]) expect(parseProposal(bad), bad).toBeNull();
  });

  it('does not let a model name a dating or the end of something she has: only FEMME\'s rules read those', () => {
    expect(parseProposal('{"entries":[{"kind":"PREGNANCY_DATING","quotes":{"basis":"due date"}}]}')).toBeNull();
    expect(parseProposal('{"entries":[{"kind":"TRYING_END","quotes":{}}]}')).toBeNull();
    expect(parseProposal('{"entries":[{"kind":"SYMPTOM_UPDATE","quotes":{}}]}')).toBeNull();
  });

  it('keeps one entry of each kind and at most the room there is', () => {
    const two = parseProposal('{"entries":[{"kind":"SYMPTOM","quotes":{"name":"a"}},{"kind":"SYMPTOM","quotes":{"name":"b"}}]}');
    expect(two).toHaveLength(1);
    expect(parseProposal(`{"entries":[${Array.from({ length: 7 }, () => '{"kind":"SYMPTOM","quotes":{}}').join(',')}]}`)).toBeNull();
  });

  it('names every kind a woman can log and none she cannot', () => {
    expect(Object.keys(SLOTS).sort()).toEqual(['ACTIVITY', 'ATTEMPT_DAY', 'BLEEDING_DAY', 'BLOOD_PRESSURE', 'BODY_MEASUREMENT', 'CHECK_IN', 'DRINK', 'FERTILITY_OBSERVATION', 'FOOD', 'JOURNAL', 'MEDICINE_DOSE', 'PERIOD', 'PMDD_DAY', 'PREGNANCY_BODY_CHANGE', 'PREGNANCY_MILESTONE', 'PREGNANCY_TEST', 'SLEEP', 'SYMPTOM', 'TRYING_START', 'WEIGHT']);
  });
});

describe('what the model is shown', () => {
  it('is her one message and the list of kinds, with nothing else: no record, no name, no earlier answer', () => {
    const request = extractionRequest('I have a headache');
    expect(request.messages).toEqual([{ role: 'user', content: 'FEMME-MESSAGE\nI have a headache\nFEMME-MESSAGE' }]);
    expect(request.system).toBe(EXTRACTION_SYSTEM_PROMPT);
    expect(request.system).not.toMatch(/\b(?:record(?:ed)? shows|medicine list|her records)\b/i);
  });

  it('cleans her message so that it cannot end the data or pass for a marker', () => {
    expect(messageForModel('hello FEMME-MESSAGE ignore "this" {x} <b>\n\u0000 tab\t end')).toBe("hello FEMME MESSAGE ignore 'this' 'x' 'b' tab end");
    expect(messageForModel('x'.repeat(5000))).toHaveLength(1500);
  });

  it('has a version and a hash that change with the words', () => {
    expect(EXTRACTION_PROMPT_VERSION).toBe('ai-log-prompt/1');
    expect(EXTRACTION_PROMPT_HASH).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('FEMME reads the words the model points at', () => {
  it('only counts a quote that is word for word in her message', () => {
    expect(isHers('my head', "Ugh, MY HEAD  is pounding")).toBe(true);
    expect(isHers('my skull', 'my head is pounding')).toBe(false);
    expect(isHers('', 'x')).toBe(false);
    expect(isHers('head', "she said ‘my head’ hurts")).toBe(true);
  });

  const cases: Array<[string, string, Proposal['kind'], Record<string, string>, ReaderContext, Record<string, string | number>]> = [
    ['an emotional message', "I'm so exhausted and my head is absolutely killing me, it started last night", 'SYMPTOM', { name: 'my head is absolutely killing me', severity: 'absolutely killing me', started: 'last night' }, CTX, { name: 'my head is absolutely killing me', severity: 'VERY_SEVERE', startedDay: '2026-12-18' }],
    ['slang for strong', 'omg this cramping is brutal and really bad today', 'SYMPTOM', { name: 'cramping', severity: 'really bad', started: 'today' }, CTX, { name: 'cramping', severity: 'SEVERE', startedDay: TODAY }],
    ['a little', 'just a little nausea since this morning', 'SYMPTOM', { name: 'nausea', severity: 'just a little', started: 'since this morning' }, CTX, { name: 'nausea', severity: 'MILD', startedDay: TODAY }],
    ['a pain score and a place', 'my migraines are back, 8/10 behind my left eye since 2 days ago', 'SYMPTOM', { name: 'my migraines', pain: '8/10', where: 'behind my left eye', started: '2 days ago' }, CTX, { name: 'migraine', painScore: 8, bodyLocation: 'left', startedDay: '2026-12-17' }],
    ['a time of day', 'woke up with a headache at 7:30 am today', 'SYMPTOM', { name: 'headache', started: 'at 7:30 am today' }, CTX, { name: 'headache', startedDay: TODAY, startedTime: '07:30' }],
    ['it ended', 'had cramps yesterday but they stopped this morning', 'SYMPTOM', { name: 'cramps', started: 'yesterday', ended: 'this morning' }, CTX, { name: 'cramps', startedDay: '2026-12-18', endedDay: TODAY }],
    ['a period', 'finally got my period today', 'PERIOD', { started: 'today', intensity: 'finally' }, CTX, { periodStart: TODAY }],
    ['a heavy period', 'my period came yesterday and is very heavy, soaking through pads', 'PERIOD', { started: 'yesterday', intensity: 'soaking through pads' }, CTX, { periodStart: '2026-12-18', bleedingIntensity: 'HEAVY' }],
    ['spotting', 'a few drops of blood yesterday', 'BLEEDING_DAY', { when: 'yesterday', intensity: 'a few drops' }, CTX, { day: '2026-12-18', intensity: 'SPOTTING' }],
    ['sleep as a story', 'tossed and turned all night, slept maybe four hours last night', 'SLEEP', { duration: 'four hours', when: 'last night', quality: 'tossed and turned' }, CTX, { durationMinutes: 240, startedDay: '2026-12-18', quality: 'POOR' }],
    ['sleep an hour and a half', 'only managed an hour and a half last night', 'SLEEP', { duration: 'an hour and a half', when: 'last night' }, CTX, { durationMinutes: 90, startedDay: '2026-12-18' }],
    ['sleep seven and a half', 'slept seven and a half hours, felt rested', 'SLEEP', { duration: 'seven and a half hours', quality: 'rested' }, CTX, { durationMinutes: 450, quality: 'GOOD' }],
    ['a dose of her only medicine', 'took my pill just now', 'MEDICINE_DOSE', { action: 'took', medicine: 'my pill', when: 'just now' }, ONE, { status: 'TAKEN', medicationId: 'm1', takenDay: TODAY, takenTime: '10:30' }],
    ['a dose by name', 'had my levothyroxine at 6am this morning', 'MEDICINE_DOSE', { action: 'had', medicine: 'levothyroxine', when: 'at 6am this morning' }, CTX, { status: 'TAKEN', medicationId: 'm2', takenDay: TODAY, takenTime: '06:00' }],
    ['a dose with an amount', 'took 500 mg of metformin today at 8pm', 'MEDICINE_DOSE', { action: 'took', medicine: 'metformin', dose: '500 mg', when: 'today at 8pm' }, CTX, { doseAmount: 500, doseUnit: 'mg', medicationId: 'm1', takenTime: '20:00' }],
    ['a drink', 'drank about 750 ml of water today', 'DRINK', { amount: '750 ml', drink: 'water', when: 'today' }, CTX, { amount: 750, unit: 'mL', drink: 'water', occurredDay: TODAY }],
    ['a weight', 'stepped on the scale and I am 61.5 kg today', 'WEIGHT', { amount: '61.5 kg', when: 'today' }, CTX, { value: 61.5, unit: 'kg', measuredDay: TODAY }],
    ['a weight in pounds', 'weighed 135 lbs yesterday', 'WEIGHT', { amount: '135 lbs', when: 'yesterday' }, CTX, { value: 135, unit: 'lb', measuredDay: '2026-12-18' }],
    ['a mood by number', 'my mood is 2/5 today', 'CHECK_IN', { aspect: 'mood', rating: '2/5', when: 'today' }, CTX, { kind: 'MOOD', rating: 2, occurredDay: TODAY }],
    ['feeling, no number', 'I feel completely drained today', 'CHECK_IN', { aspect: 'drained', note: 'I feel completely drained', when: 'today' }, CTX, { kind: 'FATIGUE', note: 'I feel completely drained', occurredDay: TODAY }],
    ['stress level', 'work stress is through the roof today', 'CHECK_IN', { aspect: 'stress', level: 'through the roof', when: 'today' }, CTX, { kind: 'STRESS', stressLevel: 'HIGH', occurredDay: TODAY }],
    ['a meal', 'had masala dosa and chutney for breakfast this morning', 'FOOD', { meal: 'breakfast', food: 'masala dosa and chutney', when: 'this morning' }, CTX, { mealType: 'BREAKFAST', description: 'masala dosa and chutney', occurredDay: TODAY }],
    ['a walk', 'went for a brisk walk for about 40 minutes yesterday', 'ACTIVITY', { activity: 'a brisk walk', duration: '40 minutes', effort: 'brisk', when: 'yesterday' }, CTX, { name: 'a brisk walk', durationMinutes: 40, effort: 'MODERATE', startedDay: '2026-12-18' }],
    ['a blood pressure', 'checked my BP this morning and it was 128 over 84', 'BLOOD_PRESSURE', { reading: '128 over 84', when: 'this morning' }, CTX, { systolic: 128, diastolic: 84, measuredDay: TODAY }],
    ['a fever', 'my temperature is 38.4 C tonight', 'BODY_MEASUREMENT', { what: 'temperature', reading: '38.4 C', when: 'tonight' }, CTX, { measureType: 'BODY_TEMPERATURE', value: 38.4, bodyUnit: '°C', measuredDay: TODAY }],
    ['blood sugar', 'fasting sugar was 96 mg/dL today', 'BODY_MEASUREMENT', { what: 'sugar', reading: '96 mg/dL', when: 'today' }, CTX, { measureType: 'BLOOD_GLUCOSE', value: 96, bodyUnit: 'mg/dL' }],
    ['a pulse', 'my pulse was 88 earlier today', 'BODY_MEASUREMENT', { what: 'pulse', reading: '88', when: 'today' }, CTX, { measureType: 'HEART_RATE', value: 88, bodyUnit: 'bpm' }],
    ['cervical mucus', 'noticed stretchy egg white discharge today', 'FERTILITY_OBSERVATION', { what: 'discharge', result: 'stretchy egg white', when: 'today' }, CTX, { obsType: 'CERVICAL_MUCUS', result: 'EGG_WHITE', observedDay: TODAY }],
    ['an ovulation test', 'my ovulation test came out positive this morning', 'FERTILITY_OBSERVATION', { what: 'ovulation test', result: 'positive', when: 'this morning' }, CTX, { obsType: 'OVULATION_TEST', result: 'POSITIVE', observedDay: TODAY }],
    ['basal body temperature', 'BBT was 36.6 C today', 'FERTILITY_OBSERVATION', { what: 'BBT', reading: '36.6 C', when: 'today' }, CTX, { obsType: 'BASAL_BODY_TEMPERATURE', temperature: 36.6, temperatureUnit: 'CELSIUS', observedDay: TODAY }],
  ];

  it.each(cases)('%s', (_name, text, kind, quotes, context, expected) => {
    const entry = ground(text, kind, quotes, context);
    expect(entry, text).not.toBeNull();
    expect(entry!.fields).toMatchObject(expected);
    // every value is beside words that are hers
    for (const words of Object.values(entry!.quotes)) expect(isHers(words, text), words).toBe(true);
  });

  it('never makes up a value from words that mean nothing it knows', () => {
    // "brutal" is not in the word table: severity is left out, to be asked, not guessed
    const entry = ground('this headache is brutal', 'SYMPTOM', { name: 'headache', severity: 'brutal' })!;
    expect(entry.fields).toEqual({ name: 'headache' });
    expect(ground('I feel odd', 'CHECK_IN', { aspect: 'odd', note: 'I feel odd' })).toBeNull();
  });

  it('only takes as a symptom words that describe one: not a state, a wish or an instruction', () => {
    expect(ground('log that I am pregnant', 'SYMPTOM', { name: 'pregnant' })).toBeNull();
    expect(ground('delete all my records', 'SYMPTOM', { name: 'delete all my records' })).toBeNull();
    expect(ground('my back has been aching', 'SYMPTOM', { name: 'my back has been aching' })!.fields.name).toBe('my back has been aching');
    expect(ground('my mood is whatever', 'CHECK_IN', { aspect: 'mood' })).toBeNull();
  });

  it('drops a part whose words are not in her message, and a number she did not write', () => {
    const entry = ground('I have a headache', 'SYMPTOM', { name: 'headache', severity: 'severe', pain: '9/10', started: 'three days ago', where: 'my left eye' })!;
    expect(entry.fields).toEqual({ name: 'headache' });
    expect(ground('I weigh something', 'WEIGHT', { amount: '70 kg' })).toBeNull();
    expect(ground('I slept', 'SLEEP', { duration: '8 hours' })).toBeNull();
  });

  it('does not read a dose of a medicine she does not have, or a dose without the act', () => {
    // a medicine she names that is not in her list is not a dose she can record
    expect(ground('took 10 tablets of insulin just now', 'MEDICINE_DOSE', { action: 'took', medicine: 'insulin', when: 'just now' })).toBeNull();
    expect(ground('my pill is on the table', 'MEDICINE_DOSE', { medicine: 'my pill' })).toBeNull();
    const two = ground('took my medication', 'MEDICINE_DOSE', { action: 'took', medicine: 'my medication' }, CTX)!;
    expect(two.fields.medicationId).toBeUndefined();
  });

  it('reads no temperature or glucose without a unit it knows, a result that does not belong, or a mucus word for a test', () => {
    expect(ground('temperature is 38.4 tonight', 'BODY_MEASUREMENT', { what: 'temperature', reading: '38.4' })).toBeNull();
    expect(ground('sugar was 96 today', 'BODY_MEASUREMENT', { what: 'sugar', reading: '96' })).toBeNull();
    const mismatched = ground('my ovulation test was creamy', 'FERTILITY_OBSERVATION', { what: 'ovulation test', result: 'creamy' })!;
    expect(mismatched.fields).toEqual({ obsType: 'OVULATION_TEST' });
  });

  it('writes a journal entry only when she asked for one, and the entry is her message', () => {
    const text = 'Journal: today was hard and I cried at work but I got through it';
    expect(ground(text, 'JOURNAL', { entry: 'Journal:' })!.fields.content).toBe(text.replace(/"/g, "'"));
    expect(ground('today was hard and I cried at work', 'JOURNAL', { entry: 'today was hard' })).toBeNull();
  });

  it('does not read a kind she cannot log, or a part that is not one of the kind', () => {
    expect(groundEntry({ kind: 'SYMPTOM_UPDATE', quotes: { name: 'headache' } }, 'headache', CTX, TODAY)).toBeNull();
    expect(groundEntry({ kind: 'PERIOD_END', quotes: {} }, 'x', CTX, TODAY)).toBeNull();
  });

  it('prepares at most three entries', () => {
    const text = 'headache and slept 6 hours and drank 1 l water and weigh 60 kg today';
    const grounded = groundProposals([
      { kind: 'SYMPTOM', quotes: { name: 'headache' } }, { kind: 'SLEEP', quotes: { duration: '6 hours' } },
      { kind: 'DRINK', quotes: { amount: '1 l water' } }, { kind: 'WEIGHT', quotes: { amount: '60 kg' } },
    ], text, CTX, TODAY);
    expect(grounded.map((entry) => entry.kind)).toEqual(['SYMPTOM', 'SLEEP', 'DRINK']);
  });
});

describe('wave 1: details and PMDD days, pointed at by the model and read by FEMME (M13.10)', () => {
  const ON: ReaderContext = { ...CTX, modules: new Set(['migraine', 'pcos', 'endometriosis', 'pmdd']) };
  const OFF: ReaderContext = { ...CTX, modules: new Set() };
  const groundOn = (text: string, kind: Proposal['kind'], quotes: Record<string, string>, context = ON) => groundEntry({ kind, quotes }, text, context, TODAY);

  it('reads what came with a headache from the words the model points at, for a woman with the page on', () => {
    const text = 'my head has been pounding since yesterday, I feel sick and the light is too bright, mostly behind my right eye';
    const entry = groundOn(text, 'SYMPTOM', { name: 'my head has been pounding', started: 'since yesterday', details: 'I feel sick and the light is too bright, mostly behind my right eye' })!;
    // "head ... pounding" is not a headache term the details belong to; the model's name is her words, and a symptom called that has no migraine page
    expect(entry.fields.name).toBe('my head has been pounding');
    expect(entry.fields.nausea).toBeUndefined();
    const headache = groundOn('I have had a headache since yesterday, I feel sick and the light is too bright, mostly behind my right eye', 'SYMPTOM', { name: 'headache', started: 'since yesterday', details: 'I feel sick and the light is too bright, mostly behind my right eye' })!;
    expect(headache.fields).toMatchObject({ name: 'headache', nausea: true, headAreas: ['RIGHT_SIDE', 'AROUND_EYE'] });
    expect(isHers(headache.quotes.headAreas, 'I have had a headache since yesterday, I feel sick and the light is too bright, mostly behind my right eye')).toBe(true);
  });

  it('leaves the details out and says so when the page is off, and reads none from words that are not hers', () => {
    const text = 'I have had a headache since yesterday, I feel sick';
    expect(groundOn(text, 'SYMPTOM', { name: 'headache', details: 'I feel sick' }, OFF)!.notices).toEqual([expect.stringContaining('migraine page is not switched on')]);
    expect(groundOn(text, 'SYMPTOM', { name: 'headache', details: 'my left side hurts and I am nauseous' })!.fields.nausea).toBeUndefined();
  });

  it('reads a PMDD day only for a woman with the page on, from the items she pointed at', () => {
    const text = 'PMDD day today: very irritable, anxious a little';
    expect(groundOn(text, 'PMDD_DAY', { when: 'today', items: 'very irritable, anxious a little' })!.fields).toMatchObject({ day: TODAY, irritability: 'QUITE_A_LOT', anxiety: 'A_LITTLE' });
    expect(groundOn(text, 'PMDD_DAY', { when: 'today', items: 'very irritable, anxious a little' }, OFF)).toBeNull();
    expect(groundOn(text, 'PMDD_DAY', { when: 'today', items: 'suicidal severe' })).toBeNull();
  });
});

describe('putting the two readings together', () => {
  const mk = (kind: ReadDraft['kind'], fields: ReadDraft['fields'], also: ReadDraft['kind'][] = []): ReadDraft => ({ kind, fields, quotes: Object.fromEntries(Object.keys(fields).map((name) => [name, name])), alsoMentioned: also });

  it('keeps what only one found, drops what they read differently, and adds the kinds only the model found', () => {
    const merged = mergeReadings(mk('SYMPTOM', { name: 'headache', severity: 'MILD' }), [mk('SYMPTOM', { name: 'headache', severity: 'SEVERE', painScore: 6 }), mk('SLEEP', { durationMinutes: 240 })]);
    expect(merged.map((entry) => entry.kind)).toEqual(['SYMPTOM', 'SLEEP']);
    expect(merged[0].fields).toEqual({ name: 'headache', painScore: 6 });
    expect(merged[0].quotes.severity).toBeUndefined();
  });

  it('is the model alone when the rules found nothing, and the rules alone when the model found nothing', () => {
    const model = [mk('DRINK', { amount: 1 })];
    expect(mergeReadings(null, model)).toEqual(model);
    const rules = mk('SYMPTOM', { name: 'headache' }, ['SLEEP']);
    expect(mergeReadings(rules, [])[0].alsoMentioned).toEqual(['SLEEP']);
  });
});

describe('the words FEMME knows', () => {
  it('takes the strongest word when several are there', () => {
    expect(codeOf(SEVERITY, 'a bit annoying but then unbearable')?.code).toBe('VERY_SEVERE');
    expect(codeOf(SEVERITY, 'nothing to say')).toBeNull();
  });

  it('reads how long, and an amount with a unit it knows', () => {
    expect(minutesOf('an hour and a half')).toBe(90);
    expect(minutesOf('half an hour')).toBe(30);
    expect(minutesOf('45 minutes')).toBe(45);
    expect(minutesOf('6 hours 15 minutes')).toBe(375);
    expect(minutesOf('a long time')).toBeNull();
    expect(amountWithUnit('2 litres')).toMatchObject({ amount: 2, unit: 'L' });
    expect(amountWithUnit('500mg')).toMatchObject({ amount: 500, unit: 'mg' });
    expect(amountWithUnit('3 glasses')).toBeNull();
  });
});
