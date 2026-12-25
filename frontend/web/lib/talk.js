// The thinking behind FEMME AI's screens. Pure: no calls. What her records say is put in plain words here; nothing is added, judged or left out silently.
import { say } from './calendar.js';

const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t), low = (t) => t.toLowerCase().replaceAll('_', ' ');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A day, a month or a year, as she would say it. */
export const dayWords = (d, today = '') => (DAY.test(d) ? `${say.date(d)}${today && d.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}` : /^\d{4}-\d{2}$/.test(d) ? say.monthYear(`${d}-01`) : d);
export const timeWords = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`; };
const list = (all) => (all.length < 2 ? all[0] ?? '' : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
/** The records speak about her; the screen speaks to her. */
export const toYou = (t) => t.replace(/\bshe recorded it\b/g, 'you recorded it').replace(/\bshe confirmed\b/gi, 'you confirmed').replace(/\bshe set\b/g, 'you set').replace(/\bshe (chose|added|recorded|switched|logged|placed|did|writes|takes|is|has)\b/g, (_, v) => `you ${{ is: 'are', has: 'have', writes: 'write', takes: 'take' }[v] ?? v}`).replace(/\bherself\b/g, 'yourself').replace(/\bHer\b/g, 'Your').replace(/\bher\b/g, 'your').replace(/\bShe\b/g, 'You').replace(/\bshe\b/g, 'you');

const round = (n) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
/** A number in the unit she knows: weight in kilograms, HbA1c as a percentage. */
export function unitOf(value, unit, name = '') {
  if (unit === 'g' && /weight/i.test(name)) return `${round(value / 1000)} kg`;
  if (unit === '1') return `${round(value * 100)}%`;
  if (unit === 'Cel') return `${value} °C`;
  return `${round(value)} ${unit.replace(/'/g, '').replace(/^uIU/i, 'µIU').replace(/\/ml$/, '/mL')}`.trim();
}
const RELATIVE = { mother: 'your mother', father: 'your father', sister: 'your sister', brother: 'your brother', aunt: 'an aunt', uncle: 'an uncle', cousin: 'a cousin', daughter: 'your daughter', son: 'your son' };
const FINDINGS = { 'next-period': 'Your next period', 'ovulation-estimate': 'Your ovulation' };

const SPAN = '\\([^)]*\\)', days = (n) => (Number(n) === 1 ? '1 day' : `${Number(n)} days`), NOTE = { rank: 1, when: '' };
/** The counts FEMME keeps of her everyday log and her pregnancy tools: [what the line starts with, what she reads]. */
const COUNTS = [
  [/^Days she recorded (.+?), \S+ to \S+ \((\d+) days\): (\d+) days?, .*?The \d+ days before \([^)]*\): (\d+) days?\.(?: The entries that gave a length averaged ([\d.]+) hours)?/, ([, what, over, n, before, hours]) => ({ title: `${cap(what)} recorded on ${days(n)}`, more: `In the last ${over} days.${hours ? ` About ${hours} hours a night.` : ''} It was ${days(before)} in the ${over} before.`, at: 'everyday' })],
  [/^Physical activity she logged, \S+ to \S+ \((\d+) days\): on (\d+) days?, .*?(?:, (\d+) minutes)?.*?The \d+ days before \([^)]*\): on (\d+) days?/, ([, over, n, , before]) => ({ title: `Active on ${days(n)}`, more: `In the last ${over} days. It was ${days(before)} in the ${over} before.`, at: 'everyday' })],
  [new RegExp(`^Physical activity she logged ${SPAN}: (\\d+) entr(?:y|ies) on \\d+ days?(?:, (\\d+) minutes in all)?(?:; effort she gave: ([^.]+))?`), ([, n, minutes, effort]) => ({ title: `Your latest ${n === '1' ? 'activity' : `${n} activities`}`, more: [minutes && `${minutes} minutes in all`, effort].filter(Boolean).map(cap).join('. '), at: 'everyday' })],
  [new RegExp(`^Sleep she logged ${SPAN}: (\\d+) entr(?:y|ies)\\..*?averaging ([\\d.]+) hours(?: \\(shortest ([\\d.]+), longest ([\\d.]+)\\))?.*?(?:How she rated her sleep: ([^.]+))?\\. This`), ([, n, hours, least, most, rated]) => ({ title: `About ${hours} hours of sleep a night`, more: `Your latest ${n} ${n === '1' ? 'entry' : 'entries'}${least ? `, from ${least} to ${most} hours` : ''}.${rated ? ` You rated them ${rated}.` : ''}`, at: 'everyday' })],
  [new RegExp(`^Meals she logged ${SPAN}: .*?by meal: ([^.]+)`), ([, meals]) => ({ title: 'The meals you logged', more: cap(meals), at: 'everyday' })],
  [/^Drinks she logged/, () => null],
  [new RegExp(`^(\\w[\\w ]*?) check-ins she made ${SPAN}: (\\d+) check-ins?; (?:her ratings \\(1 to 5\\) averaged ([\\d.]+)|levels she chose: ([^.]+))`), ([, what, n, mean, levels]) => ({ title: mean ? `${cap(what)}: ${mean} out of 5 on average` : `${cap(what)}: ${levels}`, more: `Your own answers, ${n} ${n === '1' ? 'time' : 'times'}`, at: 'everyday' })],
  [/^Her usual lifestyle, as she described it: (.+?)\. This/, ([, what]) => ({ title: 'Your usual habits', more: cap(what), at: 'everyday' })],
  [/^Feeding log she kept\..*?Last (\d+) days[^:]*: (\d+) feeds?: (.+?)\. Latest feed: (\S+) at (\d\d:\d\d)/, ([, over, n, what, day, time], on) => ({ title: `${n} ${n === '1' ? 'feed' : 'feeds'} in the last ${over} days`, more: `${cap(what)}. The latest was on ${on(day)} at ${timeWords(time)}.`, at: 'home' })],
  [/^Pregnancy dating: week (\d+) day (\d+), trimester (\d), estimated due date (\S+)/, ([, w, d, third, due], on) => ({ title: `${w} weeks${Number(d) ? ` and ${days(d)}` : ''} pregnant`, more: `Trimester ${third}. Due around ${on(due)}, an estimate.`, at: 'home', rank: 0 })],
  [/^Baby movement counting she recorded: (\d+) sessions?; the latest .*?counted (\d+)/, ([, n, last]) => ({ title: `${n} movement ${n === '1' ? 'count' : 'counts'}`, more: `The latest counted ${last}. A count does not show how the baby is.`, at: 'home' })],
  [/^Hospital bag checklist: (\d+) of (\d+) lines ticked\.(?: Standard items not yet ticked: (.+?)\.?$)?/, ([, n, all, left]) => ({ title: `Hospital bag: ${n} of ${all} packed`, more: left ? `Still to pack: ${left.split('; ').map((x) => x[0].toLowerCase() + x.slice(1)).join(', ')}.` : '', at: 'home' })],
  [/^Changes in her body she recorded in this pregnancy: (\d+) notes?; by area: ([^;.]+)/, ([, n, areas]) => ({ title: `${n} ${n === '1' ? 'note' : 'notes'} on changes in your body`, more: cap(areas), at: 'home' })],
  [/^Milestones she recorded in this pregnancy: (\d+)/, ([, n]) => ({ title: `${n} pregnancy ${n === '1' ? 'milestone' : 'milestones'}`, more: '', at: 'home' })],
  [/^(Memory \(|Cycle position today: not given|The latest record)/, () => null],
];

