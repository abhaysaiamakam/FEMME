import assert from 'node:assert/strict';
import test from 'node:test';

import { GROWS, plantsOf, sceneSvg } from './garden.js';
import { inWords, pagesOf, part, plantSaid, shareTitle, yearToTell } from './year.js';

const wrap = {
  year: 2026, short: false, share: { year: 2026, daysShownUp: 214, monthsShownUp: 12, garden: [{ plant: 'HERBS', stage: 'BLOOM' }] },
  garden: [{ plant: 'HERBS', title: 'Herbs', grownBy: 'periods and symptoms', months: 12, stage: 'BLOOM' }, { plant: 'POND', title: 'Pond', grownBy: 'water', months: 1, stage: 'SEED' }],
  cards: [
    { key: 'SHOWING_UP', title: 'You showed up for yourself', lines: ['You logged something on 214 days across 12 months.'] },
    { key: 'WHAT_EASED', title: 'What eased', lines: ['bloating: recorded on 14 days from January to June and 5 days since July.', 'You marked Anaemia as resolved.'] },
    { key: 'RHYTHM', title: 'Your body’s rhythm', lines: ['You recorded 11 periods, 28 to 41 days apart.'] },
  ],
};
test('each card is a page between the cover and the garden', () => {
  const pages = pagesOf(wrap);
  assert.deepEqual(pages.map((p) => p.kind), ['cover', 'days', 'card', 'card', 'garden']);
  assert.deepEqual([pages[2].big, pages[2].small, pages[2].more], ['Bloating', 'You noted it on 14 days from January to June and 5 days since July.', ['You marked Anaemia as resolved.']]);
  assert.deepEqual([pages[3].big, pages[3].small], ['11 periods', '28 to 41 days apart.']);
});
test('a line it does not know is told whole', () => assert.deepEqual(part('NEW_KIND', 'Something else happened.'), { big: 'Something else happened', small: '' }));
test('the server’s other lines', () => {
  assert.deepEqual(part('FOUND_OUT', 'In your records, headaches often came in the days before a period. This is a pattern, not a cause.'), { big: 'Headaches often came in the days before a period', small: 'This is a pattern, not a cause.' });
  assert.deepEqual(part('NEXT_YEAR', 'If you would like, grow your pond by logging water.'), { big: 'Grow your pond', small: 'Logging water, if you would like.' });
});
test('a new woman has an empty garden and one kind page', () => assert.deepEqual(pagesOf({ ...wrap, share: { daysShownUp: 0, monthsShownUp: 0, garden: [] }, garden: [], cards: [] }).map((p) => p.kind), ['none']));
test('the shared picture names nothing about her health', () => { const svg = sceneSvg(wrap.share.garden, 214, 10, 10); assert.doesNotMatch(svg, /bloating|period|2026|<text/i); assert.equal(shareTitle(wrap), '214 days of showing up'); });
test('every plant draws at every size', () => { for (const plant of GROWS) for (const stage of ['SEED', 'SPROUT', 'BLOOM']) { const [g] = plantsOf([{ plant, stage }]); assert.ok(g.art.length > 0); assert.doesNotMatch(JSON.stringify(g.art), /NaN|undefined/); } });
test('words and season', () => {
  assert.equal(plantSaid(wrap.garden[1]), 'Pond: you logged water in 1 month.');
  assert.equal(inWords(wrap).length, 4);
  assert.deepEqual(['2026-12-26', '2027-01-03', '2026-06-01'].map(yearToTell), [2026, 2026, null]);
});
