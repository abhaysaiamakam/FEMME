import { addDays } from './demo-data/life-generator.js';
import { meeraAdenomyosis } from './demo-changes.js';
import { pmddDiary } from './demo-pmdd.js';
import { sender } from './demo-reports.js';

/**
 * What Meera's Endometriosis, PMDD and Adenomyosis screens need beyond her generated life: the conditions, her private daily answers, her pain day by day in and between her own periods, what it
 * stopped her doing, and what she said after a tablet. Made up, and written through the application's own routes as she would write it. Each part
 * is added only when it is missing, so running it again changes nothing.
 */
type Row = Record<string, any>;
export interface MeeraOptions { baseUrl: string; token: string; /** The last whole day, yesterday. */ lastDay: string }
type Impact = 'NONE' | 'SOME' | 'A_LOT' | 'STOPPED_ME';
type Reply = 'HELPED' | 'HELPED_A_LITTLE' | 'DID_NOT_HELP';
export interface MeeraPain { day: number; score: number; places: string[]; impact?: Impact; feels?: string[]; reply?: Reply; own?: Record<string, boolean> }

const LOW = 'LOWER_TUMMY_MIDDLE', LEFT = 'LOWER_TUMMY_LEFT', BACK = 'LOWER_BACK_MIDDLE', PUBIC = 'ABOVE_PUBIC_BONE';
/** One list for each of her latest seven cycles, the oldest first: the day of the cycle and what the pain was like. */
export const MEERA_PAIN: ReadonlyArray<readonly MeeraPain[]> = [
  [{ day: 1, score: 7, places: [LOW, BACK], impact: 'A_LOT', feels: ['CRAMPING'], reply: 'HELPED_A_LITTLE' }, { day: 2, score: 8, places: [LOW, PUBIC], impact: 'STOPPED_ME', feels: ['STABBING'], reply: 'DID_NOT_HELP' }, { day: 3, score: 5, places: [LOW], impact: 'SOME' }, { day: 15, score: 4, places: [LEFT], impact: 'SOME', feels: ['DULL'] }],
  [{ day: 1, score: 6, places: [LOW], impact: 'A_LOT', feels: ['CRAMPING'], reply: 'HELPED' }, { day: 2, score: 7, places: [LOW, BACK], impact: 'A_LOT', reply: 'HELPED_A_LITTLE' }, { day: 3, score: 4, places: [LOW], impact: 'NONE' }],
  [{ day: 1, score: 8, places: [LOW, BACK], impact: 'STOPPED_ME', feels: ['CRAMPING', 'STABBING'], reply: 'DID_NOT_HELP', own: { openingBowels: true } }, { day: 2, score: 8, places: [LOW, PUBIC], impact: 'STOPPED_ME', reply: 'HELPED_A_LITTLE', own: { openingBowels: true } }, { day: 3, score: 6, places: [LOW], impact: 'A_LOT', reply: 'HELPED' }, { day: 14, score: 5, places: [LEFT], impact: 'SOME', feels: ['DULL'], own: { duringSex: true } }, { day: 15, score: 4, places: [LEFT], impact: 'SOME' }],
  [{ day: 1, score: 6, places: [LOW], impact: 'A_LOT', reply: 'HELPED' }, { day: 2, score: 7, places: [LOW, BACK], impact: 'A_LOT', reply: 'HELPED' }, { day: 16, score: 3, places: [LEFT], impact: 'NONE' }],
  [{ day: 1, score: 7, places: [LOW, BACK], impact: 'A_LOT', feels: ['CRAMPING'], reply: 'HELPED_A_LITTLE', own: { openingBowels: true } }, { day: 2, score: 9, places: [LOW, PUBIC, BACK], impact: 'STOPPED_ME', feels: ['STABBING'], reply: 'DID_NOT_HELP', own: { openingBowels: true } }, { day: 3, score: 6, places: [LOW], impact: 'SOME' }, { day: 13, score: 4, places: [LEFT], impact: 'SOME', own: { duringSex: true } }, { day: 14, score: 6, places: [LEFT], impact: 'A_LOT', reply: 'HELPED' }, { day: 25, score: 3, places: [BACK] }],
  [{ day: 1, score: 6, places: [LOW], impact: 'SOME', reply: 'HELPED' }, { day: 2, score: 7, places: [LOW, BACK], impact: 'A_LOT', reply: 'HELPED_A_LITTLE' }, { day: 3, score: 5, places: [LOW], impact: 'SOME' }, { day: 15, score: 5, places: [LEFT], impact: 'SOME', feels: ['DULL'], own: { duringSex: true } }],
  [{ day: 1, score: 7, places: [LOW, BACK], impact: 'A_LOT', feels: ['CRAMPING'], reply: 'HELPED' }, { day: 2, score: 8, places: [LOW, PUBIC], impact: 'A_LOT', reply: 'HELPED_A_LITTLE', own: { openingBowels: true } }, { day: 3, score: 5, places: [LOW], impact: 'SOME' }],
];
const PAIN = ['PELVIC_PAIN', 'CRAMPS'], on = (value: string) => ({ value, precision: 'DAY' });