/** One line of her records in plain words: what it is, more about it, when, and where in FEMME it lives. Null when it holds only FEMME's own counting. */
export function plain(line, today = '') {
  const text = line.replace(/^\d{4}(-\d{2}){0,2}: /, '').replace(/ \[linked to [^\]]*\]/g, '').replace(/ \[R\d+: [^\]]*\]/g, '').trim(), on = (d) => dayWords(d, today);
  let m;
  for (const [re, make] of COUNTS) if ((m = re.exec(text))) { const line = make(m, on); return line && { ...NOTE, ...line }; }
  if (/^(Her health timeline|Her .+ page \(switched|Parts of FEMME|The stage of life|Her own daily bleeding)/.test(text)) return null;
  if ((m = /^Series: '(.+?)' \((.*?)\), (\d+) values? from (\S+) to (\S+): first (-?[\d.]+), latest (-?[\d.]+)/.exec(text))) {
    const [, name, unit, n, from, to, first, latest] = m, cycle = name === 'Cycle length';
    if (cycle) return { rank: 1, title: `${Number(n)} cycles recorded`, more: `Since ${on(from)}`, when: '', at: 'calendar' };
    return { rank: 0, title: `${name}: ${unitOf(+latest, unit, name)}`, more: Number(n) > 1 && from !== to ? `It was ${unitOf(+first, unit, name)} on ${on(from)}` : '', when: to, at: /weight|pressure|heart|glucose|temperature|height/i.test(name) && !/fasting|hba1c/i.test(name) ? 'measures' : 'labs' };
  }
  if ((m = /^Cycle position today: cycle day (\d+) of the cycle that began (\S+?);/.exec(text))) return { rank: 0, title: `Today is day ${m[1]} of your cycle`, more: `It began on ${on(m[2])}. An estimate, not a guarantee.`, when: '', at: 'calendar' };
  if ((m = /^Finding (\S+) \/ (\S+) \(.*?\): (insufficient data|result)(?:;|$)(.*)$/.exec(text))) {
    const name = FINDINGS[m[2]]; if (!name || m[3] === 'result') return null;
    const why = /limits: (.*)$/.exec(m[4])?.[1] ?? '';
    return { rank: 2, title: `${name}: not enough to estimate`, more: toYou(why.split(' | ').filter((w) => !/^[A-Z_]+$/.test(w)).join(' ')), when: '', at: 'calendar' };
  }
  if (/^Finding /.test(text)) return null;
  if ((m = /^A goal she set on (\S+): (.+?)\. (.*)$/.exec(text))) return { rank: 2, title: `Your goal: ${m[2]}`, more: `You set it on ${on(m[1])}`, when: '', at: '' };
  if ((m = /^Where on her body she recorded acne, hair growth or hair loss: (.+?) \(number/.exec(text))) return { rank: 1, title: 'Skin and hair changes', more: `Where you marked them: ${m[1]}`, when: '', at: 'PCOS' };
  if ((m = /^([A-Z][a-z ]+): '(.+?)'(?: \((.*)\))?$/.exec(text))) {
    const [, kind, name, inner = ''] = m, bits = inner.split('; ').filter(Boolean), find = (re) => { for (const b of bits) { const f = re.exec(b); if (f) return f; } return null; };
    const from = find(/^from (\S+)$/)?.[1], to = find(/^(?:to|until) (\S+)$/)?.[1], day = find(/^on (\S+)$/)?.[1] ?? from ?? '', first = bits[0] ?? '';
    if (kind === 'Symptom') { const score = find(/^(\d+) 'score'$/)?.[1], how = bits.find((b) => /^(mild|moderate|severe|very.severe)$/.test(b)); return { rank: 0, title: name, more: [how && cap(low(how)), score && `pain ${score} out of 10`].filter(Boolean).join(', '), when: day, at: 'body' }; }
    if (kind === 'Migraine episode') return null; // the headache it marks is a line of its own
    if (kind === 'Condition') return { rank: 0, title: name, more: `${from ? `Since ${on(from)}. ` : ''}You recorded it`, when: '', at: 'conditions' };
    if (kind === 'Medication') return { rank: 0, title: name, more: from ? `Since ${on(from)}` : '', when: '', at: 'meds' };
    if (kind === 'Medication schedule') { const times = find(/^timesOfDay (\S+)$/)?.[1]; return times ? { rank: 1, title: `A medicine ${first === 'daily' ? 'every day' : low(first)}`, more: `At ${list(times.split(',').map(timeWords))}`, when: '', at: 'meds' } : null; }
    if (kind === 'Dose') return { rank: 1, title: `Dose ${low(first)}`, more: '', when: day, at: 'meds' };
    if (kind === 'Cycle') return { rank: 0, title: `Period${from && to ? `, ${to.slice(0, 7) === from.slice(0, 7) ? Number(from.slice(8)) : say.date(from)} to ${on(to)}` : from ? ` from ${on(from)}` : ''}`, more: /^(light|medium|heavy|spotting|very.heavy)$/.test(first) ? `${cap(low(first))} flow` : '', when: from ?? '', at: 'calendar' };
    if (kind === 'Reproductive observation') { const v = /^(-?[\d.]+) (\S+)$/.exec(first); return { rank: 2, title: `${name}: ${v ? unitOf(+v[1], v[2], name) : low(first)}`, more: '', when: day, at: 'signs' }; }
    if (kind === 'Reproductive history') { const age = find(/^menarcheAgeYears (\d+)$/)?.[1]; return { rank: 3, title: age ? `First period at ${age}` : name, more: '', when: '', at: 'history' }; }
    if (kind === 'Family history') { const age = find(/^onsetAgeYears (\d+)$/)?.[1]; return { rank: 3, title: `${name} in your family`, more: `${cap(RELATIVE[first] ?? `your ${low(first)}`)}${age ? `, from age ${age}` : ''}`, when: '', at: 'history' }; }
    if (kind === 'Goal') return { rank: 3, title: `Your goal: ${low(name)}`, more: '', when: '', at: '' };
    if (kind === 'Laboratory result') { const v = /^(-?[\d.]+) (\S+)$/.exec(first); return { rank: 1, title: `${name}: ${v ? unitOf(+v[1], v[2], '') : first}`, more: '', when: day, at: 'labs' }; }
    if (kind === 'Measurement') { const v = /^(-?[\d.]+) (\S+)$/.exec(first); return { rank: 0, title: `${name.replace(' systolic', ', top number').replace(' diastolic', ', bottom number')}: ${v ? unitOf(+v[1], v[2], name) : first}`, more: '', when: day, at: 'measures' }; }
    if (name === kind) return { rank: 1, title: kind, more: cap(low(first)), when: day, at: kind === 'Pregnancy' ? 'home' : '' };
    return { rank: 1, title: name, more: `${kind}${first && !/^(active|on|from|she)/.test(first) ? `. ${cap(low(first))}` : ''}`, when: day, at: '' };
  }
  if (/engineVersion|parameters |_/.test(text)) return null;
  return { rank: 2, title: toYou(text), more: '', when: '', at: '' };
}

const MARK = /\s*\[(R\d+): ([^\]]+)\]/g;
const INTRO = /^FEMME AI cannot write an answer right now/, SHEET = /^This is a sheet of what you have recorded/, DRAFT = /^Here is what I understood from what you wrote/;
const STANDING = /^FEMME AI helps you read your own records/;
/** Lines about how the answer was made. They stay one tap away, never in the middle of the answer. */
const ABOUT = /^(Only the first \d+ of|\d+ records? of |No .+ are recorded\.$|The urgent-symptom check|No topic was recognised|Your question|The question asks|The latest record of|Only (?:her|your) most recent|Reviewed content, last reviewed)/;
const CARE = /^(Please talk to a healthcare professional|Please ask the person who prescribed)/;

