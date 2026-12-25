import { ASHA_DOCUMENTS, addDocuments } from './demo-documents.js';
import { addDays } from './demo-data/life-generator.js';
import { ashaPatterns } from './demo-patterns.js';
import { readReports, sender } from './demo-reports.js';

/**
 * What Asha's screens need beyond her generated life: her name, where her skin changes, her medicine's times and doses, her weight, two blood
 * test reports, her health history, a coming visit and the last few days. Made up, and written through the application's own routes as she
 * would write it (her latest migraines also get their times, what came with them and what she took); a blood test exists only because its report was uploaded, read and confirmed. Each part is added only when it is missing,
 * so running it again changes nothing.
 */
/** Each report and the collection date printed on it (day first). */
export const ASHA_REPORTS: Readonly<Record<string, string>> = { 'asha-march.pdf': '2026-03-10', 'asha-september.pdf': '2026-09-02' };
type Row = Record<string, any>;
export interface AshaOptions { baseUrl: string; token: string; /** The last whole day, yesterday. */ lastDay: string; reportsDir?: string; waitSeconds?: number }

const on = (value: string) => ({ value, precision: 'DAY' });
const year = (value: string) => ({ value, precision: 'YEAR' });
/** Where her spots come, in the words the body map writes, with the PCOS list's wider areas. Mostly chin and jaw. */
export const SPOTS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['Chin and left jaw', ['CHIN', 'FACE']], ['Chin', ['CHIN']], ['Left jaw and right jaw', ['FACE']], ['Chin, left jaw and right jaw', ['CHIN', 'FACE']],
  ['Left cheek', ['FACE']], ['Chin', ['CHIN']], ['Between the shoulder blades', ['UPPER_BACK']],
];

/** Her latest migraines, the newest first: when it began, how long it lasted, what came with it, what she guessed, and what she said after a tablet. */
type Reply = 'HELPED' | 'HELPED_A_LITTLE' | 'DID_NOT_HELP';
export const ATTACKS: ReadonlyArray<{ at: string; minutes: number; areas: readonly string[]; light?: true; sound?: true; sick?: true; triggers?: readonly string[]; weather?: readonly string[]; reply?: Reply | null }> = [
  { at: '14:10', minutes: 380, areas: ['LEFT_SIDE', 'TEMPLE'], light: true, sound: true, sick: true, triggers: ['PERIOD', 'POOR_SLEEP'], reply: 'HELPED_A_LITTLE' }, { at: '10:30', minutes: 215, areas: ['LEFT_SIDE', 'AROUND_EYE'], light: true, triggers: ['POOR_SLEEP'], reply: 'HELPED' },
  { at: '17:45', minutes: 160, areas: ['FRONT'], sound: true, triggers: ['MISSED_MEAL'] }, { at: '08:20', minutes: 540, areas: ['LEFT_SIDE', 'TEMPLE'], light: true, sound: true, sick: true, triggers: ['PERIOD'], reply: 'DID_NOT_HELP' },
  { at: '13:00', minutes: 270, areas: ['RIGHT_SIDE', 'TEMPLE'], light: true, triggers: ['STRESS'], reply: 'HELPED' }, { at: '16:15', minutes: 195, areas: ['LEFT_SIDE'], sick: true, weather: ['BRIGHT_SUN', 'HOT'], reply: 'HELPED_A_LITTLE' },
  { at: '09:40', minutes: 430, areas: ['LEFT_SIDE', 'AROUND_EYE'], light: true, sound: true, triggers: ['PERIOD', 'STRESS'], reply: 'HELPED_A_LITTLE' }, { at: '19:05', minutes: 145, areas: ['BACK', 'NECK'], triggers: ['TIREDNESS'] },
  { at: '11:25', minutes: 320, areas: ['LEFT_SIDE', 'TEMPLE'], light: true, sick: true, triggers: ['POOR_SLEEP'], reply: 'HELPED' }, { at: '15:30', minutes: 240, areas: ['LEFT_SIDE'], light: true, sound: true, triggers: ['CAFFEINE'], reply: null },
];

