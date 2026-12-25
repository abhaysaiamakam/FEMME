import { addDays } from './demo-data/life-generator.js';
import { lakshmiMenopause } from './demo-changes.js';
import { type Row, readReports, sender } from './demo-reports.js';

/**
 * What Lakshmi's screens need beyond her generated life: her name, an underactive thyroid, her daily tablet with its doses, her weight, how she
 * felt, four thyroid reports, and her perimenopause with its hot flushes. Made up, and written through the application's own routes as she would write it; a blood test exists only
 * because its report was uploaded, read and confirmed. Each part is added only when it is missing, so running it again changes nothing.
 */
/** Each report and the collection date printed on it (day first). */
export const LAKSHMI_REPORTS: Readonly<Record<string, string>> = { 'lakshmi-january.pdf': '2026-01-20', 'lakshmi-april.pdf': '2026-04-14', 'lakshmi-july.pdf': '2026-07-21', 'lakshmi-october.pdf': '2026-10-27' };
export interface LakshmiOptions { baseUrl: string; token: string; /** The last whole day, yesterday. */ lastDay: string; reportsDir?: string; waitSeconds?: number }

const on = (value: string) => ({ value, precision: 'DAY' });
/** Her tablets: the first strength, and the one her doctor moved her to after the April report. */
const FIRST = { strength: '25 mcg', from: '2026-01-28', to: '2026-04-16' }, NOW = { strength: '50 mcg', from: '2026-04-17' };
const FELT: ReadonlyArray<readonly [string, string, readonly string[]]> = [
  ['HAIR_LOSS', 'Hair loss', ['2026-01-11', '2026-02-06', '2026-03-02', '2026-04-22', '2026-07-05']],
  ['SLEEP_DISTURBANCE', 'Disturbed sleep', ['2026-01-07', '2026-01-23', '2026-02-14', '2026-03-19', '2026-05-08', '2026-08-16', '2026-10-03', '2026-11-21', '2026-12-09']],
  ['ANXIETY', 'Anxiety', ['2026-02-20', '2026-05-29', '2026-09-12']],
];

