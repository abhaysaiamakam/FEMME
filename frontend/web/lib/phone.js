import { Capacitor } from '@capacitor/core';

import { api, phoneDays } from './api';
import { toSend } from './rhythms.js';

/** Whether this is the phone app, whether the phone can tell, and whether she has allowed it there. On the website all are false. */
export const phoneState = async () => { if (!Capacitor.isNativePlatform()) return { app: false, supported: false, allowed: false }; try { return { app: true, ...(await phoneDays.state()) }; } catch { return { app: true, supported: false, allowed: false }; } };
export const askPhone = () => phoneDays.ask();
let sent = '';
/** Sends the finished days she allowed, at most once a day unless asked again. Says whether anything new went. */
export async function sendPhoneDays(today, { settings, kept, again = false } = {}) {
  if (!Capacitor.isNativePlatform() || (sent === today && !again)) return 0;
  const s = settings ?? (await api('GET', '/health/behaviour/signals'));
  if (!s.consented || !s.signals.some((x) => x.enabled) || !(await phoneState()).allowed) return 0;
  const { days } = await phoneDays.read(), have = kept ?? (await api('GET', '/health/behaviour/days')).data, fresh = toSend(days, s.signals, have, today);
  if (fresh.length) await api('POST', '/health/behaviour/days', { days: fresh });
  sent = today;
  return fresh.length;
}
