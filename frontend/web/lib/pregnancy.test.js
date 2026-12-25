import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDay } from './day.js';
import { ART } from './plates.js';
import { age, careFor, dueLine, foodFor, reading, stageOf, toolsFor, warningsFor } from './pregnancy.js';

const middle = { body: 'Dal with palak: Iron, folate\nGuava: Vitamin C\nCurd: Calcium, B12\nChana or rajma: Iron, protein\nOrange or amla: Vitamin C\nMethi roti: Iron, fibre\nEgg, cooked firm: Protein, B12\nA dish nobody drew: Iron\nTip: Have guava with your meal.\nIf you have diabetes, your plan comes first.\nThis is demonstration content.' };
const care = { body: 'Raw milk: Choose pasteurised.\nUndercooked meat and fish: Cook through.\nRunny eggs: Cook until firm.\nTea and coffee: Keep them low.' };
const allergy = (substance, more = {}) => ({ substance, category: 'FOOD', assessment: null, ...more });
const names = (food) => food.dishes.map((d) => d.name);

test('time is told in weeks and days', () => {
  assert.equal(age(171), '24 weeks and 3 days'); assert.equal(age(168), '24 weeks'); assert.equal(age(36), '5 weeks and 1 day');
  assert.equal(stageOf(12), 'early'); assert.equal(stageOf(13), 'middle'); assert.equal(stageOf(28), 'late');
});

test('the reviewed reading is placed by its labels, and an unknown text is not guessed at', () => {
  assert.deepEqual(reading({ body: 'Size: About 30 cm long.\nGrowing: The lungs.\nNotice: Tiredness.\nKeep in mind: A test: ask first.' }), { size: 'About 30 cm long.', growing: 'The lungs.', notice: 'Tiredness.', mind: 'A test: ask first.' });
  assert.equal(reading({ body: 'Some other text.' }), null); assert.equal(reading(null), null);
});

test('food fits how she eats', () => {
  assert.ok(names(foodFor(middle, 'OMNIVORE', [])).includes('Egg, cooked firm'));
  assert.ok(!names(foodFor(middle, 'VEGETARIAN', [])).includes('Egg, cooked firm'));
  const vegan = names(foodFor(middle, 'VEGAN', []));
  assert.ok(!vegan.includes('Curd') && !vegan.includes('Egg, cooked firm') && vegan.length >= 3);
  assert.match(foodFor(middle, null, []).line, /not told FEMME how you eat/);
});

test('an allergy takes the dish out, however it was written', () => {
  for (const said of ['Milk', 'dairy products', 'Lactose', 'curd']) assert.ok(!names(foodFor(middle, 'VEGETARIAN', [allergy(said)])).includes('Curd'), said);
  for (const said of ['chickpeas', 'Lentils', 'rajma']) assert.ok(!names(foodFor(middle, 'VEGETARIAN', [allergy(said)])).some((n) => /Dal|Chana/.test(n)), said);
  assert.ok(!names(foodFor(middle, 'OMNIVORE', [allergy('Gluten')])).includes('Methi roti'));
  assert.ok(!names(foodFor(middle, 'OMNIVORE', [allergy('milk', { category: 'OTHER' })])).includes('Curd'));
});

test('an allergy FEMME cannot place is said out loud, and one found not to be an allergy is ignored', () => {
  assert.match(foodFor(middle, 'VEGETARIAN', [allergy('Zanthoxylum')]).note, /Zanthoxylum/);
  assert.equal(foodFor(middle, 'VEGETARIAN', [allergy('Prawns')]).note, '');
  assert.ok(names(foodFor(middle, 'VEGETARIAN', [allergy('milk', { assessment: 'REFUTED' })])).includes('Curd'));
  assert.ok(!/dust/i.test(foodFor(middle, 'VEGETARIAN', [allergy('Dust', { category: 'OTHER' })]).note));
});

test('no food is suggested when her allergies could not be read or nothing is reviewed', () => {
  assert.deepEqual(foodFor(middle, 'VEGETARIAN', null).dishes, []);
  assert.deepEqual(foodFor(null, 'VEGETARIAN', []).dishes, []);
});

test('a dish the app cannot check is not shown, and every shown dish has a picture', () => {
  const all = foodFor(middle, 'OMNIVORE', []).dishes;
  assert.ok(!all.some((d) => d.name === 'A dish nobody drew'));
  for (const dish of all) assert.ok(ART[dish.art]().length > 8, dish.name);
});

test('foods to take care with are only left out when she said she does not eat them', () => {
  assert.equal(careFor(care, null).length, 4); assert.equal(careFor(care, 'OMNIVORE').length, 4);
  assert.deepEqual(careFor(care, 'VEGAN').map(([n]) => n), ['Tea and coffee']);
});

test('the warning signs are always there and name the movements when it matters', () => {
  for (let total = 0; total < 300; total += 1) assert.ok(warningsFor(total).length >= 5, String(total));
  assert.match(warningsFor(25 * 7).join(), /movements/); assert.match(warningsFor(30 * 7).join(), /moving less/);
});

test('a due date that has passed is told as past', () => {
  assert.match(dueLine('2026-12-20', '2026-12-25'), /was 20 December/);
  assert.match(dueLine('2027-04-12', '2026-12-25'), /is 12 April/);
});

test('the buttons fit the week, and the ones she chose come first', () => {
  assert.deepEqual(toolsFor(24).map((t) => t.name), ['Movements', 'Contractions', 'Birth bag', 'Journal']);
  assert.equal(toolsFor(24)[3].key, 'journal'); // the journal is built, so it opens
  assert.ok(!toolsFor(8).some((t) => t.name === 'Movements')); // too early to feel any
  assert.deepEqual(toolsFor(8, ['log-water', 'log-symptom']).map((t) => t.name), ['Water', 'Symptom', 'Visits', 'Medicine']);
});

test('Today shows the baby in place of the lotus only while a pregnancy is ongoing', () => {
  const today = (stage, cards) => ({ date: '2026-12-25', stage, cards, unavailable: [], quickActions: ['log-water'] });
  const age = (weeks) => ({ key: 'pregnancy', data: { gestationalAge: { weeks, days: 0, totalDays: weeks * 7 }, trimester: 2, estimatedDueDate: '2027-04-12' } });
  const visit = { key: 'coming-up', data: { visits: [{ day: '2026-12-29' }] } };
  const day = buildDay({ today: today('PREGNANT', [age(24), visit]) });
  assert.equal(day.baby, true);
  assert.deepEqual([day.rows[0].a, day.rows[0].b], ['Your visit is in 4 days', 'Tuesday 29 December']);
  assert.ok(!buildDay({ today: today('PREGNANT', [age(8)]) }).tiles.includes('movements'));
  assert.deepEqual(buildDay({ today: today('PREGNANT', [age(24)]), experience: { quickActions: { origin: 'EXPLICIT' } } }).own, ['log-water']);
  // no due date yet, or no longer pregnant: the lotus
  assert.ok(!buildDay({ today: today('PREGNANT', [{ key: 'pregnancy', data: { gestationalAge: null, estimatedDueDate: null } }]) }).baby);
  for (const stage of ['PREGNANCY_ENDED', 'POSTPARTUM', 'TRACKING']) { const other = buildDay({ today: today(stage, []) }); assert.ok(!other.baby && ![other.go, other.go2, ...other.tiles].includes('movements'), stage); }
});