export async function completeMeera({ baseUrl, token, lastDay }: MeeraOptions): Promise<string[]> {
  const did: string[] = [];
  const send = sender(baseUrl, token);
  const get = (path: string) => send('GET', path);
  const ME = '/health/profile/me';

  const profile = await get(ME).catch((error: Error & { status?: number }) => { if (error.status === 404) return null; throw error; });
  if (!profile?.displayName) { await send('PUT', ME, { displayName: 'Meera', dateOfBirth: '1994-02-09', countryCode: 'IN', ...(profile ? { expectedRevision: profile.revision } : {}) }); did.push('name'); }
  const wishes = await get(`${ME}/preferences`);
  if (wishes.timeZone !== 'Asia/Kolkata') { await send('PATCH', `${ME}/preferences`, { expectedVersion: wishes.version, timeZone: 'Asia/Kolkata' }); did.push('time zone'); }

  let condition = ((await get('/health/conditions')) as Row[]).find((c) => c.termCode === 'ENDOMETRIOSIS');
  if (!condition) { condition = (await send('POST', '/health/conditions', { name: 'Endometriosis', termCode: 'ENDOMETRIOSIS', status: 'ACTIVE', diagnosedOn: { value: addDays(lastDay, -640).slice(0, 7), precision: 'MONTH' } })) as Row; did.push('condition'); }
  await send('PUT', `${ME}/modules/endometriosis`, { enabled: true });

  let tablet = ((await get('/health/medications')) as Row[]).find((m) => m.name === 'Paracetamol');
  if (!tablet) { tablet = (await send('POST', '/health/medications', { name: 'Paracetamol', strength: '500 mg', status: 'ACTIVE', startedOn: on(addDays(lastDay, -400)), conditionId: condition.id })) as Row; await send('POST', `/health/medications/${tablet.id}/schedules`, { frequencyType: 'AS_NEEDED', startsAt: new Date(`${addDays(lastDay, -400)}T00:00:00+05:30`).toISOString(), timezone: 'Asia/Kolkata' }); did.push('pain tablet'); }

  const symptoms: Row[] = await get('/health/symptoms');
  if (!symptoms.some((s) => PAIN.includes(s.termCode) && s.painLocations?.length)) {
    const starts = ((await get('/health/cycles/history')).cycles as Row[]).map((c) => (c.periodStart as string).slice(0, 10)).sort().slice(-MEERA_PAIN.length), taken = new Set(symptoms.filter((s) => PAIN.includes(s.termCode)).map((s) => s.startedOn?.value as string));
    let n = 0;
    for (const [i, start] of starts.entries()) for (const p of MEERA_PAIN[MEERA_PAIN.length - starts.length + i]!) {
      const day = addDays(start, p.day - 1);
      if (day > lastDay || taken.has(day) || (starts[i + 1] && day >= starts[i + 1]!)) continue;
      const entry = await send('POST', '/health/symptoms', { name: 'Pelvic pain', termCode: 'PELVIC_PAIN', painLocations: p.places, painScore: p.score, startedOn: on(day) });
      const detail = await send('POST', `/health/modules/pain/symptoms/${entry.id}/details`, { details: { ...(p.feels ? { feels: p.feels } : {}), ...(p.impact ? { dailyImpact: p.impact } : {}), ...p.own } });
      if (p.reply) {
        const dose = await send('POST', `/health/medications/${tablet.id}/doses`, { status: 'TAKEN', takenAt: new Date(`${day}T10:30:00+05:30`).toISOString() });
        await send('POST', `/health/modules/pain/details/${detail.id}/medicines`, { doseLogId: dose.id, response: p.reply });
      }
      n += 1;
    }
    did.push(`${n} days of pain`);
    let others = 0;
    for (const start of starts.slice(-4)) for (const [d, name, termCode] of [[2, 'Digestive upset', 'DIGESTIVE_UPSET'], [3, 'Fatigue', 'FATIGUE']] as const) {
      const day = addDays(start, d - 1);
      if (day > lastDay) continue;
      await send('POST', '/health/symptoms', { name, termCode, severity: 'MODERATE', startedOn: on(day) }); others += 1;
    }
    did.push(`${others} other symptoms`);
  }
  // PMDD: the condition with its space, and her private answers for the latest five cycles
  if (!((await get('/health/conditions')) as Row[]).some((c) => c.termCode === 'PMDD')) {
    await send('POST', '/health/conditions', { name: 'PMDD', termCode: 'PMDD', status: 'ACTIVE', diagnosedOn: { value: addDays(lastDay, -300).slice(0, 7), precision: 'MONTH' } });
    await send('PUT', `${ME}/modules/pmdd`, { enabled: true });
    did.push('PMDD');
  }
  if (!(await get('/health/modules/pmdd/days?limit=1')).data.length) {
    const starts = ((await get('/health/cycles/history')).cycles as Row[]).map((c) => (c.periodStart as string).slice(0, 10)), diary = pmddDiary(starts, lastDay);
    for (const entry of diary) await send('POST', '/health/modules/pmdd/days', entry);
    did.push(`${diary.length} daily PMDD answers`);
  }
  did.push(...(await meeraAdenomyosis(send, lastDay)));
  if (did.length) { await send('POST', '/health/findings/refresh', {}).catch(() => did.push('links not calculated')); await send('POST', '/proactive/look', {}); }
  return did;
}