export async function completeAsha({ baseUrl, token, lastDay, reportsDir = 'src/cli/demo-data/reports', waitSeconds = 40 }: AshaOptions): Promise<string[]> {
  const did: string[] = [];
  const send = sender(baseUrl, token);
  const get = (path: string) => send('GET', path);
  const back = (days: number) => addDays(lastDay, -days);

  // her name, and that she lives in India
  const profile = await get('/health/profile/me').catch((error: Error & { status?: number }) => { if (error.status === 404) return null; throw error; });
  if (!profile?.displayName) {
    await send('PUT', '/health/profile/me', { displayName: 'Asha', dateOfBirth: '1998-04-18', countryCode: 'IN', ...(profile ? { expectedRevision: profile.revision } : {}) });
    did.push('name');
  }
  const wishes = await get('/health/profile/me/preferences');
  if (wishes.timeZone !== 'Asia/Kolkata') { await send('PATCH', '/health/profile/me/preferences', { expectedVersion: wishes.version, timeZone: 'Asia/Kolkata' }); did.push('time zone'); }

  // her PCOS space, and where it shows
  await send('PUT', '/health/profile/me/modules/pcos', { enabled: true });
  const symptoms: Row[] = await get('/health/symptoms');
  const place = async (row: Row, where: string, areas: readonly string[]) => {
    await send('PATCH', `/health/symptoms/${row.id}`, { bodyLocation: where, expectedRevision: row.revision });
    if (areas.length) await send('POST', `/health/modules/pcos/symptoms/${row.id}/areas`, { areas });
  };
  const spots = symptoms.filter((s) => s.termCode === 'ACNE' && !s.bodyLocation);
  for (const [i, row] of spots.entries()) await place(row, ...SPOTS[i % SPOTS.length]!);
  if (spots.length) did.push(`${spots.length} acne entries with a place`);
  const pelvic = symptoms.filter((s) => s.termCode === 'PELVIC_PAIN' && !s.bodyLocation);
  for (const [i, row] of pelvic.entries()) await place(row, i % 3 ? 'Lower tummy, middle' : 'Lower tummy, middle and just above the pubic bone', []);
  if (pelvic.length) did.push(`${pelvic.length} pelvic pain entries with a place`);
  if (!symptoms.some((s) => s.termCode === 'HAIR_GROWTH')) {
    const add: ReadonlyArray<readonly [number, string, string, string, readonly string[], string, string]> = [
      [5, 'ACNE', 'Acne', 'Chin and left jaw', ['CHIN', 'FACE'], 'MILD', 'Felt like: sore'], [38, 'ACNE', 'Acne', 'Chin', ['CHIN'], 'MILD', 'Felt like: under the skin'], [70, 'ACNE', 'Acne', 'Chin and right jaw', ['CHIN', 'FACE'], 'MODERATE', 'Felt like: under the skin'],
      [12, 'HAIR_GROWTH', 'Unwanted hair growth', 'Chin and upper lip', ['CHIN', 'UPPER_LIP'], 'MILD', 'Felt like: fine'], [44, 'HAIR_GROWTH', 'Unwanted hair growth', 'Chin', ['CHIN'], 'MILD', 'Felt like: dark and thick'], [81, 'HAIR_GROWTH', 'Unwanted hair growth', 'Chin and upper lip', ['CHIN', 'UPPER_LIP'], 'MODERATE', 'Felt like: dark and thick'], [122, 'HAIR_GROWTH', 'Unwanted hair growth', 'Around the belly button', ['UPPER_ABDOMEN'], 'MILD', 'Felt like: fine'],
      [20, 'HAIR_LOSS', 'Hair loss', 'Top of the head', ['SCALP'], 'MILD', 'Felt like: more on the brush'], [61, 'HAIR_LOSS', 'Hair loss', 'Top of the head', ['SCALP'], 'MODERATE', 'Felt like: wider parting'], [104, 'HAIR_LOSS', 'Hair loss', 'Top of the head', ['SCALP'], 'MODERATE', 'Felt like: more on the brush'],
    ];
    for (const [ago, termCode, name, bodyLocation, areas, severity, description] of add) {
      const row = await send('POST', '/health/symptoms', { name, termCode, bodyLocation, severity, description, startedOn: on(back(ago)) });
      await send('POST', `/health/modules/pcos/symptoms/${row.id}/areas`, { areas });
    }
    did.push('skin and hair entries');
  }

  // Metformin: morning and evening for seven weeks, with a few evenings skipped or missed
  const metformin = ((await get('/health/medications')) as Row[]).find((m) => m.name === 'Metformin');
  if (metformin && !metformin.schedules?.length && !metformin.derivedFrequency?.schedules?.length) {
    await send('PATCH', `/health/medications/${metformin.id}`, { strength: '500 mg', expectedRevision: metformin.revision });
    const first = back(48), at = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`).toISOString();
    const plan = await send('POST', `/health/medications/${metformin.id}/schedules`, { frequencyType: 'DAILY', timesOfDay: ['09:00', '21:00'], startsAt: at(first, '00:00'), timezone: 'Asia/Kolkata', instructions: 'With food' });
    const skipped = new Set([9, 30]), missed = new Set([4, 17, 26, 41]);
    for (let ago = 48; ago >= 0; ago -= 1) for (const time of ['09:00', '21:00']) {
      const evening = time === '21:00', status = evening && skipped.has(ago) ? 'SKIPPED' : evening && missed.has(ago) ? 'MISSED' : 'TAKEN', due = at(back(ago), time);
      await send('POST', `/health/medications/${metformin.id}/doses`, { status, scheduleId: plan.id, scheduledFor: due, ...(status === 'TAKEN' ? { takenAt: new Date(Date.parse(due) + ((ago * 7) % 25) * 60_000).toISOString() } : {}) });
    }
    did.push('Metformin times and doses');
  }

  // her migraines: the condition, a tablet for when she needs one, and the latest ones as she would fill them in
  await send('PUT', '/health/profile/me/modules/migraine', { enabled: true });
  let migraine = ((await get('/health/conditions')) as Row[]).find((c) => c.termCode === 'MIGRAINE');
  if (!migraine) { migraine = (await send('POST', '/health/conditions', { name: 'Migraine', termCode: 'MIGRAINE', status: 'ACTIVE', diagnosedOn: { value: back(900).slice(0, 7), precision: 'MONTH' } })) as Row; did.push('migraine condition'); }
  const latest: Row[] = (await get(`/health/modules/migraine/episodes?limit=${ATTACKS.length}`)).data;
  if (latest.length && !latest.some((e) => e.headache.startedAt)) {
    const instant = (day: string, time: string, minutes = 0) => new Date(Date.parse(`${day}T${time}:00+05:30`) + minutes * 60_000).toISOString();
    let tablet = ((await get('/health/medications')) as Row[]).find((m) => m.name === 'Paracetamol');
    if (!tablet) { tablet = (await send('POST', '/health/medications', { name: 'Paracetamol', strength: '500 mg', status: 'ACTIVE', startedOn: on(back(380)), conditionId: migraine.id })) as Row; await send('POST', `/health/medications/${tablet.id}/schedules`, { frequencyType: 'AS_NEEDED', startsAt: instant(back(380), '00:00'), timezone: 'Asia/Kolkata' }); }
    for (const [i, e] of latest.entries()) {
      const a = ATTACKS[i]!, day = e.headache.startedOn.value as string;
      await send('PATCH', `/health/symptoms/${e.headache.id}`, { startedAt: instant(day, a.at), endedAt: instant(day, a.at, a.minutes), expectedRevision: e.headache.revision });
      await send('PATCH', `/health/modules/migraine/episodes/${e.id}`, { expectedRevision: e.revision, details: { headAreas: a.areas, lightSensitivity: a.light ?? null, soundSensitivity: a.sound ?? null, nausea: a.sick ?? null, triggers: a.triggers ?? [], weather: a.weather ?? [] } });
      if (a.reply === undefined) continue;
      const dose = await send('POST', `/health/medications/${tablet.id}/doses`, { status: 'TAKEN', takenAt: instant(day, a.at, 25) });
      await send('POST', `/health/modules/migraine/episodes/${e.id}/medicines`, { doseLogId: dose.id, ...(a.reply ? { response: a.reply } : {}) });
    }
    did.push(`${latest.length} migraines filled in`);
  }

  // weight once a month, and a few blood pressures
  if (!(await get('/health/measurements?type=WEIGHT&limit=1')).data.length) {
    for (const [i, value] of [71.6, 71.8, 71.1, 70.4, 70.6, 69.9, 69.3, 69.5, 68.8].entries()) await send('POST', '/health/measurements', { type: 'WEIGHT', value, unit: 'kg', measuredOn: on(back(3 + (8 - i) * 30)) });
    for (const [ago, systolic, diastolic] of [[95, 122, 80], [62, 118, 78], [33, 120, 77], [6, 116, 76]] as const) await send('POST', '/health/measurements/blood-pressure', { systolic, diastolic, unit: 'mmHg', measuredOn: on(back(ago)) });
    did.push('weight and blood pressure');
  }

  // what doctors ask about
  const ME = '/health/profile/me';
  if (!(await get(`${ME}/allergies`)).items.length) await send('POST', `${ME}/allergies`, { substance: 'Penicillin', category: 'DRUG', reaction: 'Itchy rash on the arms', severity: 'MODERATE', assertion: 'REACTION_REPORTED', clinicalStatus: 'ACTIVE', onsetOn: year('2014') });
  if (!(await get(`${ME}/family-history`)).items.length) for (const body of [{ relative: 'MOTHER', conditionText: 'Diabetes', onsetAgeYears: 47 }, { relative: 'AUNT', relativeDetail: 'Mother’s sister', conditionText: 'PCOS' }, { relative: 'FATHER', conditionText: 'High blood pressure', onsetAgeYears: 52 }, { relative: 'MATERNAL_GRANDMOTHER', conditionText: 'Diabetes', onsetAgeYears: 60 }]) await send('POST', `${ME}/family-history`, body);
  const events = await get('/health/events');
  if (!(events.data ?? events.items ?? events).length) { await send('POST', '/health/events', { type: 'PROCEDURE', title: 'Appendix removed', occurredOn: year('2015') }); did.push('health history'); }
  const cycle = await get(`${ME}/reproductive-history`).catch((error: Error & { status?: number }) => { if (error.status === 404) return null; throw error; });
  if (cycle?.menarcheAgeYears == null) await send('PUT', `${ME}/reproductive-history`, { menarcheAgeYears: 13, ...(cycle?.revision ? { expectedRevision: cycle.revision } : {}) });
  if (!(await get(`${ME}/pregnancies`)).items.length) await send('PUT', `${ME}/sections/pregnancies/assertion`, { kind: 'NONE_KNOWN' });

  // her everyday life in general
  const life = await get(`${ME}/lifestyle`);
  if (!life.item && !life.assertion) { await send('PUT', `${ME}/lifestyle`, { activityLevel: 'LIGHT', dietPattern: 'VEGETARIAN', sleepQuality: 'FAIR', occupationStress: 'MODERATE', smokingStatus: 'NEVER', alcoholUse: 'NONE' }); did.push('everyday life'); }

  // a visit to get ready for
  if (!(await get('/health/appointments')).data.length) { await send('POST', '/health/appointments', { kind: 'OTHER', title: 'Gynaecologist, about PCOS', day: back(-11), startTime: '11:00', place: 'Sample Women’s Clinic', clinicianName: 'Dr. Sample (made up)' }); did.push('a coming visit'); }

  // the reminders she asked for: her tablets, how she feels in the evening, and her sleep on two mornings
  if (metformin) {
    const { enabled } = await get(`/health/medications/${metformin.id}/reminders`);
    if (!enabled) { await send('PUT', `/health/medications/${metformin.id}/reminders`, { enabled: true, leadMinutes: 10 }); did.push('Metformin reminders'); }
  }
  if (!(await get('/check-in-schedules')).schedules.length) {
    await send('POST', '/check-in-schedules', { kind: 'WELLBEING', frequency: 'DAILY', daysOfWeek: [], timeOfDay: '19:30', timezone: 'Asia/Kolkata' });
    await send('POST', '/check-in-schedules', { kind: 'TRACKING', trackingKind: 'SLEEP', frequency: 'WEEKLY', daysOfWeek: [1, 6], timeOfDay: '10:00', timezone: 'Asia/Kolkata' });
    did.push('check-ins');
  }

  // the last days, so nothing stops short of yesterday
  if (!(await get('/health/journal')).data.length) for (const [ago, content] of [[16, 'Skin is calmer this month. I have been sleeping a little better too.'], [6, 'Headache again after a short night, just as my period started. Drank very little water today.'], [1, 'Slow, easy day. Walked in the evening and felt lighter after it.']] as const) await send('POST', '/health/journal', { content, occurredOn: on(back(ago)) });
  if (!(await get('/health/food')).data.length) for (const [ago, mealType, description] of [[2, 'BREAKFAST', 'Two idlis with sambar'], [2, 'LUNCH', 'Rice, dal and spinach'], [2, 'DINNER', 'Chapati with paneer'], [1, 'BREAKFAST', 'Oats with nuts and banana'], [1, 'LUNCH', 'Curd rice and beans'], [1, 'DINNER', 'Vegetable khichdi'], [0, 'BREAKFAST', 'Dosa with chutney'], [0, 'LUNCH', 'Chapati, chana and salad']] as const) await send('POST', '/health/food', { mealType, description, occurredOn: on(back(ago)) });
  const has = (list: Row[], day: string, extra: (r: Row) => boolean = () => true) => list.some((r) => r.occurredOn?.value === day && extra(r));
  const sleeps: Row[] = (await get('/health/sleep?limit=20')).data, moods: Row[] = (await get('/health/check-ins?limit=30')).data, water: Row[] = (await get('/health/hydration?limit=60')).data;
  for (const [ago, minutes, quality, rating, glasses] of [[2, 405, 'FAIR', 3, 5], [1, 450, 'GOOD', 4, 7], [0, 430, 'GOOD', 4, 6]] as const) {
    const day = back(ago);
    if (!sleeps.some((s) => s.startedOn?.value === day)) await send('POST', '/health/sleep', { startedOn: on(day), durationMinutes: minutes, quality });
    if (!has(moods, day, (m) => m.kind === 'MOOD')) await send('POST', '/health/check-ins', { kind: 'MOOD', rating, occurredOn: on(day) });
    if (!has(water, day)) for (let i = 0; i < glasses; i += 1) await send('POST', '/health/hydration', { amount: 250, unit: 'mL', drink: 'Water', occurredOn: on(day) });
  }

  // night sweats before many headaches, and what her phone counted
  did.push(...(await ashaPatterns(send, lastDay)));

  // two blood test reports: uploaded, read by FEMME, and each value confirmed and dated, as she would do it
  await readReports({ send, reports: ASHA_REPORTS, reportsDir, waitSeconds, did });
  // a scan, a photographed prescription, and a newer report whose values wait for her
  await addDocuments({ send, documents: ASHA_DOCUMENTS, dir: reportsDir, waitSeconds, did });
  if (did.length) { await send('POST', '/health/findings/refresh', {}).catch(() => did.push('links not calculated')); await send('POST', '/proactive/look', {}); }
  return did;
}