export async function completeLakshmi({ baseUrl, token, lastDay, reportsDir = 'src/cli/demo-data/reports', waitSeconds = 40 }: LakshmiOptions): Promise<string[]> {
  const did: string[] = [], send = sender(baseUrl, token), get = (path: string) => send('GET', path), ME = '/health/profile/me';
  const at = (day: string, minutes = 0) => new Date(Date.parse(`${day}T06:30:00+05:30`) + minutes * 60_000).toISOString();

  // her name, her age and where she lives
  const profile = await get(ME).catch((error: Error & { status?: number }) => { if (error.status === 404) return null; throw error; });
  if (!profile?.displayName) { await send('PUT', ME, { displayName: 'Lakshmi', dateOfBirth: '1980-02-09', countryCode: 'IN', ...(profile ? { expectedRevision: profile.revision } : {}) }); did.push('name'); }
  const wishes = await get(`${ME}/preferences`);
  if (wishes.timeZone !== 'Asia/Kolkata') { await send('PATCH', `${ME}/preferences`, { expectedVersion: wishes.version, timeZone: 'Asia/Kolkata' }); did.push('time zone'); }

  // her thyroid: the condition and its space, turned on once with it, so that turning it off later is respected
  let thyroid = ((await get('/health/conditions')) as Row[]).find((c) => c.termCode === 'THYROID_CONDITION');
  if (!thyroid) {
    thyroid = (await send('POST', '/health/conditions', { name: 'Underactive thyroid', termCode: 'THYROID_CONDITION', status: 'ACTIVE', diagnosedOn: { value: '2026-01', precision: 'MONTH' } })) as Row;
    await send('PUT', `${ME}/modules/thyroid`, { enabled: true });
    did.push('thyroid condition');
  }

  // one tablet every morning: the first strength for eleven weeks, then the present one, with a few mornings skipped or missed
  // (the days up to the day it was first written; what she marks afterwards is hers)
  const mine = ((await get('/health/medications')) as Row[]).filter((m) => m.name === 'Levothyroxine');
  for (const course of [FIRST, NOW] as ReadonlyArray<{ strength: string; from: string; to?: string }>) {
    let tablet = mine.find((m) => m.strength === course.strength);
    const known: Row[] = tablet ? await get(`/health/medications/${tablet.id}/doses`) : [];
    tablet ??= (await send('POST', '/health/medications', { name: 'Levothyroxine', strength: course.strength, status: 'ACTIVE', startedOn: on(course.from), conditionId: thyroid.id })) as Row;
    const plan = ((await get(`/health/medications/${tablet.id}/schedules`)) as Row[])[0] ?? (await send('POST', `/health/medications/${tablet.id}/schedules`, { frequencyType: 'DAILY', timesOfDay: ['06:30'], startsAt: new Date(`${course.from}T00:00:00+05:30`).toISOString(), timezone: 'Asia/Kolkata', instructions: 'As my doctor told me' }));
    const have = new Set(known.map((d) => Date.parse(d.scheduledFor as string)));
    // the newest first, so that a run cut short leaves no gap in the latest months
    const days: string[] = [], written = addDays((tablet.createdAt as string).slice(0, 10), -1), end = course.to ?? (written < lastDay ? written : lastDay);
    for (let day = course.from; day <= end; day = addDays(day, 1)) days.push(day);
    let added = 0;
    for (const [i, day] of [...days.entries()].reverse()) {
      if (have.has(Date.parse(at(day)))) continue;
      const status = i % 37 === 20 ? 'SKIPPED' : i % 19 === 11 ? 'MISSED' : 'TAKEN';
      await send('POST', `/health/medications/${tablet.id}/doses`, { status, scheduleId: plan.id, scheduledFor: at(day), ...(status === 'TAKEN' ? { takenAt: at(day, (i * 7) % 25) } : {}) });
      added += 1;
    }
    if (course.to) { const now = await get(`/health/medications/${tablet.id}`); if (now.status === 'ACTIVE') await send('PATCH', `/health/medications/${tablet.id}`, { status: 'COMPLETED', endedOn: on(course.to), expectedRevision: now.revision }); }
    if (added) did.push(`Levothyroxine ${course.strength}: ${added} days of doses`);
  }

  // how she felt, beside the tired days she already has
  const symptoms: Row[] = await get('/health/symptoms');
  for (const [termCode, name, days] of FELT) {
    if (symptoms.some((s) => s.termCode === termCode)) continue;
    for (const day of days) await send('POST', '/health/symptoms', { name, termCode, severity: 'MILD', startedOn: on(day) });
    did.push(`${days.length} ${name.toLowerCase()} entries`);
  }
  if (!(await get('/health/measurements?type=WEIGHT&limit=1')).data.length) {
    for (const [day, value] of [['2026-01-20', 66.4], ['2026-02-22', 66.9], ['2026-04-14', 66.2], ['2026-06-07', 65.5], ['2026-07-21', 65.7], ['2026-09-06', 64.9], ['2026-10-27', 65.2], ['2026-12-13', 64.8]] as const) await send('POST', '/health/measurements', { type: 'WEIGHT', value, unit: 'kg', measuredOn: on(day) });
    did.push('weight');
  }

  // four thyroid reports: uploaded, read by FEMME, and each value confirmed and dated, as she would do it
  await readReports({ send, reports: LAKSHMI_REPORTS, reportsDir, waitSeconds, did });
  did.push(...(await lakshmiMenopause(send, lastDay)));
  if (did.length) { await send('POST', '/health/findings/refresh', {}).catch(() => did.push('links not calculated')); await send('POST', '/proactive/look', {}); }
  return did;
}
