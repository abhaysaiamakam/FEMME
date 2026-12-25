import { addDays } from './demo-data/life-generator.js';
import type { Row, Send } from './demo-reports.js';

/**
 * What the Adenomyosis and Menopause screens need: how heavy each day of Meera's latest periods was, and Lakshmi's hot flushes with their times.
 * Made up, and written through the application's own routes. Each part is added only when it is missing.
 */
type Flow = 'SPOTTING' | 'LIGHT' | 'MEDIUM' | 'HEAVY';
const SHORT: readonly Flow[] = ['HEAVY', 'HEAVY', 'LIGHT'], LONG: readonly Flow[] = ['MEDIUM', 'HEAVY', 'HEAVY', 'MEDIUM', 'LIGHT', 'SPOTTING'], KEPT = 7;

/** One line for each day of her latest seven periods. One day is left without an answer, as happens in a real diary, and twice there is spotting between periods. */
export function bleedingDiary(periods: ReadonlyArray<{ start: string; end: string }>, lastDay: string): Array<{ day: string; intensity: Flow }> {
  const out: Array<{ day: string; intensity: Flow }> = [], latest = [...periods].sort((a, b) => a.start.localeCompare(b.start)).slice(-KEPT);
  latest.forEach(({ start, end }, at) => {
    for (let i = 0, day = start; day <= end && i < LONG.length; i += 1, day = addDays(start, i)) {
      if (at === latest.length - 3 && i === 2) continue;
      out.push({ day, intensity: (addDays(start, 3) > end ? SHORT : LONG)[i]! });
    }
    const between = addDays(start, 15), next = latest[at + 1]?.start;
    if (at % 3 === 1 && next && between < next) out.push({ day: between, intensity: 'SPOTTING' });
  });
  return out.filter((entry) => entry.day <= lastDay);
}

export async function meeraAdenomyosis(send: Send, lastDay: string): Promise<string[]> {
  const did: string[] = [], get = (path: string) => send('GET', path);
  if (!((await get('/health/conditions')) as Row[]).some((c) => c.termCode === 'ADENOMYOSIS')) {
    const condition = (await send('POST', '/health/conditions', { name: 'Adenomyosis', termCode: 'ADENOMYOSIS', status: 'ACTIVE', diagnosedOn: { value: addDays(lastDay, -210).slice(0, 7), precision: 'MONTH' } })) as Row;
    await send('PUT', '/health/profile/me/modules/adenomyosis', { enabled: true });
    await send('POST', '/health/medications', { name: 'Iron tablet', strength: '60 mg', status: 'ACTIVE', startedOn: { value: addDays(lastDay, -150), precision: 'DAY' }, conditionId: condition.id });
    did.push('adenomyosis');
  }
  if (!(await get('/health/bleeding-days?limit=1')).data.length) {
    const periods = ((await get('/health/cycles/history')).cycles as Row[]).filter((c) => c.periodEnd).map((c) => ({ start: (c.periodStart as string).slice(0, 10), end: (c.periodEnd as string).slice(0, 10) })), diary = bleedingDiary(periods, lastDay);
    for (const entry of diary) await send('POST', '/health/bleeding-days', entry);
    did.push(`${diary.length} days of bleeding`);
  }
  return did;
}

/** Her hot flushes: how many days before the last day, the time on her clock, and how strong she said it was. */
export const LAKSHMI_FLUSHES: ReadonlyArray<readonly [number, string, ('MILD' | 'MODERATE' | 'SEVERE')?]> = [
  [0, '02:40', 'MODERATE'], [0, '19:15'], [2, '03:10', 'SEVERE'], [4, '14:25', 'MILD'], [4, '23:20', 'MODERATE'], [5, '20:05'], [8, '02:15', 'SEVERE'], [8, '11:30', 'MILD'], [11, '18:40', 'MODERATE'], [13, '03:35', 'MODERATE'], [13, '22:50'], [16, '15:10', 'MILD'],
  [19, '01:55', 'SEVERE'], [22, '19:45', 'MODERATE'], [23, '09:20'], [27, '23:40', 'MODERATE'], [33, '02:30', 'MODERATE'], [36, '17:25', 'MILD'], [41, '04:05', 'SEVERE'], [47, '21:10', 'MILD'], [52, '13:35'], [58, '22:30', 'MODERATE'],
];
const LAKSHMI_DAYS: ReadonlyArray<readonly [string, string, readonly number[]]> = [
  ['NIGHT_SWEATS', 'Night sweats', [2, 8, 13, 19]], ['VAGINAL_DRYNESS', 'Vaginal dryness', [6, 20, 34, 51, 70]], ['URINARY_SYMPTOMS', 'Urinary symptoms', [15, 44]], ['IRRITABILITY', 'Irritability', [3, 12, 31, 66, 98]],
];

export async function lakshmiMenopause(send: Send, lastDay: string): Promise<string[]> {
  const did: string[] = [], get = (path: string) => send('GET', path);
  if (!((await get('/health/conditions')) as Row[]).some((c) => c.termCode === 'PERIMENOPAUSE_MENOPAUSE')) {
    await send('POST', '/health/conditions', { name: 'Perimenopause', termCode: 'PERIMENOPAUSE_MENOPAUSE', status: 'ACTIVE', diagnosedOn: { value: addDays(lastDay, -330).slice(0, 7), precision: 'MONTH' } });
    await send('PUT', '/health/profile/me/modules/menopause', { enabled: true });
    did.push('perimenopause');
  }
  const symptoms: Row[] = await get('/health/symptoms');
  if (!symptoms.some((s) => s.termCode === 'HOT_FLUSHES' && s.startedAt && s.startedAt < `${addDays(lastDay, 1)}T00:00:00`)) {
    for (const [back, time, severity] of LAKSHMI_FLUSHES) await send('POST', '/health/symptoms', { name: 'Hot flushes', termCode: 'HOT_FLUSHES', startedAt: new Date(`${addDays(lastDay, -back)}T${time}:00+05:30`).toISOString(), ...(severity ? { severity } : {}) });
    did.push(`${LAKSHMI_FLUSHES.length} hot flushes with a time`);
  }
  if (!symptoms.some((s) => s.termCode === 'VAGINAL_DRYNESS')) {
    for (const [termCode, name, days] of LAKSHMI_DAYS) for (const back of days) await send('POST', '/health/symptoms', { name, termCode, startedOn: { value: addDays(lastDay, -back), precision: 'DAY' } });
    did.push('night sweats and other days');
  }
  return did;
}
