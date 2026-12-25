// How she wants FEMME: the buttons, the order, how it talks, and what it may learn from her use. Nothing here is about her health.
import { say } from './calendar.js';
import { dayOf } from './doctor.js';

/** The places in FEMME that can be put in order. `today` is where she already is, so it is not in the list. */
export const PLACES = { cycle: 'Calendar', conditions: 'Conditions', pregnancy: 'Pregnancy', labs: 'Lab results', documents: 'Documents', timeline: 'Timeline', insights: 'Insights', ai: 'FEMME AI', wellness: 'Everyday life' };
/** The order she sees: hers or the starting one, then what she put under "More". Pregnancy only while it fits. */
export function orderOf(layout, pregnant) {
  const fits = (k) => PLACES[k] && (k !== 'pregnancy' || pregnant), near = (layout?.sections ?? Object.keys(PLACES)).filter(fits);
  return { near, more: Object.keys(PLACES).filter((k) => fits(k) && !near.includes(k)) };
}
export const moved = (list, i, by) => { const j = i + by; if (j < 0 || j >= list.length) return list; const out = [...list]; [out[i], out[j]] = [out[j], out[i]]; return out; };
/** What is saved: Today always leads, and a place this stage hides keeps its own spot. */
export const layoutFor = (near, layout) => { const kept = (layout?.sections ?? []).includes('pregnancy') && !near.includes('pregnancy') ? ['pregnancy'] : []; return ['today', ...near, ...kept]; };

export const MOST_BUTTONS = 6;
export const BUTTONS = ['log-symptom', 'log-period', 'log-pain', 'log-medication', 'log-mood', 'log-sleep', 'log-water', 'log-food', 'log-measurement', 'ask-ai', 'speak-to-ai', 'upload-document', 'add-lab'];
export const flipped = (list, key) => (list.includes(key) ? (list.length > 1 ? list.filter((k) => k !== key) : list) : list.length < MOST_BUTTONS ? [...list, key] : list);

export const TALK = [['explanationDetail', 'Explanations', [['BRIEF', 'Short'], ['DETAILED', 'In detail']]], ['interactionMode', 'FEMME AI', [['TEXT', 'I like to type'], ['VOICE', 'I like to speak']]]];
export const TOPICS = [['cycle', 'My cycle'], ['conditions', 'My conditions'], ['pregnancy', 'Pregnancy'], ['labs', 'Lab results'], ['wellness', 'Everyday life']];

/** A suggestion or a change, in words; `name` gives a button its name. */
export function valueWords(key, value, name) {
  if (value === null || value === undefined) return '';
  if (key === 'quickActions') return value.map(name).join(', ');
  if (key === 'dashboard.layout') return value.filter((k) => PLACES[k]).map((k) => PLACES[k]).join(', ');
  if (key === 'content.emphasis') return value.length ? value.map((k) => TOPICS.find(([t]) => t === k)?.[1] ?? k).join(', ') : 'Nothing in particular';
  return { AUTO: 'By itself', SUGGEST: 'Ask first' }[value] ?? '';
}
const TITLE = { 'dashboard.layout': 'The order of your places', quickActions: 'Your buttons', 'content.emphasis': 'What FEMME AI puts first', 'adaptation.mode': 'Changing Today without asking' };
export const titleOf = (x) => TITLE[x.key] ?? x.title;
/** Only what this screen holds; what FEMME points out has its own page. */
export const mine = (list) => list.filter((x) => TITLE[x.key]);
/** Suggestions that change something she can see. */
export const worth = (list) => list.filter((x) => ['dashboard.layout', 'quickActions'].includes(x.key));
const DID = { SET: 'You changed this', CLEARED: 'You cleared this', SUGGESTED: 'FEMME suggested this', ACCEPTED: 'You said yes', REJECTED: 'You said no', RESET: 'Back to the start', REVERTED: 'You undid this', AUTO_APPLIED: 'FEMME changed this for you' };
export const didWords = (c) => `${DID[c.kind] ?? 'Changed'}, ${say.date(dayOf(c.at))}`;
/** The newest change of each kind of setting that can still be taken back. */
export const undoable = (log) => { const seen = new Set(); return new Set(log.filter((c) => { if (seen.has(c.key)) return false; seen.add(c.key); return ['SET', 'ACCEPTED', 'AUTO_APPLIED', 'CLEARED'].includes(c.kind); }).map((c) => c.id)); };
export const learning = (c) => (!c.consent ? 'FEMME does not count how you use it.' : c.paused ? 'Paused. Nothing is counted until you start it again.' : c.daysHeld ? `FEMME has counted ${c.daysHeld === 1 ? '1 day' : `${c.daysHeld} days`}. It suggests something after 7.` : 'FEMME has just started counting. It suggests something after 7 days.');

/** Counts what she opens, a few at a time. The server refuses it without her yes, and then nothing more is sent. */
export function counter(send, wait = 5000) {
  let waiting = [], timer = 0, off = false;
  const flush = async () => { clearTimeout(timer); timer = 0; const events = waiting.splice(0, 20); if (!events.length || off) return; try { const got = await send(events); if (got && !got.collecting) { off = true; waiting = []; } } catch { /* a count that is lost is not worth a word */ } };
  return { add(kind, key) { if (off) return; waiting.push({ kind, key }); if (!timer) timer = setTimeout(flush, wait); }, flush, again() { off = false; } };
}
