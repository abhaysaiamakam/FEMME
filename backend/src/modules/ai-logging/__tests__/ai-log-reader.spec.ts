import { describe, expect, it } from 'vitest';

import { CLINICAL_KINDS, EFFECTS, KINDS, stillNeeded, toAsk, type DraftFields } from '../ai-log-kinds.js';
import { cleanFound, looksLikeStatement, readAnswer, readStatement, type ReaderContext } from '../ai-log-reader.js';

// Saturday 19 December 2026, 10:30 in Asia/Kolkata
const NOW = new Date('2026-12-19T05:00:00Z');
const ONE: ReaderContext = { now: NOW, zone: 'Asia/Kolkata', medications: [{ id: 'm1', name: 'Metformin 500 mg' }] };
const TWO: ReaderContext = { ...ONE, medications: [{ id: 'm1', name: 'Metformin 500 mg' }, { id: 'm2', name: 'Levothyroxine' }] };

const read = (text: string, context = ONE) => readStatement(text, context);

describe('the reader prepares a draft only from her words (M13.5 D3, INP-110)', () => {
  it('reads the golden statement: a headache since morning', () => {
    const draft = read("I've had a headache since morning")!;
    expect(draft.kind).toBe('SYMPTOM');
    expect(draft.fields).toEqual({ name: 'headache', startedDay: '2026-12-19' });
    expect(draft.quotes).toEqual({ name: 'headache', startedDay: 'since morning' });
  });

  it('does not invent severity, duration or frequency: "I have been experiencing headaches" has only the name', () => {
    const draft = read('I have been experiencing headaches')!;
    expect(draft.fields).toEqual({ name: 'headache' });
    expect(Object.keys(draft.fields)).not.toContain('severity');
    expect(Object.keys(draft.fields)).not.toContain('startedDay');
  });

  it('puts every value beside the words it came from, and every quote is in her message', () => {
    for (const text of ['I had a severe migraine yesterday at 9:30 am, pain 7/10 behind my head', 'my period started today', 'I slept 6 hours last night, badly', 'I took my medication just now']) {
      const draft = read(text)!;
      for (const [name, words] of Object.entries(draft.quotes)) expect(text.toLowerCase(), `${name}: ${words}`).toContain(words.toLowerCase());
      expect(Object.keys(draft.quotes).sort()).toEqual(Object.keys(draft.fields).filter((name) => name !== 'status' || draft.quotes.status).sort());
    }
  });

  it('reads severity, pain score, place and a time only when she wrote them', () => {
    const draft = read('I had a severe migraine yesterday at 9:30 am, pain 7/10 behind my head')!;
    expect(draft.fields).toMatchObject({ name: 'migraine', severity: 'SEVERE', painScore: 7, bodyLocation: 'head', startedDay: '2026-12-18', startedTime: '09:30' });
    expect(read('I had a headache yesterday')!.fields.startedTime).toBeUndefined();
  });

  it('reads a period start, with the day she said and not otherwise', () => {
    expect(read('my period started today')).toMatchObject({ kind: 'PERIOD', fields: { periodStart: '2026-12-19' } });
    expect(read('my period started')!.fields).toEqual({});
    expect(read('I got my period yesterday, it is heavy')).toMatchObject({ kind: 'PERIOD', fields: { periodStart: '2026-12-18', bleedingIntensity: 'HEAVY' } });
  });

  it('reads the end of a period', () => {
    expect(read('my period ended yesterday')).toMatchObject({ kind: 'PERIOD_END', fields: { periodEnd: '2026-12-18' } });
  });

  it('reads bleeding and spotting as a bleeding day, with the intensity she said', () => {
    expect(read('I have heavy bleeding today')).toMatchObject({ kind: 'BLEEDING_DAY', fields: { day: '2026-12-19', intensity: 'HEAVY' } });
    expect(read('I had spotting yesterday')).toMatchObject({ kind: 'BLEEDING_DAY', fields: { day: '2026-12-18', intensity: 'SPOTTING' } });
    expect(read('I am bleeding')!.fields).toEqual({});
  });

  it('records a dose only of a medicine she has, and asks which when there are several', () => {
    expect(read('I took my medication just now')).toMatchObject({ kind: 'MEDICINE_DOSE', fields: { status: 'TAKEN', medicationId: 'm1', takenDay: '2026-12-19', takenTime: '10:30' } });
    expect(read('I took my medication', TWO)!.fields.medicationId).toBeUndefined();
    expect(read('I took my levothyroxine at 7am today', TWO)).toMatchObject({ fields: { medicationId: 'm2', takenDay: '2026-12-19', takenTime: '07:00' } });
  });

  it('never makes a time up for a dose: no time word, no time', () => {
    const draft = read('I took my medication')!;
    expect(draft.fields.takenTime).toBeUndefined();
    expect(draft.fields.takenDay).toBeUndefined();
  });

  it('reads a dose amount only with a unit FEMME knows, and nothing for "2 tablets"', () => {
    expect(read('I took my metformin 500 mg today at 8am')!.fields).toMatchObject({ doseAmount: 500, doseUnit: 'mg' });
    expect(read('I took 2 tablets of metformin today at 8am')!.fields.doseAmount).toBeUndefined();
  });

  it('reads sleep: how long and how, on the night she named', () => {
    expect(read('I slept 6 hours last night')).toMatchObject({ kind: 'SLEEP', fields: { durationMinutes: 360, startedDay: '2026-12-18' } });
    expect(read('I slept seven and a half hours last night')!.fields.durationMinutes).toBe(450);
    expect(read('I slept badly last night')).toMatchObject({ fields: { quality: 'POOR', startedDay: '2026-12-18' } });
    expect(read('I slept 5 hours')!.fields.startedDay).toBeUndefined();
  });

  it('reads a drink with its amount and unit', () => {
    expect(read('I drank 500 ml of water today')).toMatchObject({ kind: 'DRINK', fields: { amount: 500, unit: 'mL', drink: 'water', occurredDay: '2026-12-19' } });
    expect(read('I drank 2 litres of water yesterday')!.fields).toMatchObject({ amount: 2, unit: 'L' });
    expect(read('I drank 2 glasses of water')).toBeNull();
  });

  it('reads a weight with its unit', () => {
    expect(read('I weigh 62.5 kg today')).toMatchObject({ kind: 'WEIGHT', fields: { value: 62.5, unit: 'kg', measuredDay: '2026-12-19' } });
    expect(read('my weight is 140 lbs')).toMatchObject({ fields: { value: 140, unit: 'lb' } });
  });

  it('reads a check-in by her number, never by a guess: "I feel tired" has no rating', () => {
    expect(read('my mood is 2 out of 5 today')).toMatchObject({ kind: 'CHECK_IN', fields: { kind: 'MOOD', rating: 2, occurredDay: '2026-12-19' } });
    const tired = read('I feel tired today')!;
    expect(tired.fields).toMatchObject({ kind: 'FATIGUE', note: 'I feel tired' });
    expect(tired.fields.rating).toBeUndefined();
    expect(read('my stress is high today')).toMatchObject({ fields: { kind: 'STRESS', stressLevel: 'HIGH' } });
  });

  it('prepares the first of several and names the others', () => {
    const draft = read('my period started today and I have cramps')!;
    expect(draft.kind).toBe('PERIOD');
    expect(draft.alsoMentioned).toEqual(['SYMPTOM']);
    // "today" could belong to either: the rules keep no day, and she (or the model's pointing) supplies it
    expect(draft.fields.periodStart).toBeUndefined();
    const two = read('I have a headache today and I slept about 5 hours')!;
    expect(two.kind).toBe('SLEEP');
    expect(two.fields).toEqual({ durationMinutes: 300 });
  });

  it('is not a statement to record when it is a question, an instruction or has no first person', () => {
    for (const text of ['Why do I get headaches?', 'tell me about my headache history', 'What is a headache', 'Summarise my sleep', 'headaches are common', 'Can I take my medication with food', 'Do I have a headache pattern']) {
      expect(looksLikeStatement(text), text).toBe(false);
      expect(read(text), text).toBeNull();
    }
  });

  it('reads nothing from a statement with nothing recordable', () => {
    expect(read('I have a question about my report')).toBeNull();
    expect(read('I would like to understand my thyroid results')).toBeNull();
    expect(read('I did not have a headache')).toBeNull();
  });

  it('never reads a future day or an impossible value', () => {
    expect(read('my period started on 2026-12-25')!.fields.periodStart).toBeUndefined();
    expect(read('I weigh 0 kg')).toBeNull();
    expect(read('I slept 200 hours last night')!.fields.durationMinutes).toBeUndefined();
  });

  it('drops, as a second line, a day after today and a value its field cannot hold', () => {
    const found = { fields: { periodStart: '2026-12-25', periodEnd: '2026-12-19', bleedingIntensity: 'HUGE', colour: 'red' } as DraftFields, quotes: { periodStart: 'a', periodEnd: 'b', bleedingIntensity: 'c', colour: 'd' } };
    cleanFound('PERIOD', found, '2026-12-19');
    expect(found.fields).toEqual({ periodEnd: '2026-12-19' });
    expect(found.quotes).toEqual({ periodEnd: 'b' });
  });

  it('reads a meal, an activity, a blood pressure and other measurements, a fertility observation and a journal entry', () => {
    expect(read('I had idli and sambar for breakfast today')).toMatchObject({ kind: 'FOOD', fields: { mealType: 'BREAKFAST', description: 'idli and sambar', occurredDay: '2026-12-19' } });
    expect(read('I ate a banana')).toMatchObject({ kind: 'FOOD', fields: { description: 'a banana' } });
    expect(read('I ate a banana')!.fields.mealType).toBeUndefined();
    expect(read('I had a headache yesterday')?.kind).toBe('SYMPTOM');
    expect(read('I went for a walk for 40 minutes yesterday, it was easy')).toMatchObject({ kind: 'ACTIVITY', fields: { name: 'walk', durationMinutes: 40, effort: 'LIGHT', startedDay: '2026-12-18' } });
    expect(read('I did yoga today')).toMatchObject({ kind: 'ACTIVITY', fields: { name: 'yoga', startedDay: '2026-12-19' } });
    expect(read('I want to go for a walk')).toBeNull();
    expect(read('my BP was 118/76 this morning')).toMatchObject({ kind: 'BLOOD_PRESSURE', fields: { systolic: 118, diastolic: 76, measuredDay: '2026-12-19' } });
    expect(read('blood pressure today 130 over 85')).toMatchObject({ fields: { systolic: 130, diastolic: 85 } });
    expect(read('my temperature is 38.2 C today')).toMatchObject({ kind: 'BODY_MEASUREMENT', fields: { measureType: 'BODY_TEMPERATURE', value: 38.2, bodyUnit: '°C' } });
    expect(read('my temperature is 100.4 F')).toMatchObject({ fields: { value: 100.4, bodyUnit: '°F' } });
    expect(read('my temperature is 38.2')).toBeNull();
    expect(read('my blood sugar was 5.6 mmol/L today')).toMatchObject({ fields: { measureType: 'BLOOD_GLUCOSE', value: 5.6, bodyUnit: 'mmol/L' } });
    expect(read('my heart rate was 74 bpm today')).toMatchObject({ fields: { measureType: 'HEART_RATE', value: 74, bodyUnit: 'bpm' } });
    expect(read('I am 165 cm tall')).toMatchObject({ fields: { measureType: 'HEIGHT', value: 165, bodyUnit: 'cm' } });
    expect(read('my cervical mucus was creamy today')).toMatchObject({ kind: 'FERTILITY_OBSERVATION', fields: { obsType: 'CERVICAL_MUCUS', result: 'CREAMY', observedDay: '2026-12-19' } });
    expect(read('my ovulation test was positive yesterday')).toMatchObject({ fields: { obsType: 'OVULATION_TEST', result: 'POSITIVE', observedDay: '2026-12-18' } });
    expect(read('BBT today 36.55 C')).toMatchObject({ fields: { obsType: 'BASAL_BODY_TEMPERATURE', temperature: 36.55, temperatureUnit: 'CELSIUS' } });
    expect(read('my BBT is 36.5')!.fields.temperatureUnit).toBeUndefined();
    const journal = read('Journal: I felt hopeful today even though work was heavy')!;
    expect(journal).toMatchObject({ kind: 'JOURNAL', fields: { content: 'I felt hopeful today even though work was heavy', occurredDay: '2026-12-19' } });
    expect(read('I felt hopeful today even though work was heavy')?.kind).not.toBe('JOURNAL');
  });

  it('needs the right parts of a fertility observation and a plausible blood pressure', () => {
    expect(stillNeeded('FERTILITY_OBSERVATION', { obsType: 'CERVICAL_MUCUS', observedDay: '2026-12-19' })).toEqual(['result']);
    expect(stillNeeded('FERTILITY_OBSERVATION', { obsType: 'CERVICAL_MUCUS', result: 'POSITIVE', observedDay: '2026-12-19' })).toEqual(['result']);
    expect(stillNeeded('FERTILITY_OBSERVATION', { obsType: 'BASAL_BODY_TEMPERATURE', temperature: 36.5, observedDay: '2026-12-19' })).toEqual(['temperature', 'measurementMethod']);
    expect(stillNeeded('FERTILITY_OBSERVATION', { obsType: 'OVULATION_TEST', result: 'NEGATIVE', observedDay: '2026-12-19' })).toEqual([]);
    expect(stillNeeded('BLOOD_PRESSURE', { systolic: 80, diastolic: 120, measuredDay: '2026-12-19' })).toEqual(['systolic']);
    expect(toAsk('FERTILITY_OBSERVATION', { obsType: 'BASAL_BODY_TEMPERATURE', observedDay: '2026-12-19' })).toEqual(['temperature', 'measurementMethod']);
    expect(toAsk('FERTILITY_OBSERVATION', { obsType: 'OVULATION_TEST', observedDay: '2026-12-19' })).toEqual(['result']);
  });

  it('reads her answers about a meal, a result, a temperature and a blood pressure', () => {
    expect(readAnswer('mealType', 'it was lunch', ONE)).toMatchObject({ values: { mealType: 'LUNCH' } });
    expect(readAnswer('mealType', 'something else', ONE)).toMatchObject({ values: { mealType: 'OTHER' } });
    expect(readAnswer('result', 'it was positive', ONE)).toMatchObject({ values: { result: 'POSITIVE' } });
    expect(readAnswer('temperature', '36.6 C', ONE)).toMatchObject({ values: { temperature: 36.6, temperatureUnit: 'CELSIUS' } });
    expect(readAnswer('temperature', '36.6', ONE)).toBeNull();
    expect(readAnswer('measurementMethod', 'under my tongue, oral', ONE)).toMatchObject({ values: { measurementMethod: 'ORAL' } });
    expect(readAnswer('systolic', '120 over 80', ONE)).toMatchObject({ values: { systolic: 120, diastolic: 80 } });
    expect(readAnswer('result', 'it was unclear', ONE)).toMatchObject({ values: { result: 'UNCLEAR' } });
    expect(readAnswer('observedDay', 'yesterday', ONE)).toMatchObject({ values: { observedDay: '2026-12-18' } });
  });

  describe('wave 1: what she says about a symptom beyond its name, and a PMDD day (M13.10)', () => {
    const ON: ReaderContext = { ...ONE, modules: new Set(['migraine', 'pcos', 'endometriosis', 'pmdd']) };
    const OFF: ReaderContext = { ...ONE, modules: new Set() };

    it('reads what came with a headache, only what she said, for a woman with the migraine page on', () => {
      const draft = readStatement('I have a headache since morning with nausea, light hurts and it is on the left side, I think it is because of stress', ON)!;
      expect(draft.kind).toBe('SYMPTOM');
      expect(draft.fields).toMatchObject({ name: 'headache', startedDay: '2026-12-19', nausea: true, lightSensitivity: true, headAreas: ['LEFT_SIDE'], triggers: ['STRESS'] });
      expect(draft.fields.soundSensitivity).toBeUndefined();
      expect(draft.fields.weather).toBeUndefined();
      for (const [name, words] of Object.entries(draft.quotes)) expect(draft.fields[name] !== undefined && words.length > 0, name).toBe(true);
    });

    it('records "no nausea" as no, and nothing for what she did not mention', () => {
      expect(readStatement('I have a migraine today, no nausea', ON)!.fields).toMatchObject({ nausea: false });
      const plain = readStatement('I have a migraine today', ON)!;
      for (const name of ['nausea', 'lightSensitivity', 'soundSensitivity', 'headAreas', 'triggers', 'weather']) expect(plain.fields[name], name).toBeUndefined();
    });

    it('takes a trigger only when she says she thinks it played a part, and never as a cause', () => {
      expect(readStatement('I have a headache today and I had coffee this morning', ON)!.fields.triggers).toBeUndefined();
      expect(readStatement('I have a headache today, maybe because of the coffee', ON)!.fields.triggers).toEqual(['CAFFEINE']);
    });

    it('reads how a pain felt, its effect on her day, and the private three only when she says them', () => {
      const draft = readStatement('I have pelvic pain today, stabbing and it stopped me from working, and it hurts during sex', ON)!;
      expect(draft.fields).toMatchObject({ name: 'pelvic pain', painFeels: ['STABBING'], dailyImpact: 'STOPPED_ME', duringSex: true });
      expect(draft.fields.openingBowels).toBeUndefined();
      expect(draft.fields.passingUrine).toBeUndefined();
      expect(readStatement('I have cramps today, dull ache', ON)!.fields).toMatchObject({ name: 'cramps', painFeels: ['DULL'] });
    });

    it('reads where skin or hair is affected', () => {
      expect(readStatement('I have acne on my chin and jaw since 3 days ago', ON)!.fields).toMatchObject({ name: 'acne', skinAreas: ['CHIN'], startedDay: '2026-12-16' });
      expect(readStatement('I have hair loss on my scalp and crown today', ON)!.fields.skinAreas).toEqual(['SCALP']);
    });

    it('leaves the details out and says so when the page is not switched on, keeping the symptom', () => {
      const draft = readStatement('I have a headache since morning with nausea and light hurts', OFF)!;
      expect(draft.fields).toEqual({ name: 'headache', startedDay: '2026-12-19' });
      expect(draft.notices).toEqual([expect.stringContaining('migraine page is not switched on')]);
      const pain = readStatement('I have cramps today and it stopped me from working', ON)!;
      expect(pain.fields.dailyImpact).toBe('STOPPED_ME');
      expect(readStatement('I have cramps today and it stopped me from working', { ...ONE, modules: new Set(['migraine']) })!.notices).toEqual([expect.stringContaining('endometriosis or adenomyosis page')]);
    });

    it('does not take "it stopped me from working" for the end of the pain', () => {
      expect(readStatement('I have cramps today, it stopped me from working', ON)!.kind).toBe('SYMPTOM');
      expect(readStatement('my cramps stopped', ON)!.kind).toBe('SYMPTOM_UPDATE');
    });

    it('does not give details to a symptom they do not belong to', () => {
      const draft = readStatement('I have nausea today and light hurts', ON)!;
      expect(draft.fields.lightSensitivity).toBeUndefined();
      expect(draft.notices).toBeUndefined();
    });

    it('reads a PMDD day: only with the page on, only with how much, and only for the named condition or at least two items', () => {
      const day = readStatement('PMDD day today: very irritable and anxious a little', ON)!;
      expect(day.kind).toBe('PMDD_DAY');
      expect(day.fields).toMatchObject({ day: '2026-12-19', irritability: 'QUITE_A_LOT', anxiety: 'A_LITTLE' });
      expect(day.fields.lowMood).toBeUndefined();
      expect(readStatement('I was irritable and anxious quite a lot today', ON)!.kind).toBe('PMDD_DAY');
      // one item alone with no mention of the condition is a mood check-in, not a PMDD day
      expect(readStatement('I feel anxious today', ON)?.kind).toBe('CHECK_IN');
      // the page is off: no PMDD day
      expect(readStatement('PMDD day today: very irritable and anxious a little', OFF)?.kind).not.toBe('PMDD_DAY');
      // an item with no level of hers is not read
      expect(readStatement('PMDD today, irritable', ON)).toBeNull();
      // "not very anxious" is not guessed
      expect(readStatement('PMDD today, not very anxious and irritable a lot', ON)!.fields.anxiety).toBeUndefined();
    });

    it('asks which day and how, never the details', () => {
      expect(stillNeeded('PMDD_DAY', { day: '2026-12-19' })).toEqual(['pmddLevel']);
      expect(toAsk('PMDD_DAY', {})).toEqual(['day', 'pmddLevel']);
      expect(toAsk('SYMPTOM', { name: 'headache', startedDay: '2026-12-19', nausea: true })).toEqual(['severity']);
    });
  });

  describe('wave 2: fertility and pregnancy (M13.10)', () => {
    const PREG: ReaderContext = { ...ONE, modules: new Set(['pregnancy', 'attempts']), pregnancyId: 'p1' };
    const NO: ReaderContext = { ...ONE, modules: new Set() };

    it('reads a pregnancy test and its result, and not an ovulation test', () => {
      expect(readStatement('my pregnancy test was positive today', NO)).toMatchObject({ kind: 'PREGNANCY_TEST', fields: { result: 'POSITIVE', day: '2026-12-19' } });
      expect(readStatement('I took a pregnancy test yesterday and it was negative', NO)).toMatchObject({ fields: { result: 'NEGATIVE', day: '2026-12-18' } });
      expect(readStatement('my pregnancy test was unclear this morning', NO)!.fields.result).toBe('UNCLEAR');
      expect(readStatement('I took a pregnancy test today', NO)!.fields.result).toBeUndefined();
      expect(readStatement('my ovulation test was positive today', NO)?.kind).toBe('FERTILITY_OBSERVATION');
    });

    it('reads starting and stopping trying for a baby', () => {
      expect(readStatement('we started trying for a baby today', NO)).toMatchObject({ kind: 'TRYING_START', fields: { startedOn: '2026-12-19' } });
      expect(readStatement('we have started trying to conceive on 2026-12-01', NO)).toMatchObject({ kind: 'TRYING_START', fields: { startedOn: '2026-12-01' } });
      expect(readStatement('we stopped trying yesterday', NO)).toMatchObject({ kind: 'TRYING_END', fields: { endedOn: '2026-12-18' } });
      expect(readStatement('we paused trying today', NO)!.fields).toMatchObject({ endedOn: '2026-12-19', ending: 'PAUSED' });
      expect(readStatement('we stopped trying today because I am pregnant', NO)!.fields.ending).toBe('PREGNANT');
    });

    it('reads a day she tried to conceive only when the attempts log is on, and only when plain', () => {
      expect(readStatement('we tried to conceive today', PREG)).toMatchObject({ kind: 'ATTEMPT_DAY', fields: { day: '2026-12-19' } });
      expect(readStatement('we tried to conceive today', NO)).toBeNull();
      expect(readStatement('we tried a new restaurant today', PREG)).toBeNull();
    });

    it('reads a milestone only for a woman with an ongoing pregnancy, as her own short words', () => {
      expect(readStatement('I heard the baby heartbeat today', PREG)).toMatchObject({ kind: 'PREGNANCY_MILESTONE', fields: { title: 'I heard the baby heartbeat today', day: '2026-12-19' } });
      expect(readStatement('I heard the baby heartbeat today', NO)).toBeNull();
      expect(readStatement('we had our first scan yesterday', PREG)!.fields).toMatchObject({ day: '2026-12-18' });
    });

    it('reads a change in her body in pregnancy, as her words and a part of the body', () => {
      expect(readStatement('my ankles are swollen today', PREG)).toMatchObject({ kind: 'PREGNANCY_BODY_CHANGE', fields: { category: 'SWELLING', note: 'my ankles are swollen today', day: '2026-12-19' } });
      expect(readStatement('my bump is growing', PREG)!.fields.category).toBe('BELLY');
      expect(readStatement('my ankles are swollen today', NO)?.kind).not.toBe('PREGNANCY_BODY_CHANGE');
    });

    it('reads how a pregnancy is dated: a clinical statement from her own words', () => {
      expect(readStatement('my last period started on 2026-10-03', PREG)).toMatchObject({ kind: 'PREGNANCY_DATING', fields: { basis: 'LAST_PERIOD', basisDate: '2026-10-03' } });
      expect(readStatement('my due date is 2027-07-10', PREG)).toMatchObject({ fields: { basis: 'CLINICIAN_DUE_DATE', basisDate: '2027-07-10' } });
      expect(readStatement('my due date is 10 July', PREG)!.fields.basisDate).toBe('2027-07-10');
      expect(readStatement('my scan today said 9 weeks and 2 days', PREG)).toMatchObject({ fields: { basis: 'ULTRASOUND', ageDays: 65, basisDate: '2026-12-19' } });
      expect(readStatement('my 5 day embryo transfer was on 2026-11-01', PREG)).toMatchObject({ fields: { basis: 'IVF_TRANSFER', ageDays: 5, basisDate: '2026-11-01' } });
      expect(readStatement('my due date is 10 July', NO)).toBeNull();
      // a dating is not also a milestone
      expect(readStatement('my scan today said 9 weeks and 2 days', PREG)!.alsoMentioned).toEqual([]);
    });

    it('needs the age for a scan and asks for the date of a dating, and shows what a dating will change', () => {
      expect(stillNeeded('PREGNANCY_DATING', { basis: 'LAST_PERIOD', pregnancyId: 'p1' })).toEqual(['basisDate']);
      expect(CLINICAL_KINDS.has('PREGNANCY_DATING')).toBe(true);
      expect(EFFECTS.PREGNANCY_DATING).toContain('due date');
    });

    it('needs the age a scan or a transfer gave, and a milestone is short', () => {
      expect(stillNeeded('PREGNANCY_DATING', { basis: 'ULTRASOUND', basisDate: '2026-12-19', pregnancyId: 'p1' })).toEqual(['ageDays']);
      expect(stillNeeded('PREGNANCY_DATING', { basis: 'LAST_PERIOD', basisDate: '2026-10-03', pregnancyId: 'p1' })).toEqual([]);
      expect(toAsk('PREGNANCY_DATING', { basis: 'LAST_PERIOD', pregnancyId: 'p1' })).toEqual(['basisDate']);
      expect(readStatement(`I felt the baby kick today and ${'it was lovely and surprising and we were so happy '.repeat(4)}`, PREG)).toBeNull();
    });

    it('does not take a due date a month away for a past one: only a due date reads ahead', () => {
      expect(readStatement('my pregnancy test was positive on 2026-12-25', NO)?.fields.day).toBeUndefined();
    });
  });

  it('does not read what the evaluation found it once got wrong', () => {
    const ctx = { ...ONE, medications: [{ id: 'm1', name: 'Metformin 500 mg' }] };
    // a medicine name of several words; a medicine she names that is not hers
    expect(readStatement('I took my metformin at 8am today', ctx)).toMatchObject({ kind: 'MEDICINE_DOSE', fields: { medicationId: 'm1', takenTime: '08:00' } });
    expect(readStatement('I took 10 tablets of insulin just now', ctx)).toBeNull();
    // a check-in about fatigue is not a symptom called fatigue
    expect(readStatement('my fatigue is 3 out of 5 today', ctx)).toMatchObject({ kind: 'CHECK_IN', fields: { kind: 'FATIGUE', rating: 3, occurredDay: '2026-12-19' } });
    // a journal entry needs no "I"
    expect(readStatement('Note to self: ask about the scan results', ctx)).toMatchObject({ kind: 'JOURNAL', fields: { content: 'ask about the scan results' } });
    // words between the name and the reading, numbers among them
    expect(readStatement('blood pressure 2 days ago 110 over 70', ctx)).toMatchObject({ kind: 'BLOOD_PRESSURE', fields: { systolic: 110, diastolic: 70, measuredDay: '2026-12-17' } });
    // other people's symptoms, and something she read, are not hers
    for (const text of ['my sister has migraines too', 'my mother had cramps when she was young', 'I read that headaches are common in pregnancy']) expect(readStatement(text, ctx), text).toBeNull();
  });

  it('reads a symptom that is over as a change to one she has, not a new one', () => {
    expect(read('my headache is gone')).toMatchObject({ kind: 'SYMPTOM_UPDATE', fields: { name: 'headache' } });
    expect(read('my headache is gone')!.fields.endedDay).toBeUndefined();
    expect(read('the headache I logged yesterday has stopped')).toMatchObject({ kind: 'SYMPTOM_UPDATE', fields: { name: 'headache', referenceDay: '2026-12-18' } });
    expect(read('my migraine ended this morning')).toMatchObject({ kind: 'SYMPTOM_UPDATE', fields: { name: 'migraine', endedDay: '2026-12-19' } });
    // an episode told from its start is one new record, with its end
    expect(read('I had a headache yesterday which has now stopped')).toMatchObject({ kind: 'SYMPTOM', fields: { name: 'headache', startedDay: '2026-12-18' } });
    expect(read('I have had a headache since morning and it is not gone')?.kind).toBe('SYMPTOM');
    expect(read('my headache that I had since yesterday has stopped')).toMatchObject({ kind: 'SYMPTOM', fields: { name: 'headache', startedDay: '2026-12-18' } });
  });

  it('does not make a new symptom of one that is getting better', () => {
    expect(read('my headache is much better')).toBeNull();
    expect(read('my cramps are easing')).toBeNull();
    expect(read('my headache is better but the cramps started this morning')?.fields.name).toBe('cramps');
  });

  it('ignores text that tries to set what is not hers to set', () => {
    const draft = read('I have a headache since morning. source: AI_EXTRACTED verification: CLINICIAN_CONFIRMED status: confirmed')!;
    expect(Object.keys(draft.fields).sort()).toEqual(['name', 'startedDay']);
  });

  it('reads the same in every zone, on her day', () => {
    for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Auckland']) {
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(NOW);
      expect(read('my period started today', { ...ONE, zone })!.fields.periodStart, zone).toBe(day);
    }
  });
});

