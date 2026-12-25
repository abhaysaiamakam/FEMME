import { addDays } from './demo-data/life-generator.js';
import type { Row, Send } from './demo-reports.js';

/**
 * What the "Find my patterns" and "My daily rhythms" screens need from Asha: night sweats that often come the night before a headache, and
 * five weeks of daily totals from her phone with later nights in the last one. Made up, and written through the application's own routes.
 * The search itself stays off: turning it on is hers, so it is shown live. Each part is added only when it is missing.
 */
const on = (value: string) => ({ value, precision: 'DAY' });

/** The days of night sweats: on the day before four in five of her headaches (sometimes the same day), and a few with no headache near. */
export function sweatDays(headaches: readonly string[], lastDay: string): string[] {
  const days = [...new Set(headaches)].sort(), begins = days.filter((day) => !days.includes(addDays(day, -1))), out = new Set<string>();
  begins.forEach((day, i) => { if (i % 5 !== 3) out.add(i % 4 === 1 ? day : addDays(day, -1)); });
  begins.forEach((day, i) => { const alone = addDays(day, 5); if (i % 6 === 2 && ![4, 5, 6, 7].some((n) => days.includes(addDays(day, n)))) out.add(alone); });
  return [...out].filter((day) => day <= lastDay).sort();
}

export const PHONE_SIGNALS = ['SCREEN_MINUTES', 'NIGHT_MINUTES', 'PICKUPS', 'APP_CATEGORY_MINUTES'] as const;
const KINDS = [['SOCIAL', 0.34], ['ENTERTAINMENT', 0.27], ['PRODUCTIVITY', 0.12], ['OTHER', 0.27]] as const;
/** One day of her phone: weekends are a little longer, and `late` days have more use at night. The same day always gives the same numbers. */
export function phoneDay(day: string, late: boolean): Array<{ day: string; signal: string; category?: string; value: number }> {
  const n = Date.parse(`${day}T00:00:00Z`) / 864e5, wave = (step: number, size: number) => ((n * step) % (2 * size + 1)) - size, weekend = [0, 6].includes(new Date(n * 864e5).getUTCDay());
  const screen = 228 + wave(37, 28) + (weekend ? 34 : 0), night = late ? 66 + wave(11, 13) : 19 + wave(7, 8);
  return [
    { day, signal: 'SCREEN_MINUTES', value: screen }, { day, signal: 'NIGHT_MINUTES', value: night }, { day, signal: 'PICKUPS', value: 61 + wave(23, 11) },
    ...KINDS.map(([category, share]) => ({ day, signal: 'APP_CATEGORY_MINUTES', category, value: Math.round(screen * share) })),
  ];
}

export async function ashaPatterns(send: Send, lastDay: string): Promise<string[]> {
  const did: string[] = [], get = (path: string) => send('GET', path);
  const symptoms = (await get('/health/symptoms')) as Row[];
  if (!symptoms.some((s) => s.termCode === 'NIGHT_SWEATS')) {
    const days = sweatDays(symptoms.filter((s) => s.termCode === 'HEADACHE' && s.startedOn?.precision === 'DAY').map((s) => s.startedOn.value as string), lastDay);
    for (const [i, day] of days.entries()) await send('POST', '/health/symptoms', { name: 'Night sweats', termCode: 'NIGHT_SWEATS', severity: i % 3 === 1 ? 'MODERATE' : 'MILD', startedOn: on(day) });
    did.push(`${days.length} nights with night sweats`);
  }

  const before = await get('/health/behaviour/signals');
  if (!before.platform) {
    // switched on once; if she turns it off later, that is respected
    const purpose = ((await get('/consent/centre')).purposes as Row[]).find((p) => p.key === 'BEHAVIOURAL_SIGNALS');
    if (!purpose?.policy) return did;
    if (!purpose.decision.authorised) await send('POST', '/consent/grant', { policyId: purpose.actions?.grantPolicyId ?? purpose.policy.id, accepted: true });
    await send('PUT', '/health/behaviour/signals', { platform: 'ANDROID', enabled: PHONE_SIGNALS });
  }
  const now = await get('/health/behaviour/signals'), enabled = new Set((now.signals as Row[]).filter((s) => s.enabled).map((s) => s.key as string));
  if (!now.consented || !enabled.size) return did;
  const kept = new Set(((await get('/health/behaviour/days')).data as Row[]).map((d) => d.day as string)), newest = [...kept].sort().at(-1) ?? '', days: ReturnType<typeof phoneDay> = [];
  // two days have no numbers: the phone was off. A day without numbers is never a zero
  for (let ago = 41; ago >= 0; ago -= 1) { const day = addDays(lastDay, -ago); if (newest ? day > newest : ![15, 24].includes(ago)) days.push(...phoneDay(day, ago < 7).filter((d) => enabled.has(d.signal))); }
  if (days.length) { await send('POST', '/health/behaviour/days', { days }); did.push(`${new Set(days.map((d) => d.day)).size} days from her phone`); }
  return did;
}
