// What she has allowed, in plain words. The server decides what each permission does; this only names it.
import { dayYear } from './doctor.js';

/** Each permission: its short name, what it lets FEMME do, and what it needs to have any effect. */
export const PERMITS = {
  CYCLE_PREDICTION: ['Estimate my next period', 'Your next period and fertile days, from the periods you record.'],
  CYCLE_INSIGHTS: ['Notice patterns in my cycle', 'Such as cycles that are often shorter, or spotting that comes back.'],
  CROSS_CONDITION_INTELLIGENCE: ['Look for links in my health', 'Such as headaches that come around your period. A link is never a cause.'],
  LIFESTYLE_INSIGHTS: ['Include sleep, water, stress and moving', 'So that a link can also be about your days.', 'CROSS_CONDITION_INTELLIGENCE'],
  DOCUMENT_REVIEW: ['Read values from my reports', 'FEMME reads the numbers. Nothing counts until you check it.'],
  CONDITION_MENTIONS: ['Ask about conditions in my reports', 'If a report names one, FEMME asks whether to add it.'],
  AI_HEALTH_ASSISTANCE: ['Let FEMME AI use my records', 'To answer your questions about your own health.'],
  AI_CATEGORY_ACCESS: ['Use the kinds of records I choose', 'You pick the kinds in FEMME AI.', 'AI_HEALTH_ASSISTANCE'],
  AI_MEMORY_RETENTION: ['Remember what I ask it to', 'Such as how you like answers. Never symptoms, medicines or results.', 'AI_HEALTH_ASSISTANCE'],
  AI_VOICE_INPUT: ['Turn my voice into text', 'The recording is deleted as soon as it is text.', 'AI_HEALTH_ASSISTANCE'],
  BEHAVIOURAL_SIGNALS: ['Keep daily totals from my phone', 'Such as screen time. Only the ones you switch on.'],
  PERSONALISATION: ['Count what I open', 'To suggest shortcuts. Never what you write.'],
};
export const GROUPS = [
  ['What FEMME may work out', ['CYCLE_PREDICTION', 'CYCLE_INSIGHTS', 'CROSS_CONDITION_INTELLIGENCE', 'LIFESTYLE_INSIGHTS']],
  ['Your reports', ['DOCUMENT_REVIEW', 'CONDITION_MENTIONS']],
  ['FEMME AI', ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS', 'AI_MEMORY_RETENTION', 'AI_VOICE_INPUT']],
  ['Your phone and how you use FEMME', ['BEHAVIOURAL_SIGNALS', 'PERSONALISATION']],
];
/** Under these FEMME keeps something it worked out, which she can have deleted once she has said no. */
export const KEEPS = ['CYCLE_PREDICTION', 'CYCLE_INSIGHTS', 'CROSS_CONDITION_INTELLIGENCE'];
/** Nothing in FEMME uses these yet, so they are only shown if she once said yes and may want to take it back. */
export const UNUSED = { ANALYTICS: 'Statistics about how FEMME is used', RESEARCH: 'Research' };

export const isOn = (p) => !!p?.decision.authorised;
export function readCentre(centre) {
  const by = Object.fromEntries((centre?.purposes ?? []).map((p) => [p.key, p]));
  const groups = GROUPS.map(([name, keys]) => ({ name, items: keys.filter((k) => by[k] && (by[k].policy || isOn(by[k]))).map((k) => { const [title, about, needs] = PERMITS[k]; return { key: k, title, about, on: isOn(by[k]), waits: needs && isOn(by[k]) && !isOn(by[needs]) ? PERMITS[needs][0] : '', again: by[k].decision.state === 'RECONSENT_REQUIRED', p: by[k] }; }) })).filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  return { groups, all, on: all.filter((x) => x.on).length, extra: Object.entries(UNUSED).filter(([k]) => isOn(by[k])).map(([k, title]) => ({ key: k, title, about: 'Nothing in FEMME uses this yet.', on: true, p: by[k] })) };
}
/** Every yes and no she gave, newest first. */
export function pastOf(centre) {
  const out = [];
  for (const p of centre?.purposes ?? []) { const name = PERMITS[p.key]?.[0] ?? UNUSED[p.key]; if (!name) continue; for (const h of p.history) { if (h.grantedAt) out.push({ id: `${h.id}y`, at: h.grantedAt, name, yes: true }); if (h.withdrawnAt) out.push({ id: `${h.id}n`, at: h.withdrawnAt, name, yes: false }); } }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
export const saidWords = (x) => `${x.yes ? 'You said yes' : 'You took it back'}, ${dayYear(x.at)}`;
/** What stays after a no: the server's own words where they are true for her, in the app's voice. */
export const AFTER = {
  CYCLE_PREDICTION: 'No new estimates are made. Earlier ones stay until you delete them.',
  CYCLE_INSIGHTS: 'FEMME stops looking. What it found stays until you delete it.',
  CROSS_CONDITION_INTELLIGENCE: 'FEMME stops looking. Links it found stay until you delete them.',
  LIFESTYLE_INSIGHTS: 'Your sleep, water, stress and moving are no longer read. Links found earlier stay until they are worked out again.',
  DOCUMENT_REVIEW: 'No more reports are read. Values already read stay for you to check.',
  CONDITION_MENTIONS: 'Conditions you added stay. Open questions are no longer shown.',
  AI_HEALTH_ASSISTANCE: 'FEMME AI stops reading your records at once. Your chats and records stay.',
  AI_CATEGORY_ACCESS: 'FEMME AI may use none of your records. Your choice of kinds is kept.',
  AI_MEMORY_RETENTION: 'What it remembers is no longer used. You can still see and delete it in FEMME AI.',
  AI_VOICE_INPUT: 'Voice stops at once. Text you already saved stays.',
  BEHAVIOURAL_SIGNALS: 'Nothing more is kept from your phone.',
  PERSONALISATION: 'Counting stops at once. Choices you made yourself stay.',
};