/** An answer as the server wrote it, taken apart: what she reads first, her records, and what is about the answer itself. */
export function readAnswer(content, today = '', shown = 0) {
  const parts = content.replace(/\n(?=Reviewed content, last reviewed)/g, '\n\n').split(/\n\n+/).map((p) => p.trim()).filter(Boolean), kind = parts.some((p) => INTRO.test(p)) ? 'records' : parts.some((p) => SHEET.test(p)) ? 'visit' : parts.some((p) => DRAFT.test(p)) ? 'draft' : 'words';
  const out = { kind, urgent: shown ? parts.slice(0, shown) : [], text: [], groups: [], about: [], care: [], sources: [], questions: [] };
  let group = null, asks = false; const seen = new Map();
  for (const part of parts.slice(out.urgent.length)) {
    if (STANDING.test(part) || INTRO.test(part) || SHEET.test(part)) continue;
    if (ABOUT.test(part) || /^The question named no topic/.test(part)) { out.about.push(toYou(part)); continue; }
    if (CARE.test(part)) { out.care.push(part); continue; }
    if (kind === 'words' || kind === 'draft') {
      const marks = [...part.matchAll(MARK)].map((m) => ({ token: m[1], from: m[2] }));
      for (const s of marks) if (!out.sources.some((x) => x.token === s.token)) out.sources.push(s);
      out.text.push({ text: toYou(part.replace(MARK, '')), marks: marks.map((s) => s.token) });
      continue;
    }
    if (/^Questions you may want to ask:?$/.test(part)) { asks = true; continue; }
    if (/^(Your|Patterns) .+:$/.test(part)) { group = { title: part.slice(0, -1), lines: [] }; out.groups.push(group); asks = false; continue; }
    if (asks && /\?$/.test(part)) { out.questions.push(part); continue; }
    if (/\[R\d+: [^\]]+\]$/.test(part)) {
      const line = plain(part, today); if (!line) continue;
      if (!group) { group = { title: '', lines: [] }; out.groups.push(group); }
      const key = `${group.title}|${line.title}|${line.more}`, had = seen.get(key);
      if (had) { if (line.when) had.days.push(line.when); continue; }
      const kept = { ...line, days: line.when ? [line.when] : [] };
      seen.set(key, kept); group.lines.push(kept); continue;
    }
    if (/^This is an observation from your records/.test(part)) { out.about.push(part); continue; }
    out.text.push({ text: part, marks: [] });
  }
  // the server puts what she asked about first; goals and "not enough to estimate" never lead
  for (const g of out.groups) g.lines = [...g.lines.filter((l) => l.rank < 2), ...g.lines.filter((l) => l.rank > 1)];
  out.groups = out.groups.filter((g) => g.lines.length);
  return out;
}
/** "21, 19 and 17 December" for a line that was recorded on several days. */
export function daysSaid(days, today) {
  if (!days.length) return '';
  const all = [...new Set(days)], top = all.slice(0, 3), same = top.every((d) => d.slice(0, 7) === top[0].slice(0, 7));
  const said = same && top.length > 1 ? `${list(top.map((d) => String(Number(d.slice(8)))))} ${dayWords(top[0], today).replace(/^\d+ /, '')}` : list(top.map((d) => dayWords(d, today)));
  return all.length > 3 ? `${said}, and ${all.length - 3} more` : said;
}

