// Turns her own records and FEMME's reviewed content into what Pregnancy home shows. Pure: no calls, no clock, nothing made up.
import { ACTIONS } from './day.js';
import { ICON } from './icons.js';

const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const age = (total) => { const w = Math.floor(total / 7), d = total % 7; return d ? `${many(w, 'week')} and ${many(d, 'day')}` : many(w, 'week'); };
export const weekOf = (total) => Math.floor(total / 7);
export const stageOf = (week) => (week < 13 ? 'early' : week < 28 ? 'middle' : 'late');
/** The baby is drawn from week 5; the reviewed reading covers weeks 5 to 40. */
export const FIRST = 35, LAST = 280;
export const readingWeek = (total) => Math.min(40, weekOf(total));

/** What glows in each week and its short name. The words about it come from the reviewed reading. */
export const GROW = { 5: ['heart', 'Heart'], 6: ['brain', 'Brain and spine'], 7: ['arms', 'Arm and leg buds'], 8: ['eyes', 'Eyes and face'], 9: ['organs', 'Main organs'], 10: ['eyes', 'Eyes'], 11: ['body', 'Body shape'], 12: ['bones', 'Bones'], 13: ['body', 'Growing longer'], 14: ['arms', 'First moves'], 15: ['muscles', 'Muscles'], 16: ['hands', 'Hands'], 17: ['ears', 'Hearing'], 18: ['spine', 'Nerves'], 19: ['skin', 'Skin'], 20: ['mouth', 'Sucking'], 21: ['legs', 'Stronger kicks'], 22: ['eyes', 'Senses'], 23: ['ears', 'Hearing'], 24: ['lungs', 'Lungs'], 25: ['legs', 'Kicks'], 26: ['whole', 'Sleep and wake'], 27: ['body', 'Gaining weight'], 28: ['brain', 'Brain and lungs'], 29: ['bones', 'Bones'], 30: ['brain', 'Head'], 31: ['body', 'Gaining weight'], 32: ['whole', 'Settling down'], 33: ['body', 'Gaining weight'], 34: ['lungs', 'Lungs'], 35: ['legs', 'Movements'], 36: ['mouth', 'Feeding'], 37: ['lungs', 'Nearly ready'], 38: ['body', 'Last weight'], 39: ['whole', 'Ready'], 40: ['whole', 'Ready to meet'] };

/** The same signs FEMME's reviewed pregnancy texts name, kept in the app so they show even when nothing else can load. */
export const WARN = { early: ['Heavy bleeding', 'Severe pain in your tummy or on one side', 'Fainting', 'A fever', 'Vomiting so often that you cannot keep fluids down'], middle: ['Bleeding, or fluid leaking from your vagina', 'Severe pain', 'A severe headache, or changes to your vision', 'Sudden swelling of your face or hands', 'A fever'], late: ['A baby who is moving less than usual', 'Bleeding, or fluid leaking from your vagina', 'Severe pain, or a severe headache', 'Changes to your vision, or sudden swelling', 'A fever', 'Regular painful tightenings before 37 weeks'] };
export const warningsFor = (total) => { const week = weekOf(total); return [...WARN[stageOf(week)], ...(week >= 24 && week < 28 ? ['Any change in your baby’s movements'] : [])]; };

/** `Label: text` lines of a reviewed item. */
export function lines(item) {
  return String(item?.body ?? '').split('\n').map((row) => row.match(/^([^:]{2,60}): (.+)$/)).filter(Boolean).map((m) => [m[1], m[2]]);
}
export function reading(item) {
  const found = Object.fromEntries(lines(item));
  return found.Growing ? { size: found.Size ?? '', growing: found.Growing, notice: found.Notice ?? '', mind: found['Keep in mind'] ?? '' } : null;
}

/** Dishes the app has a picture for, and what is in them. A dish it does not know is not shown, because it cannot be checked. */
const DISHES = {
  'Palak or methi roti': ['roti', 'wheat', 'greens'], 'Methi roti': ['roti', 'wheat', 'greens'], 'Idli, a small plate': ['idli', 'rice', 'pulses'], 'Orange or amla': ['orange', 'citrus'], 'Cooked moong sprouts': ['sprouts', 'pulses', 'vegetables'],
  Curd: ['curd', 'milk'], 'Almonds and walnuts': ['nuts', 'nuts'], 'Egg, cooked firm': ['egg', 'egg'], 'Dal with palak': ['dal', 'pulses', 'greens', 'spices'], Guava: ['guava', 'guava'], 'Chana or rajma': ['chana', 'pulses', 'spices'],
  'Khichdi with dal': ['khichdi', 'rice', 'pulses', 'vegetables', 'milk', 'spices'], 'Mixed vegetables': ['veg', 'vegetables', 'spices'],
};
const WORDS = {
  milk: /milk|dairy|lactose|curd|yog|paneer|cheese|casein|whey|ghee|butter/, egg: /\begg/, nuts: /nut|almond|walnut|cashew|pista|badam|akhrot|kaju/, wheat: /wheat|gluten|atta|roti|maida|coeliac|celiac/, rice: /rice|idli/,
  pulses: /pulse|legume|lentil|\bdal\b|daal|gram|chana|chick|moong|mung|urad|rajma|bean|\bpeas?\b|soy/, citrus: /citrus|orange|lemon|lime|amla|gooseberr/, guava: /guava/, greens: /spinach|palak|methi|fenugreek|leafy/,
  vegetables: /vegetable|carrot|brinjal|aubergine|eggplant|cauliflower|beetroot|tomato|potato|capsicum|\bpeas?\b|\bbeans?\b/, spices: /spice|garlic|onion|ginger|chilli|chili|mustard|cumin|turmeric/,
};
/** Known foods that are in none of these dishes, so there is nothing to take out. */
const ELSEWHERE = /fish|prawn|shrimp|crab|shell|seafood|meat|chicken|mutton|beef|pork|mushroom|strawberr|mango|banana|pineapple|kiwi|papaya|chocolate|sesame/;

