// Help and learn: which articles there are, which fit her, and the answers about FEMME itself. No clinical text is written here; every article comes from the server.
export const TOPICS = [
  ['rest', 'Breathe and rest', 'M3 9h10a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7a2 2 0 1 1-2 2'],
  ['sleep', 'Sleep', 'M19 14.500A8 8 0 0 1 9.500 5 8 8 0 1 0 19 14.500z'],
  ['mind', 'Mood and worry', 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17M8.500 14c1 1.500 2 2 3.500 2s2.500-.500 3.500-2M9 9.500v.500M15 9.500v.500'],
  ['food', 'Eating and drinking', 'M4 11h16a8 8 0 0 1-16 0M9 7c0-1.500 1-1.500 1-3M14 7c0-1.500 1-1.500 1-3'],
  ['move', 'Moving', 'M13.500 4a1.500 1.500 0 1 0 3 0 1.500 1.500 0 0 0-3 0M7 10l4-2.500 3 2-2.500 4 3.500 3-1 4.500M11.500 13.500L9 17l-4 .500M14 9.500l2 2h3'],
  ['pcos', 'PCOS', 'M12 3.500c4 5 6 7.500 6 10.500a6 6 0 0 1-12 0c0-3 2-5.500 6-10.500z'],
  ['pregnancy', 'Pregnancy', 'M12 20.500C6 16 3.500 13 3.500 9.500a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11z'],
  ['after', 'After birth', 'M9.500 3h5v3l2 3v10.500a1.500 1.500 0 0 1-1.500 1.500H9a1.500 1.500 0 0 1-1.500-1.500V9l2-3zM7.500 13h9'],
  ['change', 'The changing years', 'M12 21c4 0 6.500-2.500 6.500-6 0-5-4.500-6-5-12-3 2-3.500 5-3 7-1.500 0-2-1-2.500-2-1.500 2-2.500 4-2.500 7 0 3.500 2.500 6 6.500 6z'],
  ['more', 'More to read', 'M12 6c-2-1.500-5-2-8-1.500V18c3-.500 6 0 8 1.500 2-1.500 5-2 8-1.500V4.500C17 4 14 4.500 12 6zM12 6v13.500'],
];
const START = [[/^wellness-(breathing|meditation|relaxation)-/, 'rest'], [/^wellness-sleep-/, 'sleep'], [/^wellness-mental-/, 'mind'], [/^wellness-(nutrition-|everyday-hydration)/, 'food'], [/^wellness-(movement-|everyday-)/, 'move']];
const FIELD = { pcos: 'pcos', pregnancy: 'pregnancy', postpartum: 'after', 'perimenopause-menopause': 'change', pmdd: 'mind' };
/** The words FEMME shows with an urgent sign, the help listings and the pictures of the pregnancy home are no articles. */
const NOT = /^(safety-|help-|pregnancy-home-week-)/;
export const weekOf = (key) => Number(/^pregnancy-week-(\d+)$/.exec(key)?.[1] ?? 0);
export const topicOf = (a) => (NOT.test(a.key) ? null : START.find(([r]) => r.test(a.key))?.[1] ?? FIELD[a.healthDomain] ?? 'more');
/** The shelves that have something on them, hers first. */
export function shelvesOf(list, { stage, codes = [] }) {
  const by = new Map(TOPICS.map(([k]) => [k, []]));
  for (const a of list) { const t = topicOf(a); if (t) by.get(t).push(a); }
  const mine = [stage === 'PREGNANT' && 'pregnancy', stage === 'POSTPARTUM' && 'after', ['PERIMENOPAUSE', 'MENOPAUSE'].includes(stage) && 'change', codes.includes('PCOS') && 'pcos'].filter(Boolean);
  return TOPICS.map(([key, name, d]) => ({ key, name, d, list: by.get(key), mine: mine.includes(key) })).filter((s) => s.list.length).sort((a, b) => b.mine - a.mine);
}

const DAILY = ['breathing-slow', 'sleep-routine', 'everyday-routine', 'mental-journal', 'relaxation-grounding', 'everyday-hydration', 'meditation-mindful-minute', 'mental-stress-check', 'sleep-evening', 'relaxation-warmth'].map((k) => `wellness-${k}`);
/** Three to start with, each with the reason in plain words. Only from what she recorded herself; never a guess about her health. */
export function forHer(list, { stage, weeks, codes = [], cycleDay, today }) {
  const has = new Map(list.map((a) => [a.key, a])), out = [], put = (key, why) => { if (has.has(key) && !out.some((x) => x.key === key) && out.length < 3) out.push({ ...has.get(key), why }); };
  if (stage === 'PREGNANT') { if (weeks) put(`pregnancy-week-${String(weeks).padStart(2, '0')}`, `You are in week ${weeks}`); put('pregnancy-topic-faq-tiredness-sleep', 'Because you are pregnant'); put('wellness-pregnancy-movement-general', 'Because you are pregnant'); }
  if (stage === 'POSTPARTUM') { put('wellness-postpartum-rest-and-mood', 'Because you had a baby'); put('wellness-postpartum-gentle-movement', 'Because you had a baby'); }
  if (['PERIMENOPAUSE', 'MENOPAUSE'].includes(stage)) { put('wellness-perimenopause-hot-flushes', 'For the changing years'); put('wellness-perimenopause-movement-and-bones', 'For the changing years'); }
  if (!['PREGNANT', 'POSTPARTUM', 'MENOPAUSE'].includes(stage) && cycleDay > 0 && cycleDay <= 12) put(`wellness-nutrition-phase-${cycleDay <= 5 ? 'menstrual' : 'follicular'}`, `You are on day ${cycleDay} of your cycle`);
  if (codes.includes('PCOS')) put('wellness-pcos-eating', 'PCOS is on your list');
  if (codes.includes('PMDD')) put('wellness-mental-mood-and-cycle', 'PMDD is on your list');
  const from = Math.floor(Date.parse(`${today}T00:00:00Z`) / 864e5);
  for (let i = 0; i < DAILY.length; i += 1) put(DAILY[(from + i) % DAILY.length], 'For any day');
  return out;
}

/** A text in its parts, every word kept: what it says, when to get help, and what kind of text it is. */
export function partsOf(body) {
  const all = body.split(/(?<=[.!?])\s+|\n+/).map((t) => t.trim()).filter(Boolean), end = all.findIndex((t) => /^This is (general|demonstration)/.test(t)), text = end < 0 ? all : all.slice(0, end), notes = end < 0 ? [] : all.slice(end);
  const at = text.findIndex((t) => /^(Speak to your|Contact your|Stop )/.test(t)), say = at < 0 ? text : text.slice(0, at), care = at < 0 ? [] : text.slice(at);
  const lines = body.includes('\n'), join = [];
  if (lines) join.push(...say); else for (let i = 0; i < say.length; i += 2) join.push(say.slice(i, i + 2).join(' '));
  return { text: join, care: care.join(' '), notes: notes.join(' ') };
}

/** Questions about FEMME. `go` is the button under an answer. */
export const ASKED = [
  ['How do I add my period?', 'Tap Log at the bottom, then Period. Or open the Calendar and tap “Period days” to mark several days at once.', ['calendar', 'Open the Calendar']],
  ['How does FEMME estimate my next period?', 'From the start dates you record. With one or two dates it is a wide guess; it gets closer as you add more. It is never certain, and it is not birth control.', ['privacy', 'See this permission']],
  ['Why does Today look different from someone else’s?', 'It follows your stage of life, your conditions and the choices you make. You can change the buttons and the order.', ['personal', 'Make FEMME yours']],
  ['Can FEMME tell me what I have?', 'No. FEMME keeps your records and shows what they contain. It does not diagnose, and it never tells you to start or stop a medicine. That is for your doctor.', ['doctor', 'Make a summary for my doctor']],
  ['What does “seen together” mean?', 'Two things you recorded often came around the same time. It does not mean that one causes the other.', ['insights', 'Open Insights']],
  ['How do I add a blood test or a report?', 'Open Documents and choose a photo or a PDF. FEMME can read the numbers if you allow it. Nothing counts until you check it.', ['docs', 'Open Documents']],
  ['What can FEMME AI do?', 'It answers questions about your own records and explains words in plain language. You choose what it may read. If it can’t answer right now, it shows the records instead.', ['ai', 'Open FEMME AI']],
  ['Who can see my records?', 'Only you, unless you choose to share something.', ['privacy', 'Open Privacy']],
  ['How do I stop the reminders?', 'Pause them for a day or a week, or switch each one off.', ['reminders', 'Open Reminders']],
  ['The words are too small', 'Choose a bigger size in Settings.', ['settings', 'Open Settings']],
  ['How do I take my records with me, or leave?', 'You can make a file with everything. You can also delete your account; you then have 7 days to change your mind.', ['data', 'Open Your data']],
];
const flat = (t) => t.toLowerCase().replace(/[’']/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Every word she types has to be there. Only names are searched, on this device; nothing she types is sent. */
export function found(list, text) {
  const words = flat(text).split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const fits = (t) => { const s = flat(t); return words.every((w) => s.includes(w)); }, shelf = (a) => TOPICS.find(([k]) => k === topicOf(a))?.[1];
  return { reads: list.filter((a) => topicOf(a) && fits(`${a.title} ${shelf(a)}`)).sort((a, b) => fits(b.title) - fits(a.title)).slice(0, 12), asked: ASKED.filter(([q, a]) => fits(`${q} ${a}`)).slice(0, 5) };
}