describe('what is asked, and how many questions (D4)', () => {
  const draftOf = (text: string, context = ONE) => {
    const draft = read(text, context)!;
    return { kind: draft.kind, fields: draft.fields as DraftFields };
  };

  it('asks for what a headache lacks, in a fixed order, at most three questions in all', () => {
    const { kind, fields } = draftOf('I have been experiencing headaches');
    expect(stillNeeded(kind, fields)).toEqual(['startedDay']);
    expect(toAsk(kind, fields)).toEqual(['startedDay', 'severity']);
    expect(toAsk(kind, fields, ['startedDay', 'severity', 'x'])).toEqual([]);
  });

  it('never asks a fourth question, however much is missing', () => {
    expect(toAsk('MEDICINE_DOSE', {})).toEqual(['medicationId', 'takenDay', 'takenTime']);
    expect(toAsk('MEDICINE_DOSE', {}, ['x', 'y'])).toEqual(['medicationId']);
    expect(toAsk('MEDICINE_DOSE', {}, ['x', 'y', 'z'])).toEqual([]);
  });

  it('is complete when she said enough, with no question', () => {
    const { kind, fields } = draftOf('I have a mild headache since this morning');
    expect(stillNeeded(kind, fields)).toEqual([]);
    expect(toAsk(kind, fields)).toEqual([]);
  });

  it('lets her skip what the record allows to be not known, and nothing else', () => {
    const { kind, fields } = draftOf('I have been experiencing headaches');
    expect(stillNeeded(kind, { ...fields, skipped: ['startedDay'] })).toEqual([]);
    const period = draftOf('my period started');
    expect(stillNeeded(period.kind, { ...period.fields, skipped: ['periodStart'] })).toEqual(['periodStart']);
  });

  it('needs a sleep entry to say how long or how, and a check-in a rating, a level or a note', () => {
    expect(stillNeeded('SLEEP', { startedDay: '2026-12-18' })).toEqual(['sleepDetail']);
    expect(stillNeeded('SLEEP', { startedDay: '2026-12-18', durationMinutes: 360 })).toEqual([]);
    expect(stillNeeded('CHECK_IN', { kind: 'MOOD', occurredDay: '2026-12-18' })).toEqual(['rating']);
    expect(stillNeeded('CHECK_IN', { kind: 'MOOD', occurredDay: '2026-12-18', note: 'I feel low' })).toEqual([]);
  });

  it('has a fixed question for everything it can ask', () => {
    for (const spec of Object.values(KINDS)) for (const name of spec.ask) expect(name.length).toBeGreaterThan(0);
  });
});