const ASKED = [
  [/migraine|headache/i, ['insights', 'See when your headaches come']],
  [/\b(pattern|link|connect|trigger)/i, ['insights', 'Open Insights']],
  [/report|result|lab|hba1c|tsh|thyroid|cholesterol|glucose|ferritin|vitamin/i, ['labs', 'See your results over time']],
  [/period|cycle|ovulat|fertile/i, ['calendar', 'Open your calendar']],
  [/medicine|medication|tablet|dose|metformin/i, ['meds', 'Open your medicines']],
  [/weight|pressure|heart rate/i, ['measures', 'Open your readings']],
  [/pcos/i, ['PCOS', 'Open your PCOS space']],
  [/pregnan|baby|trimester/i, ['home', 'Open your pregnancy']],
  [/sleep|slept|water|food|\beat|drink|drunk|activ|exercis|mood|stress/i, ['everyday', 'Open your everyday log']],
  [/history|timeline|everything/i, ['timeline', 'See your whole timeline']],
];
/** Where in FEMME the rest of the answer is, from the words of her question. At most two. */
export const leadsFor = (question) => ASKED.filter(([re]) => re.test(question)).map(([, to]) => to).slice(0, 2);

const STARTERS = {
  migraine: 'When do my headaches come?', pcos: 'Summarise my PCOS history', thyroid: 'What was my last TSH?', results: 'Explain my last blood results', visit: 'What should I tell my gynaecologist?', period: 'When was my last period?',
  medicines: 'Which medicines am I taking?', pregnancy: 'What have I recorded in this pregnancy?', weight: 'How has my weight changed?', changed: 'What changed in the last three months?', sleep: 'How did I sleep last month?', endometriosis: 'When did I have pelvic pain?', flushes: 'What have I recorded about my symptoms?',
};
/** Four questions that fit her: what she lives with first, then her stage of life. */
export function startersFor({ stage = '', conditions = [] }) {
  const names = conditions.join(' ').toLowerCase(), pick = [];
  for (const [re, k] of [[/migraine/, 'migraine'], [/pcos|polycystic/, 'pcos'], [/thyroid/, 'thyroid'], [/endometriosis|adenomyosis/, 'endometriosis']]) if (re.test(names)) pick.push(k);
  pick.push(...(stage === 'PREGNANT' ? ['pregnancy', 'weight', 'medicines'] : /MENOPAUSE/.test(stage) ? ['flushes', 'sleep', 'medicines'] : /POSTPARTUM|MOTHERHOOD/.test(stage) ? ['sleep', 'medicines', 'changed'] : ['period', 'changed', 'results']));
  return [...new Set([...pick.slice(0, 3), 'visit'])].map((k) => STARTERS[k]);
}

