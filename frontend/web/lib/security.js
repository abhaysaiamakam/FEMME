// Her account: which devices are signed in, what happened, and the second step. No secret is kept here.
const BROWSER = [[/Edg(A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/SamsungBrowser\//, 'Samsung Internet'], [/Firefox\/|FxiOS\//, 'Firefox'], [/CriOS\/|Chrome\//, 'Chrome'], [/Safari\//, 'Safari']];
const SYSTEM = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Macintosh|Mac OS X/, 'Mac'], [/CrOS/, 'Chromebook'], [/Linux/, 'Linux']];
const first = (list, text) => list.find(([re]) => re.test(text))?.[1] ?? '';
/** A device in words, from what it said about itself. What cannot be read is called unknown, never guessed. */
export function deviceName(agent) {
  if (!agent) return 'Unknown device';
  const system = first(SYSTEM, agent);
  if (/^Dalvik\//.test(agent)) return 'FEMME app on Android';
  const browser = first(BROWSER, agent);
  return browser && system ? `${browser} on ${system}` : browser || system || 'Unknown device';
}
export const isPhone = (agent) => /iPhone|Android.*Mobile|^Dalvik/.test(agent ?? '');

/** The server's names, in words. `true` marks what she may want to look at twice. */
const EVENTS = {
  signed_in: ['Signed in'], logout: ['Signed out'], session_revoked: ['A device was signed out'], other_sessions_revoked: ['Every other device was signed out'], all_sessions_revoked: ['Every device was signed out'],
  password_reset_completed: ['Password changed', true], mfa_enabled: ['Second step switched on'], mfa_disabled: ['Second step switched off', true], mfa_recovery_code_used: ['A spare code was used', true], mfa_recovery_codes_regenerated: ['New spare codes made', true],
  account_lockdown: ['Account locked', true], account_deactivated: ['Account paused', true], account_reactivated: ['Account opened again', true],
  support_sessions_revoked: ['FEMME support signed out your devices', true], support_account_suspended: ['FEMME support closed the account for a while', true], support_account_reactivated: ['FEMME support opened the account again', true],
};
export const eventOf = (e) => { const [name, mark] = EVENTS[e.event] ?? ['Something changed in your account', true]; return { id: e.id, name, mark: !!mark, at: e.occurredAt, where: e.byYou && e.device ? deviceName(e.device) : '' }; };

/** Six digits as she types them, whatever else is pasted along. */
export const digits = (text) => text.replace(/\D/g, '').slice(0, 6);
export const spareLooksRight = (text) => { const n = text.replace(/[^a-z0-9]/gi, '').length; return n === 10; };
/** The key in groups of four, so that it can be typed from the screen. */
export const grouped = (secret) => secret.replace(/(.{4})(?=.)/g, '$1 ');
export const spareFile = (codes, day) => ['FEMME spare codes', `Made on ${day}. Each one works once.`, 'Keep them somewhere only you can reach.', '', ...codes, ''].join('\r\n');

/** The server asks again for a second step after ten minutes. Until then she is not asked twice. */
let until = 0;
export const proven = (now = Date.now()) => now < until;
export const provedUntil = (iso) => { until = iso ? new Date(iso).getTime() - 15_000 : 0; };
