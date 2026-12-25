import { addDays } from './demo-data/life-generator.js';
import { sender, type Row } from './demo-reports.js';

export interface KavyaOptions { baseUrl: string; token: string; /** The last whole day, yesterday. */ lastDay: string }
const on = (value: string) => ({ value, precision: 'DAY' });

/**
 * What Kavya's recovery, feeding and visit screens need beyond her first records: her name, her bleeding since the birth, her mood and nights, and her
 * notes for two visits. Made up, and written through the application's own routes. Each part is added only when it is missing.
 */
export async function completeKavya({ baseUrl, token, lastDay }: KavyaOptions): Promise<string[]> {
  const did: string[] = [], send = sender(baseUrl, token), get = (path: string) => send('GET', path), ME = '/health/profile/me';
  const birth = ((await get(`${ME}/pregnancies`)).items as Row[]).find((p) => p.status === 'ENDED' && p.outcome === 'LIVE_BIRTH')?.endedOn?.value as string | undefined;
  if (!birth) return ['no birth found, nothing added'];

  const profile = await get(ME).catch((error: Error & { status?: number }) => { if (error.status === 404) return null; throw error; });
  if (!profile?.displayName) { await send('PUT', ME, { displayName: 'Kavya', dateOfBirth: '1995-03-02', countryCode: 'IN', ...(profile ? { expectedRevision: profile.revision } : {}) }); did.push('name'); }
  const wishes = await get(`${ME}/preferences`);
  if (!wishes.stored) { await send('PATCH', `${ME}/preferences`, { expectedVersion: wishes.version, timeZone: 'Asia/Kolkata' }); did.push('time zone'); }

  // bleeding that fades over five weeks, with a few days she did not write down; never heavy, so no urgent rule is set off by sample data
  if (!(await get('/health/bleeding-days?limit=1')).data.length) {
    for (let i = 0; i <= 33; i += 1) {
      const day = addDays(birth, i); if (day > lastDay || [8, 15, 22, 26, 30].includes(i)) continue;
      await send('POST', '/health/bleeding-days', { day, intensity: i < 7 ? 'MEDIUM' : i < 19 ? 'LIGHT' : 'SPOTTING' });
    }
    did.push('bleeding');
  }
  const moods: Row[] = (await get('/health/check-ins?limit=50')).data, sleeps: Row[] = (await get('/health/sleep?limit=20')).data;
  if (moods.length < 5) { for (const [ago, rating] of [[6, 3], [5, 2], [4, 3], [3, 4], [1, 3], [0, 4]] as const) await send('POST', '/health/check-ins', { kind: 'MOOD', rating, occurredOn: on(addDays(lastDay, -ago)) }); did.push('mood'); }
  if (!sleeps.length) { for (const [ago, minutes] of [[7, 300], [6, 340], [5, 280], [4, 330], [3, 365], [2, 310], [1, 350]] as const) await send('POST', '/health/sleep', { startedOn: on(addDays(lastDay, -ago)), durationMinutes: minutes, quality: minutes < 320 ? 'POOR' : 'FAIR' }); did.push('nights'); }

  // feeds up to this hour in India, so the log never stops a day short
  const here = new Date(Date.now() + 5.5 * 3_600_000).toISOString(), today = here.slice(0, 10), clock = here.slice(11, 16);
  const feeds: Row[] = (await get(`/health/feeding?from=${addDays(today, -6)}&to=${today}`)).data, last = feeds.map((f) => f.day as string).sort().at(-1) ?? addDays(today, -7);
  let more = 0;
  for (let day = addDays(last, 1); day <= today; day = addDays(day, 1)) for (const [i, time] of ['01:40', '05:10', '08:30', '12:15', '16:00', '19:40', '22:50'].entries()) {
    if (day === today && time > clock) continue;
    await send('POST', '/health/feeding', i === 6 ? { kind: 'FORMULA', day, startTime: time, amount: 90, amountUnit: 'ML' } : { kind: 'BREAST', day, startTime: time, side: i % 2 ? 'RIGHT' : 'LEFT', durationMinutes: 12 + ((i * 5) % 9) }); more += 1;
  }
  if (more) did.push(`${more} feeds up to now`);

  const visits: Row[] = (await get('/health/appointments')).data;
  did.push(...(await visitNotes(send, visits.find((v) => v.status === 'PLANNED'), [['QUESTION', 'When can I start exercising again?'], ['QUESTION', 'My lower back still aches after feeding. What can help?'], ['QUESTION', 'Which contraception suits me while breastfeeding?']])));
  did.push(...(await visitNotes(send, visits.find((v) => v.status === 'ATTENDED'), [['VISIT_SUMMARY', 'She checked my stitches and asked about my sleep. Baby’s weight was measured too.'], ['FOLLOW_UP', 'Book the six-week check', true], ['FOLLOW_UP', 'Bring the baby’s vaccination card next time']])));
  return did;
}

/** Her own lines about one visit, when it has none yet. */
export async function visitNotes(send: (method: string, path: string, body?: unknown) => Promise<any>, visit: Row | undefined, lines: ReadonlyArray<readonly [kind: string, text: string, done?: boolean]>): Promise<string[]> {
  if (!visit || (await send('GET', `/health/appointments/${visit.id}/notes`)).data.length) return [];
  for (const [kind, text, done] of lines) { const got = await send('POST', `/health/appointments/${visit.id}/notes`, { kind, text }); if (done) await send('PATCH', `/health/appointments/${visit.id}/notes/${got.id}`, { done: true, expectedRevision: got.revision }); }
  return [`notes for ${visit.title}`];
}