// ---- something she told FEMME to write down
const HIDE = /^(medicationId|pregnancyId|existingVersion|existingRevision|symptomId|stated)$/;
const DAYS = { 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday', 7: 'Sunday' };
export function valueWords(f, today) {
  const v = f.value;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return cap(v.map(low).join(', '));
  if (typeof v === 'number') return f.name === 'durationMinutes' ? `${Math.floor(v / 60)} h${v % 60 ? ` ${v % 60} min` : ''}` : f.name === 'painScore' ? `${v} out of 10` : String(v);
  if (f.name === 'weekdays') return list(v.split(',').map((d) => DAYS[d] ?? d));
  if (DAY.test(v)) return v === today ? `Today, ${say.date(v)}` : dayWords(v, today);
  if (/^\d{2}:\d{2}$/.test(v)) return timeWords(v);
  return /^[A-Z][A-Z_]+$/.test(v) ? cap(low(v)) : cap(v);
}
const LABEL = { durationMinutes: 'Slept', painScore: 'Pain' };
export const draftRows = (draft, today) => draft.fields.filter((f) => !HIDE.test(f.name)).map((f) => ({ name: f.name, label: LABEL[f.name] ?? f.label, value: valueWords(f, today), words: f.words }));

const CHOICES = {
  severity: ['MILD', 'MODERATE', 'SEVERE', 'VERY_SEVERE'], intensity: ['SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY'], bleedingIntensity: ['SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY'], quality: ['POOR', 'FAIR', 'GOOD'], stressLevel: ['LOW', 'MODERATE', 'HIGH'],
  status: ['TAKEN', 'SKIPPED', 'MISSED'], mealType: ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK', 'OTHER'], frequency: ['DAILY', 'WEEKLY'], dailyImpact: ['NONE', 'SOME', 'A_LOT', 'STOPPED_ME'],
};
/** How a field is changed. Those not named here are left as they are: she can tell FEMME again, or discard it. */
export function editorOf(f) {
  if (HIDE.test(f.name) || /^medicationName$/.test(f.name) || Array.isArray(f.value)) return null;
  if (CHOICES[f.name]) return { type: 'pick', of: CHOICES[f.name].map((v) => [v, cap(low(v))]) };
  if (typeof f.value === 'boolean') return { type: 'pick', of: [[true, 'Yes'], [false, 'No']] };
  if (typeof f.value === 'number') return { type: 'number' };
  if (DAY.test(f.value)) return { type: 'date' };
  if (/^\d{2}:\d{2}$/.test(f.value)) return { type: 'time' };
  return /^[A-Z][A-Z_]+$/.test(f.value) ? null : { type: 'text' };
}
/** Short answers she can tap instead of typing, for the one thing FEMME asks. */
export function quickFor(question) {
  if (!question) return [];
  const skip = /say skip/i.test(question) ? ['Skip'] : [];
  if (/^How strong was it/.test(question)) return ['Mild', 'Moderate', 'Severe', 'Very severe', ...skip];
  if (/^How heavy was it/.test(question)) return ['Spotting', 'Light', 'Medium', 'Heavy', ...skip];
  if (/^How would you rate it/.test(question)) return ['1', '2', '3', '4', '5'];
  if (/^Did it help/.test(question)) return ['It helped', 'Helped a little', 'Did not help', 'Not sure', ...skip];
  if (/^Which meal/.test(question)) return ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
  if (/You can say (?:a day, such as )?today or yesterday|such as (?:today|yesterday)/.test(question)) return ['Today', 'Yesterday', ...skip];
  return skip;
}

// ---- her chats and what is kept
export const KEEP = [['SESSION_ONLY', 'One day'], ['DAYS_30', '30 days'], ['DAYS_90', '90 days'], ['UNTIL_DELETED', 'Until I delete them']];
export const shorter = (from, to) => KEEP.findIndex(([k]) => k === to) < KEEP.findIndex(([k]) => k === from);
/** Today, yesterday, a day this week, or a date. */
export function whenSaid(iso, now = new Date()) {
  const d = new Date(iso), start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((start(now) - start(d)) / 864e5);
  if (n <= 0) return `Today, ${timeWords(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`)}`;
  if (n === 1) return 'Yesterday';
  return new Intl.DateTimeFormat('en-GB', n < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }).format(d);
}
export const nameOf = (question) => { const t = question.replace(/\s+/g, ' ').trim(); return t.length > 70 ? `${t.slice(0, 68).trimEnd()}…` : t; };

// ---- her voice
export const AGAIN = { NOTHING_HEARD: 'FEMME didn’t hear any words. Hold the phone a little closer and try again.', LOW_CONFIDENCE: 'FEMME wasn’t sure what it heard. Try again, a little slower.', NOT_A_SUPPORTED_LANGUAGE: 'FEMME can’t read this language yet. English, Hindi, Telugu and Kannada work.' };
/** The transcript in pieces, with the numbers, doses and dates she should look at twice picked out. */
export function markHeard(text, review) {
  const marks = [...review].map((r) => r.text).filter((t) => text.includes(t)).sort((a, b) => b.length - a.length), out = [];
  let rest = text;
  while (rest) {
    const hit = marks.map((t) => [rest.indexOf(t), t]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0] || b[1].length - a[1].length)[0];
    if (!hit) { out.push({ text: rest, look: false }); break; }
    if (hit[0]) out.push({ text: rest.slice(0, hit[0]), look: false });
    out.push({ text: hit[1], look: true }); rest = rest.slice(hit[0] + hit[1].length);
  }
  return out;
}

const LEFT = /^(\d+) records? of .* did not fit and w(?:ere|as) left out\.$/;
/** Several lines of "did not fit" become one sum she can read. */
export function gathered(about) {
  const left = about.reduce((n, line) => n + Number(LEFT.exec(line)?.[1] ?? 0), 0), rest = about.filter((line) => !LEFT.test(line));
  return left ? [...rest, `It answers from the records that fit your question best. ${left} others were left out.`] : rest;
}

const KINDS = [[/allerg/i, 'You have not recorded any allergies.', (l) => /^Allergy/.test(l.more)], [/\b(labs?|tests?|results?|reports?)\b/i, 'You have no lab results here yet.', (l) => l.at === 'labs' || l.at === 'signs']];
/** What to say when the kind of record she asked for is not there: better than listing other things as if they answered her. */
export const nothingOf = (question, lines) => KINDS.find(([asked, , is]) => asked.test(question) && !lines.some(is))?.[1] ?? '';
