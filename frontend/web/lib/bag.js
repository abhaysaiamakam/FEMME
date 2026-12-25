// Her hospital bag and her birth plan: her own lines, in groups. FEMME only offers a start; nothing here is advice about her care.
const BAG = ['Documents', 'For labour', 'After the birth', 'For the baby', 'Other'];
/** The parts of a birth plan, what each asks, and a few neutral lines to start from. The first word is the name it is saved under. */
export const TOPICS = [
  ['Support', 'Who is with me', ['My partner with me all the time', 'My mother or sister with me', 'I would like to choose on the day']],
  ['During labour', 'During labour', ['Please explain each step before you do it', 'I would like to move around if I can', 'Quiet and soft light, please']],
  ['Pain relief', 'Easing the pain', ['Please tell me about all my options', 'I would like to decide on the day', 'I will ask when I want it']],
  ['If plans change', 'If plans change', ['Tell me and my partner why, before anything is done', 'Someone with me if I need a caesarean', 'I know a plan can change']],
  ['After the birth', 'Right after the birth', ['Skin-to-skin contact as soon as possible', 'My partner to hold the baby if I can’t', 'A quiet hour, just us']],
  ['Feeding', 'Feeding my baby', ['I would like to breastfeed, and would like help', 'I plan to use formula', 'I have not decided yet']],
  ['Please know', 'Please know about me', ['Please speak to me in my own language', 'I follow these customs: ', 'I am anxious about: ']],
];
const place = (list, name) => { const i = list.indexOf(name); return i < 0 ? list.length : i; };
const grouped = (items) => { const m = new Map(); for (const x of [...items].sort((a, b) => a.position - b.position || (a.createdAt < b.createdAt ? -1 : 1))) m.set(x.section, [...(m.get(x.section) ?? []), x]); return [...m]; };

/** Bag groups in the order she would pack them; her own groups come after FEMME's. */
export const bagOf = (items) => grouped(items.filter((x) => x.kind === 'CHECKLIST')).sort((a, b) => place(BAG, a[0]) - place(BAG, b[0]));
export const packed = (items) => { const all = items.filter((x) => x.kind === 'CHECKLIST'); return [all.filter((x) => x.done).length, all.length]; };
export const groupsOf = (items) => [...new Set([...BAG, ...bagOf(items).map(([name]) => name)])];
/** Every part of the plan, written or not, then any part she named herself. */
export function planOf(items) {
  const own = new Map(grouped(items.filter((x) => x.kind === 'BIRTH_PLAN')));
  return [...TOPICS.map(([key, title, starts]) => ({ key, title, starts, lines: own.get(key) ?? [] })), ...[...own].filter(([name]) => !TOPICS.some(([k]) => k === name)).map(([key, lines]) => ({ key, title: key, starts: [], lines }))];
}
export const titleOf = (key) => TOPICS.find(([k]) => k === key)?.[1] ?? key;
export const saidOf = ([done, all]) => (!all ? 'Nothing on the list yet' : done === all ? 'Everything is packed' : done ? `${all - done} left to pack` : 'Nothing packed yet');
export const wrongWith = ({ text, group, own }) => (!text.trim() ? 'Write what it is.' : !(group === '+' ? own.trim() : group) ? 'Choose where it belongs.' : '');
export const sectionOf = ({ group, own }) => (group === '+' ? own.trim() : group);
export const PRIVATE = 'These are my own wishes, written in FEMME. They are not medical advice, and I know that plans can change.';