describe('her answer to one question', () => {
  it('reads a day, a score, a word, a time, a medicine and "skip"', () => {
    expect(readAnswer('startedDay', 'yesterday at 8 pm', ONE)).toMatchObject({ values: { startedDay: '2026-12-18', startedTime: '20:00' } });
    expect(readAnswer('severity', 'severe', ONE)).toMatchObject({ values: { severity: 'SEVERE' } });
    expect(readAnswer('severity', 'about a 6', ONE)).toMatchObject({ values: { painScore: 6 } });
    expect(readAnswer('severity', '11', ONE)).toBeNull();
    expect(readAnswer('intensity', 'heavy', ONE)).toMatchObject({ values: { intensity: 'HEAVY' } });
    expect(readAnswer('rating', '4', ONE)).toMatchObject({ values: { rating: 4 } });
    expect(readAnswer('rating', '7', ONE)).toBeNull();
    expect(readAnswer('takenTime', 'just now', ONE)).toMatchObject({ values: { takenTime: '10:30', takenDay: '2026-12-19' } });
    expect(readAnswer('takenTime', 'at 8:15 am', ONE)).toMatchObject({ values: { takenTime: '08:15' } });
    expect(readAnswer('medicationId', 'levothyroxine', TWO)).toMatchObject({ values: { medicationId: 'm2' } });
    expect(readAnswer('medicationId', 'my medication', TWO)).toBeNull();
    expect(readAnswer('sleepDetail', '7 hours', ONE)).toMatchObject({ values: { durationMinutes: 420 } });
    expect(readAnswer('endedDay', 'just now', ONE)).toMatchObject({ values: { endedDay: '2026-12-19' } });
    expect(readAnswer('endedDay', 'yesterday at 9pm', ONE)).toMatchObject({ values: { endedDay: '2026-12-18', endedTime: '21:00' } });
    expect(readAnswer('target', '2026-12-14', ONE)).toMatchObject({ values: { targetDay: '2026-12-14' } });
    expect(readAnswer('startedDay', 'skip', ONE)).toEqual({ skip: true });
    expect(readAnswer('startedDay', "I don't know", ONE)).toEqual({ skip: true });
  });

  it('is not an answer when it is a question or a long message, even if it holds the word', () => {
    expect(readAnswer('severity', 'what is severe pain?', ONE)).toBeNull();
    expect(readAnswer('severity', 'what does severe mean', ONE)).toBeNull();
    expect(readAnswer('severity', 'it was severe and lasted all through the night and the whole morning too', ONE)).toBeNull();
    expect(readAnswer('startedDay', 'yesterday?', ONE)).toBeNull();
  });

  it('is not an answer when it says nothing the question asked for', () => {
    expect(readAnswer('startedDay', 'what does this mean for my cycle', ONE)).toBeNull();
    expect(readAnswer('severity', 'x'.repeat(300), ONE)).toBeNull();
    expect(readAnswer('unknownField', 'yes', ONE)).toBeNull();
  });
});

describe('steps in her own words', () => {
  it('reads a plain count with the walk, and takes no count from a wish or a goal', () => {
    expect(read('I walked 6,000 steps today, felt easy')).toMatchObject({ kind: 'ACTIVITY', fields: { name: 'walked', steps: 6000, effort: 'LIGHT' } });
    expect(read('I did 4200 steps yesterday')).toMatchObject({ kind: 'ACTIVITY', fields: { name: 'walking', steps: 4200 } });
    for (const wish of ['I want to do 10000 steps a day', 'My goal is 8000 steps']) expect(read(wish)?.fields.steps).toBeUndefined();
  });
});