export const DIETS = [['VEGETARIAN', 'Vegetarian'], ['VEGAN', 'Vegan'], ['OMNIVORE', 'Everything']];
const SAID = { VEGETARIAN: 'Vegetarian', VEGAN: 'Vegan', OMNIVORE: 'You eat everything', PESCATARIAN: 'Vegetarian ideas', OTHER: 'Vegetarian ideas' };

/** Food ideas that fit how she eats and leave out what she is allergic to. `allergies` is null when they could not be read. */
export function foodFor(item, diet, allergies) {
  const found = lines(item), tip = found.find(([name]) => name === 'Tip')?.[1] ?? '';
  if (!item) return { dishes: [], tip: '', line: '', note: 'FEMME has no reviewed food ideas for this stage yet.' };
  if (!allergies) return { dishes: [], tip: '', line: '', note: 'Food ideas are hidden for now, because FEMME could not check your allergies.' };
  const touches = (name) => Object.keys(WORDS).filter((k) => WORDS[k].test(name.toLowerCase()));
  // a food filed under another kind of allergy still counts when it names something in these dishes
  const mine = allergies.filter((a) => a.assessment !== 'REFUTED').map((a) => [a.category, String(a.substance).trim()]).filter(([kind, name]) => kind === 'FOOD' || (kind === 'OTHER' && touches(name).length)).map(([, name]) => name), out = new Set(), unsure = [];
  for (const name of mine) { const hits = touches(name); hits.forEach((k) => out.add(k)); if (!hits.length && !ELSEWHERE.test(name.toLowerCase())) unsure.push(name); }
  if (diet === 'VEGAN') { out.add('milk'); out.add('egg'); } else if (diet !== 'OMNIVORE') out.add('egg');
  const dishes = found.flatMap(([name, why]) => { const dish = DISHES[name]; return dish && !dish.slice(1).some((k) => out.has(k)) ? [{ name, why, art: dish[0] }] : []; });
  const line = [diet ? SAID[diet] : 'Vegetarian ideas, as you have not told FEMME how you eat', mine.length ? `leaving out ${mine.map((m) => m.toLowerCase()).join(', ')}` : ''].filter(Boolean).join(', ');
  return { dishes, tip: dishes.length ? tip : '', line, note: unsure.length ? `FEMME cannot tell whether these contain ${unsure.join(' or ')}. Please check first.` : dishes.length ? '' : 'None of these ideas fit your diet and allergies. Your doctor or a dietitian can suggest others.' };
}
export function careFor(item, diet) {
  return lines(item).filter(([name]) => !(/meat|fish/i.test(name) && ['VEGETARIAN', 'VEGAN'].includes(diet)) && !(/eggs?$/i.test(name) && ['VEGETARIAN', 'VEGAN'].includes(diet)) && !(/milk/i.test(name) && diet === 'VEGAN'));
}

const show = (day, options) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(Date.parse(`${day}T00:00:00Z`)).replace(',', '');
export const dueLine = (due, today) => (due < today ? `Your estimated due date was ${show(due, { day: 'numeric', month: 'long' })}` : `Your estimated due date is ${show(due, { day: 'numeric', month: 'long' })}`);

/** Four buttons under the baby: the quick actions she chose come first, then the ones for her stage. `[icon, what it opens, its action if it is built]` */
const TOOL = {
  Movements: [ICON.kick, 'Counting movements', 'movements'], Contractions: ['M12 5.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M12 9v4l2.500 2M9.500 3h5', 'Timing contractions', 'contractions'], 'Birth bag': ['M4.500 9h15v11h-15zM9 9V6.500a3 3 0 0 1 6 0V9M12 12v5M9.500 14.500h5', 'Your birth bag', 'birth-bag'],
  Journal: ['M12 6.500C10 5 7 4.500 4 5v13.500c3-.500 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.500-6 0-8 1.500zM12 6.500V20', 'Your journal', 'journal'], Symptom: [ICON.pulse, 'Logging a symptom', 'log-symptom'], Visits: [ICON.visit, 'Your visits', 'visits'], Medicine: [ICON.pillc, 'Logging medicine', 'log-medication'],
};
export function toolsFor(week, own = []) {
  const tools = own.filter((key) => ACTIONS[key]).map((key) => ({ name: ACTIONS[key][1], icon: ACTIONS[key][2], key }));
  for (const name of week >= 20 ? ['Movements', 'Contractions', 'Birth bag', 'Journal'] : ['Symptom', 'Visits', 'Medicine', 'Journal']) if (!tools.some((t) => t.name === name)) tools.push({ name, icon: TOOL[name][0], soon: TOOL[name][1], key: TOOL[name][2] });
  return tools.slice(0, 4);
}
