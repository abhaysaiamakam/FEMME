import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CODE, NAME, PARTS, PART_OF, ZONES, brief, keysOf, placeName, placesOf } from './areas.js';
import { ANAT, closest } from './body.js';
import { AMOUNT, MAPS, MOST, QUICK, entryLine, headAreas, lately, mapsFor, nearPeriod, oneOver, overLead, placesOver, planSave, toComplete } from './symptoms.js';

const server = readFileSync(new URL('../../../backend/src/modules/wellbeing/body-areas.ts', import.meta.url), 'utf8');
const T = '2026-12-25', hurt = (id, day, more = {}) => ({ id, name: 'Headache', termCode: 'HEADACHE', termDisplay: 'Headache', painScore: null, painLocations: [], severity: null, startedOn: { value: day, precision: 'DAY' }, ...more });

test('every area has one code, and the server knows every code and name', () => {
  const codes = new Map([...server.matchAll(/^ {2}\['([A-Z_]+)', '([^']+)'/gm)].map((m) => [m[1], m[2]]));
  for (const m of server.matchAll(/both\('([A-Z_]+)', \(s\) => `([^`]+)`/g)) for (const s of ['left', 'right']) { const n = m[2].replace('${s}', s); codes.set(`${m[1]}_${s.toUpperCase()}`, n[0].toUpperCase() + n.slice(1)); }
  assert.equal(new Set(Object.values(CODE)).size, Object.keys(NAME).length);
  for (const [key, code] of Object.entries(CODE)) { assert.equal(codes.get(code), NAME[key], key); assert.deepEqual(keysOf(code), [key]); }
  assert.deepEqual([...codes.keys()].filter((c) => !placeName(c)), []);
});

test('no part has more points than the drawing can take, and each area is in one part', () => {
  for (const [part, list] of Object.entries(ZONES)) assert.ok(list.length <= ANAT, `${part} ${list.length}`);
  assert.equal(Object.values(PARTS).flatMap((p) => p.z.filter(([k]) => k)).length, Object.keys(PART_OF).length);
});

test('the body turns to where it is asked, the short way round', () => {
  const same = (a, b) => assert.ok(Math.abs(Math.sin((a - b) / 2)) < 1e-9);
  for (const [to, from] of [[Math.PI, 0.12], [-1.07, 3.85], [0.12, 9.5], [0, 0]]) { const r = closest(to, from); same(r, to); assert.ok(Math.abs(r - from) <= Math.PI + 1e-9); }
});

test('every quick choice is made of real areas and fits in one entry', () => {
  for (const list of Object.values(QUICK)) for (const [name, keys] of list) { assert.ok(keys.length <= MOST, name); for (const k of keys) assert.ok(NAME[k], k); }
});

test('names are read as one short sentence', () => {
  assert.equal(brief(['Left temple']), 'Left temple');
  assert.equal(brief(['Left temple', 'Chin', 'Nose']), 'Left temple, chin and nose');
  assert.equal(placesOf(['TEMPLE_LEFT', 'CHIN', 'NOSE', 'HEAD']), 'Left temple, chin and 2 more');
  assert.equal(placesOf(null), '');
  assert.equal(brief(['Lower tummy, middle', 'Left breast, upper outside']), 'Middle of the lower tummy and upper outside of the left breast');
  assert.equal(brief(['Lower tummy, middle']), 'Lower tummy, middle');
});

test('pain in several kinds of place becomes one entry for each, with exact areas and nothing filled in', () => {
  const plan = planSave({ map: 'any', picked: ['hTemL', 'hEyeL', 'kLow', 'lKneR'] });
  assert.deepEqual(plan.map((p) => p.body), [
    { name: 'Headache', termCode: 'HEADACHE', painLocations: ['TEMPLE_LEFT', 'EYE_LEFT'] },
    { name: 'Lower back pain', painLocations: ['LOWER_BACK_MIDDLE'] },
    { name: 'Leg or foot pain', painLocations: ['KNEE_RIGHT'] },
  ]);
  assert.equal(planSave({ map: 'any', picked: ['hTemL'], score: 7 })[0].body.painScore, 7);
});

test('the middle of the chest is always chest pain, on any map that asks about pain', () => {
  for (const [map, m] of Object.entries(MAPS)) m.kinds.forEach((k, kindAt) => { if (k.hurts) assert.ok(planSave({ map, kindAt, picked: ['cMid'] }).some((p) => p.body.termCode === 'CHEST_PAIN'), `${map} ${k.name}`); });
});

test('endometriosis: pain nearby stays one entry, and private answers go only to her own pain details', () => {
  const ask = { map: 'endo', picked: ['pLowL', 'kLow'], inside: ['VAGINA'], score: 6, feels: ['Stabbing'], also: ['Sex', 'Opening bowels'] };
  const [on, ...none] = planSave({ ...ask, modules: ['endometriosis'] });
  assert.equal(none.length, 0);
  assert.deepEqual(on.body, { name: 'Pelvic pain', termCode: 'PELVIC_PAIN', painLocations: ['LOWER_TUMMY_LEFT', 'LOWER_BACK_MIDDLE', 'VAGINA'], painScore: 6 });
  assert.deepEqual(on.extra, { path: 'pain/symptoms/:id/details', body: { details: { feels: ['STABBING'], duringSex: true, openingBowels: true } } });
  const off = planSave(ask)[0];
  assert.equal(off.extra, null);
  assert.equal(off.body.description, 'Felt like: stabbing');
});

test('a headache is a migraine only when she says so', () => {
  const ask = { map: 'head', picked: ['hTemL', 'nBack'], also: ['Light hurts', 'Nausea'], modules: ['migraine'] };
  assert.deepEqual(planSave(ask).map((p) => p.body.termCode), ['HEADACHE', 'LIGHT_SENSITIVITY', 'NAUSEA']);
  const [only, ...rest] = planSave({ ...ask, migraine: true });
  assert.equal(rest.length, 0);
  assert.deepEqual(only.extra, { path: 'migraine/headaches/:id/episode', body: { details: { headAreas: ['TEMPLE', 'NECK', 'LEFT_SIDE'], lightSensitivity: true, nausea: true } } });
  assert.equal(planSave({ ...ask, migraine: true, modules: [] })[0].extra, null);
  assert.deepEqual(headAreas(['hTemL', 'hTemR']), ['TEMPLE', 'BOTH_SIDES']);
});

test('skin, hair and heat keep the place in words, and skin areas go to PCOS only when it is on', () => {
  const ask = { map: 'pcos', kindAt: 1, picked: ['hChin', 'hJawL', 'pLow'], amount: 1 };
  assert.deepEqual(planSave({ ...ask, modules: ['pcos'] }), [{ body: { name: 'Unwanted hair growth', termCode: 'HAIR_GROWTH', bodyLocation: 'Chin, left jaw and middle of the lower tummy', severity: 'MODERATE' }, extra: { path: 'pcos/symptoms/:id/areas', body: { areas: ['CHIN', 'FACE', 'LOWER_ABDOMEN'] } } }]);
  assert.equal(planSave(ask)[0].extra, null);
  const [flush] = planSave({ map: 'meno', picked: ['hCheekL', 'cMid'], also: ['1 to 5 minutes'], feels: ['Sweating'] });
  assert.deepEqual(flush.body, { name: 'Hot flushes', termCode: 'HOT_FLUSHES', bodyLocation: 'Left cheek and middle of the chest', description: 'Felt like: sweating. Lasted: 1 to 5 minutes' });
  assert.equal(AMOUNT.length, 3);
});

test('every map and kind gives entries the record accepts', () => {
  for (const [map, m] of Object.entries(MAPS)) m.kinds.forEach((k, kindAt) => { for (const part of ['head', 'chest', 'tummy', 'back', 'armL', 'legR']) {
    const picked = PARTS[part].z.map(([key]) => key).filter(Boolean).slice(0, MOST);
    for (const { body } of planSave({ map, kindAt, picked, inside: [], feels: k.feels ?? [], also: m.also?.[1] ?? [], score: 5, amount: 2, modules: ['pcos', 'endometriosis'] })) {
      assert.ok(body.name && body.name.length <= 160 && (body.bodyLocation ?? '').length <= 120 && (body.description ?? '').length <= 2000 && (body.painLocations ?? []).length <= MOST, `${map} ${part}`);
      assert.equal(new Set(body.painLocations).size, (body.painLocations ?? []).length);
    }
  } });
});

test('a plain entry of that day is completed, never one that already says more, and never a hot flush', () => {
  const body = { termCode: 'HEADACHE' }, day = hurt('a', T);
  assert.equal(toComplete([day], body, T), day);
  assert.equal(toComplete([day], body, '2026-12-24'), null);
  for (const more of [{ painScore: 3 }, { painLocations: ['HEAD'] }, { severity: 'MILD' }, { description: 'x' }, { bodyLocation: 'x' }, { duplicateOfId: 'b' }]) assert.equal(toComplete([hurt('a', T, more)], body, T), null);
  assert.equal(toComplete([hurt('a', T, { termCode: 'HOT_FLUSHES' })], { termCode: 'HOT_FLUSHES' }, T), null);
  assert.equal(toComplete([hurt('a', T, { termCode: null })], { name: 'Neck pain' }, T), null);
});

test('places are counted in days, over three months, near a period or away from one', () => {
  const near = nearPeriod([{ periodStart: '2026-12-10', periodEnd: '2026-12-13' }], T), list = [
    hurt('a', '2026-12-08', { painLocations: ['TEMPLE_LEFT'] }), hurt('b', '2026-12-08', { painLocations: ['TEMPLE_LEFT', 'HEAD'] }), hurt('c', '2026-12-20', { painLocations: ['TEMPLE_LEFT'] }),
    hurt('d', '2026-08-01', { painLocations: ['CHIN'] }), hurt('e', '2026-12-20', { painLocations: ['CHIN'], duplicateOfId: 'c' }), hurt('f', '2026-12-21'),
  ];
  assert.deepEqual([near.has('2026-12-06'), near.has('2026-12-07'), near.has('2026-12-13'), near.has('2026-12-14')], [false, true, true, false]);
  const all = placesOver(list, T, near);
  assert.deepEqual(all.rows.map((r) => [r.name, r.n]), [['Left temple', 2], ['Head', 1]]);
  assert.equal(all.heat.hTemL, 2); // the broad and the exact place on one day are one day
  assert.equal(all.bare, 1);
  assert.deepEqual(overLead(all, 'all'), ['Most often: left temple', '2 days in the last 3 months']);
  assert.deepEqual(placesOver(list, T, near, 'near').rows.map((r) => r.n), [1, 1]);
  assert.equal(placesOver(list, T, near, 'other').rows.length, 1);
  assert.deepEqual(overLead(placesOver([hurt('g', T, { painLocations: ['CHIN', 'NOSE', 'MOUTH'] })], T, near), 'all'), ['No one place stands out', '3 places, 1 day each, in the last 3 months']);
  assert.equal(overLead(placesOver([], T, near), 'all')[0], 'No places logged here yet');
});

test('one symptom against her cycles: days, not causes', () => {
  const [g] = lately([hurt('a', '2026-12-08', { painLocations: ['TEMPLE_LEFT'], painScore: 6 }), hurt('b', '2026-12-20', { painLocations: ['TEMPLE_LEFT'] }), hurt('c', '2026-01-01')], T);
  assert.equal(g.line, '2 days in 3 months, mostly left temple');
  const view = { start: '2026-12-10', from: '2026-12-10', to: '2027-01-06', last: T, bleed: '2026-12-13', title: 'This cycle', sub: 'since 10 Dec' };
  const out = oneOver(g, [view], nearPeriod([{ periodStart: '2026-12-10', periodEnd: '2026-12-13' }], T));
  assert.equal(out.lead, 'Headache: 2 days in the last 3 months');
  assert.equal(out.sub, '1 of them was in a period or the 3 days before one. Most often: left temple.');
  assert.deepEqual(out.lines[0].dots.map((d) => d.n), [11]);
  assert.equal(out.lines[0].bleed, 25);
  assert.equal(entryLine(g.entries[0]), 'Left temple. 6 out of 10');
  assert.equal(entryLine(hurt('z', T)), 'No place or strength added');
});

test('her conditions come first, and no map is hidden', () => {
  const maps = mapsFor('PERIMENOPAUSE', ['migraine', 'pcos']);
  assert.deepEqual(maps.mine, ['head', 'pcos', 'meno']);
  assert.equal(new Set([...maps.mine, ...maps.rest]).size, 7);
});
