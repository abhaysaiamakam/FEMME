import { existsSync, readFileSync } from 'node:fs';

import { addDays } from './demo-data/life-generator.js';
import { visitNotes } from './demo-kavya.js';

/**
 * What Priya's screens need beyond her generated life. Without a dating basis nothing can work out her week, so her pregnancy home never opens.
 * Also her name, visits that fit their week, her tablets' times and doses, blood pressure, food, water, journal and the last few days. Made up,
 * and written through the application's own routes. Each part is added only when it is missing, so running it again changes nothing.
 */
type Row = Record<string, any>;
export interface PriyaOptions { baseUrl: string; token: string; /** The last whole day, yesterday. */ lastDay: string; picturesDir?: string }

const on = (value: string) => ({ value, precision: 'DAY' });
/** Earlier demonstration databases gave these visits titles that do not belong to their week. */
const RETITLE: ReadonlyArray<readonly [number, string, string]> = [
  [1, 'Anomaly scan', 'First scan'], [2, 'Routine antenatal check', 'Anomaly scan'], [3, 'Routine antenatal check', 'Glucose test and check'], [4, 'Glucose test visit', 'Routine antenatal check'], [5, 'Routine antenatal check', 'Growth scan'],
];

export async function completePriya({ baseUrl, token, lastDay, picturesDir = 'src/cli/demo-data/reports' }: PriyaOptions): Promise<string[]> {
  const did: string[] = [];
  const send = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    if (!response.ok) throw Object.assign(new Error(`DEMO_STEP_FAILED: ${method} ${path} answered ${response.status} ${text.slice(0, 200)}`), { status: response.status });
    return text ? JSON.parse(text) : null;
  };
  const get = (path: string) => send('GET', path);
  const back = (days: number) => addDays(lastDay, -days);
  const ME = '/health/profile/me';

  const pregnancy = ((await get(`${ME}/pregnancies`)).items as Row[]).find((p) => p.status === 'ONGOING');
  if (!pregnancy) return ['no ongoing pregnancy found, nothing added'];
  const lmp = pregnancy.startedOn.value as string, week = (weeks: number, days = 0) => addDays(lmp, weeks * 7 + days), HERS = `/health/pregnancy/${pregnancy.id}`;

  // the first day of her last period: her week, trimester and due date are worked out from it
  if (!(await get(`${HERS}/dating`)).entries.length) { await send('POST', `${HERS}/dating`, { basis: 'LAST_PERIOD', basisDate: lmp }); did.push('due date'); }

  const profile = await get(ME).catch((error: Error & { status?: number }) => { if (error.status === 404) return null; throw error; });
  if (!profile?.displayName) { await send('PUT', ME, { displayName: 'Priya', dateOfBirth: '1996-08-11', countryCode: 'IN', ...(profile ? { expectedRevision: profile.revision } : {}) }); did.push('name'); }
  const wishes = await get(`${ME}/preferences`);
  if (!wishes.stored) { await send('PATCH', `${ME}/preferences`, { expectedVersion: wishes.version, timeZone: 'Asia/Kolkata' }); did.push('time zone'); }

  // what she eats, so the food ideas are hers
  const life = await get(`${ME}/lifestyle`);
  if (!life.item?.dietPattern) { await send('PUT', `${ME}/lifestyle`, { dietPattern: 'VEGETARIAN', ...(life.item ? { expectedRevision: life.item.revision } : {}) }); did.push('diet'); }
  const allergies = await get(`${ME}/allergies`);
  if (!allergies.items.length && !allergies.assertion) await send('PUT', `${ME}/sections/allergies/assertion`, { kind: 'NONE_KNOWN' });

  const visits = ((await get('/health/appointments')).data as Row[]).filter((v) => v.kind === 'ANTENATAL').sort((a, b) => (a.day < b.day ? -1 : 1));
  if (visits.length === 6 && RETITLE.every(([i, was]) => visits[i]!.title === was)) {
    for (const [i, , title] of RETITLE) await send('PATCH', `/health/appointments/${visits[i]!.id}`, { title, expectedRevision: visits[i]!.revision });
    did.push('visit titles');
  }

  // her iron and folic acid: every evening for four weeks, two missed
  const iron = ((await get('/health/medications')) as Row[]).find((m) => m.name.startsWith('Iron'));
  if (iron && !iron.derivedFrequency?.schedules?.length) {
    const at = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`).toISOString();
    const plan = await send('POST', `/health/medications/${iron.id}/schedules`, { frequencyType: 'DAILY', timesOfDay: ['20:00'], startsAt: at(back(27), '00:00'), timezone: 'Asia/Kolkata', instructions: 'After dinner' });
    for (let ago = 27; ago >= 0; ago -= 1) {
      const due = at(back(ago), '20:00'), missed = ago === 9 || ago === 18;
      await send('POST', `/health/medications/${iron.id}/doses`, { status: missed ? 'MISSED' : 'TAKEN', scheduleId: plan.id, scheduledFor: due, ...(missed ? {} : { takenAt: new Date(Date.parse(due) + ((ago * 7) % 25) * 60_000).toISOString() }) });
    }
    did.push('tablet times and doses');
  }

  // blood pressure on the days of her visits, and one more weight
  if (!(await get('/health/measurements?type=BLOOD_PRESSURE_SYSTOLIC&limit=1')).data.length) {
    const past = visits.filter((v) => v.day <= lastDay);
    for (const [i, v] of past.entries()) { const [systolic, diastolic] = ([[112, 72], [108, 68], [110, 70], [114, 74]] as const)[i % 4]!; await send('POST', '/health/measurements/blood-pressure', { systolic, diastolic, unit: 'mmHg', measuredOn: on(v.day) }); }
    await send('POST', '/health/measurements', { type: 'WEIGHT', value: 66.8, unit: 'kg', measuredOn: on(back(1)) });
    did.push('blood pressure and weight');
  }

  const listed = async (path: string) => { const got = await get(path); return (got.data ?? got.items ?? got) as Row[]; };
  if (!(await listed(`${HERS}/milestones`)).some((m) => m.title === 'Felt the first kicks')) { await send('POST', `${HERS}/milestones`, { title: 'Felt the first kicks', day: week(19, 4) }); did.push('a milestone'); }
  // what she noticed about her own body, some weeks apart, so week by week has a story
  const noticed = (await listed(`${HERS}/body-changes`)).map((n) => n.note as string), changes = [
    [week(9, 2), 'BREASTS', 'Sore, and my bra feels tight'], [week(17, 5), 'SKIN', 'A thin dark line down my belly'], [week(22), 'BELLY', 'My usual clothes stopped fitting'], [week(25, 3), 'HAIR', 'My hair feels thicker'], [week(28, 2), 'BACK_AND_HIPS', 'Lower back aches when I stand for long'], [week(29, 6), 'ENERGY', 'Need a nap after lunch most days'],
  ] as const, missing = changes.filter(([day, , note]) => day <= lastDay && !noticed.includes(note));
  for (const [day, category, note] of missing) await send('POST', `${HERS}/body-changes`, { day, category, note });
  if (missing.length) did.push('notes about her body');

  // her pregnancy book: a few moments, and three pictures drawn from FEMME's own figure (nobody's photograph)
  const moments = (await listed(`${HERS}/milestones`)).map((m) => m.title as string);
  for (const [day, title] of [[week(12, 1), 'Heard the heartbeat'], [week(14), 'Told my family']] as const) if (!moments.includes(title)) { await send('POST', `${HERS}/milestones`, { title, day }); if (!did.includes('moments')) did.push('moments'); }
  if (!(await listed(`${HERS}/photos`)).length) {
    for (const [w, caption] of [[14, 'Just starting to show'], [22, 'Halfway, and a bit'], [29, 'Hello, seven months']] as const) {
      const path = `${picturesDir}/priya-week-${w}.jpg`;
      if (!existsSync(path)) { did.push(`priya-week-${w}.jpg not found`); continue; }
      const form = new FormData(); form.set('day', week(w, 1)); form.set('caption', caption); form.set('file', new Blob([readFileSync(path)], { type: 'image/jpeg' }), 'picture.jpg');
      const answer = await fetch(`${baseUrl}${HERS}/photos`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
      if (!answer.ok) throw new Error(`DEMO_STEP_FAILED: a picture answered ${answer.status}`);
    }
    did.push('pictures');
  }

  // the reminders she asked for: her iron tablet, and how she feels in the morning
  if (iron && !(await get(`/health/medications/${iron.id}/reminders`)).enabled) { await send('PUT', `/health/medications/${iron.id}/reminders`, { enabled: true, leadMinutes: 0 }); did.push('iron reminders'); }
  if (!(await get('/check-in-schedules')).schedules.length) { await send('POST', '/check-in-schedules', { kind: 'WELLBEING', frequency: 'DAILY', daysOfWeek: [], timeOfDay: '10:00', timezone: 'Asia/Kolkata' }); did.push('check-ins'); }

  // her questions for the next visit, and what was said at the last one
  const checks: Row[] = [...visits].sort((a, b) => (a.day < b.day ? -1 : 1));
  did.push(...(await visitNotes(send, checks.find((v) => v.day > lastDay), [['QUESTION', 'My back hurts when I stand for long. What can I do?'], ['QUESTION', 'Is it all right to travel by train next month?'], ['QUESTION', 'When should I call you once labour starts?']])));
  did.push(...(await visitNotes(send, checks.filter((v) => v.day <= lastDay).at(-1), [['VISIT_SUMMARY', 'Blood pressure was taken and we heard the heartbeat. Next scan is booked.'], ['FOLLOW_UP', 'Pick up the blood test report', true], ['FOLLOW_UP', 'Ask at work about leave dates']])));

  // the last days, so nothing stops short of yesterday
  if (!(await get('/health/journal')).data.length) { for (const [ago, content] of [[15, 'Clinic visit today. Wrote down my questions before going, and it helped.'], [6, 'So many kicks after dinner. We sat and counted them together.'], [1, 'Slept with a pillow under my side. Better night than last week.']] as const) await send('POST', '/health/journal', { content, occurredOn: on(back(ago)) }); did.push('journal'); }
  if (!(await get('/health/food')).data.length) { for (const [ago, mealType, description] of [[2, 'BREAKFAST', 'Ragi porridge with nuts'], [2, 'LUNCH', 'Rice, dal and spinach'], [2, 'DINNER', 'Chapati with paneer'], [1, 'BREAKFAST', 'Idli with sambar'], [1, 'LUNCH', 'Chapati, chana and curd'], [1, 'SNACK', 'Orange and roasted peanuts'], [1, 'DINNER', 'Vegetable khichdi'], [0, 'BREAKFAST', 'Vegetable upma'], [0, 'LUNCH', 'Rice, rajma and beans'], [0, 'DINNER', 'Dosa with sambar']] as const) await send('POST', '/health/food', { mealType, description, occurredOn: on(back(ago)) }); did.push('meals'); }
  const sleeps: Row[] = (await get('/health/sleep?limit=20')).data, moods: Row[] = (await get('/health/check-ins?limit=30')).data, water: Row[] = (await get('/health/hydration?limit=60')).data;
  for (const [ago, minutes, quality, rating, glasses] of [[2, 420, 'FAIR', 3, 7], [1, 465, 'GOOD', 4, 8], [0, 440, 'GOOD', 4, 8]] as const) {
    const day = back(ago);
    if (!sleeps.some((s) => s.startedOn?.value === day)) await send('POST', '/health/sleep', { startedOn: on(day), durationMinutes: minutes, quality });
    if (!moods.some((m) => m.kind === 'MOOD' && m.occurredOn?.value === day)) await send('POST', '/health/check-ins', { kind: 'MOOD', rating, occurredOn: on(day) });
    if (!water.some((w) => w.occurredOn?.value === day)) { for (let i = 0; i < glasses; i += 1) await send('POST', '/health/hydration', { amount: 250, unit: 'mL', drink: 'Water', occurredOn: on(day) }); if (!did.includes('the last days')) did.push('the last days'); }
  }
  if (did.length) { await send('POST', '/health/findings/refresh', {}).catch(() => did.push('links not calculated')); await send('POST', '/proactive/look', {}); }
  return did;
}
